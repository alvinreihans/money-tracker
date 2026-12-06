-- Bayar tagihan PayLater gabungan (docs/specs/SPEC-paylater-gabungan.md, K2).
-- Beberapa cicilan lintas rencana dibayar dalam satu pembayaran: semua baris
-- memakai penanda `pembayaran_id` yang sama, disimpan atomik dan bisa diurungkan
-- sekaligus. Hanya menambah: satu kolom + indeks, view & trigger tulis yang
-- ditulis ulang utuh (pola 20261112000000_impor_rekening.sql), dan dua RPC.

-- 1. Penanda satu pembayaran gabungan. Kosong untuk transaksi biasa.
alter table private.transaksi_data add column if not exists pembayaran_id uuid;
create index if not exists idx_transaksi_pembayaran on private.transaksi_data (user_id, pembayaran_id) where pembayaran_id is not null;

-- 2. View: sama dengan 20261112000000_impor_rekening.sql, ditambah pembayaran_id di akhir.
create or replace view public.transactions with (security_barrier) as
select
  t.id,
  t.user_id,
  t.amount,
  t.type,
  -- Pindah kantong tidak berkategori di penyimpanan; aplikasi tetap melihat "other".
  coalesce(t.category, 'other') as category,
  extensions.pgp_sym_decrypt(t.merchant_enc, (select private.kunci_transaksi())) as merchant,
  extensions.pgp_sym_decrypt(t.description_enc, (select private.kunci_transaksi())) as description,
  t.transaction_date,
  t.created_at,
  -- Nama kantong saat ini; teks tersimpan hanya untuk yang belum/tidak lagi berkantong.
  coalesce((select a.name from public.user_accounts a where a.id = t.kantong_id), t.payment_method) as payment_method,
  t.status,
  extensions.pgp_sym_decrypt(t.raw_ocr_text_enc, (select private.kunci_transaksi())) as raw_ocr_text,
  t.source,
  t.kantong_id,
  t.kantong_tujuan_id,
  t.induk_id,
  t.cicilan_id,
  t.cicilan_ke,
  t.waktu,
  t.paylater,
  t.duplikat_dari,
  extensions.pgp_sym_decrypt(t.bukti_transfer_enc, (select private.kunci_transaksi())) as bukti_transfer,
  t.kelompok,
  t.pecahan_dari,
  -- Kelompok yang berlaku: pilihan transaksi itu, atau bawaan kategorinya.
  case when t.type = 'expense' then coalesce(
    t.kelompok,
    (select c.kelompok from public.categories c where c.user_id = t.user_id and c.type = 'expense' and c.slug = t.category),
    'keinginan'
  ) end as kelompok_efektif,
  t.pelengkap_tujuan,
  t.updated_at,
  extensions.pgp_sym_decrypt(t.usulan_pecah_enc, (select private.kunci_transaksi())) as usulan_pecah,
  t.ref_bank,
  t.ref_bank_tujuan,
  t.perlu_dilengkapi,
  t.ref_bukti,
  t.pembayaran_id
from private.transaksi_data t
where t.user_id = auth.uid();

alter view public.transactions alter column perlu_dilengkapi set default false;

-- 3. Trigger tulis: sama dengan 20261112000000_impor_rekening.sql, ditambah pembayaran_id.
create or replace function private.transactions_tulis()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  opsi constant text := 'cipher-algo=aes256, s2k-mode=1';
begin
  if tg_op = 'DELETE' then
    delete from private.transaksi_data where id = old.id and user_id = auth.uid();
    return old;
  end if;

  if new.user_id is distinct from auth.uid() then
    raise exception 'Transaksi ini bukan milikmu' using errcode = '42501';
  end if;
  -- Rujukan hanya ke data akun sendiri. Tanpa ini, id transaksi/kantong
  -- orang lain (mis. dari tautan /transactions/<id>) bisa dipasang di
  -- pecahan_dari dan trigger salin menyalin merchant & kantongnya.
  if exists (select 1 from private.transaksi_data r
              where r.id in (new.induk_id, new.pecahan_dari, new.pelengkap_tujuan, new.duplikat_dari)
                and r.user_id <> auth.uid())
     or exists (select 1 from public.user_accounts a
                 where a.id in (new.kantong_id, new.kantong_tujuan_id) and a.user_id <> auth.uid())
     or exists (select 1 from public.cicilan c where c.id = new.cicilan_id and c.user_id <> auth.uid()) then
    raise exception 'Rujukan ke data akun lain tidak diizinkan' using errcode = '42501';
  end if;
  k := private.kunci_transaksi();

  if tg_op = 'INSERT' then
    insert into private.transaksi_data (
      id, user_id, amount, type, category, merchant_enc, description_enc,
      transaction_date, created_at, payment_method, status, raw_ocr_text_enc,
      source, kantong_id, kantong_tujuan_id,
      induk_id, cicilan_id, cicilan_ke, waktu, paylater, duplikat_dari, bukti_transfer_enc,
      kelompok, pecahan_dari, pelengkap_tujuan, usulan_pecah_enc,
      ref_bank, ref_bank_tujuan, perlu_dilengkapi, ref_bukti, pembayaran_id
    ) values (
      new.id, new.user_id, new.amount, new.type, new.category,
      extensions.pgp_sym_encrypt(new.merchant, k, opsi),
      extensions.pgp_sym_encrypt(new.description, k, opsi),
      new.transaction_date, new.created_at, new.payment_method, new.status,
      extensions.pgp_sym_encrypt(new.raw_ocr_text, k, opsi),
      new.source, new.kantong_id,
      new.kantong_tujuan_id, new.induk_id, new.cicilan_id, new.cicilan_ke, new.waktu, new.paylater, new.duplikat_dari,
      extensions.pgp_sym_encrypt(new.bukti_transfer, k, opsi),
      new.kelompok, new.pecahan_dari, new.pelengkap_tujuan,
      extensions.pgp_sym_encrypt(new.usulan_pecah, k, opsi),
      new.ref_bank, new.ref_bank_tujuan, coalesce(new.perlu_dilengkapi, false), new.ref_bukti, new.pembayaran_id
    );
    return new;
  end if;

  update private.transaksi_data set
    amount            = new.amount,
    type              = new.type,
    category          = new.category,
    merchant_enc      = case when new.merchant is not distinct from old.merchant then merchant_enc
                             else extensions.pgp_sym_encrypt(new.merchant, k, opsi) end,
    description_enc   = case when new.description is not distinct from old.description then description_enc
                             else extensions.pgp_sym_encrypt(new.description, k, opsi) end,
    transaction_date  = new.transaction_date,
    created_at        = new.created_at,
    payment_method    = new.payment_method,
    status            = new.status,
    raw_ocr_text_enc  = case when new.raw_ocr_text is not distinct from old.raw_ocr_text then raw_ocr_text_enc
                             else extensions.pgp_sym_encrypt(new.raw_ocr_text, k, opsi) end,
    source            = new.source,
    kantong_id        = new.kantong_id,
    kantong_tujuan_id = new.kantong_tujuan_id,
    induk_id          = new.induk_id,
    cicilan_id        = new.cicilan_id,
    cicilan_ke        = new.cicilan_ke,
    waktu             = new.waktu,
    paylater          = new.paylater,
    duplikat_dari     = new.duplikat_dari,
    bukti_transfer_enc = case when new.bukti_transfer is not distinct from old.bukti_transfer then bukti_transfer_enc
                              else extensions.pgp_sym_encrypt(new.bukti_transfer, k, opsi) end,
    kelompok          = new.kelompok,
    pecahan_dari      = new.pecahan_dari,
    pelengkap_tujuan  = new.pelengkap_tujuan,
    -- Nominal berubah (edit, koreksi, jawaban draft, dipecah): usulan tidak lagi pas.
    usulan_pecah_enc  = case when new.amount is distinct from old.amount then null
                             when new.usulan_pecah is not distinct from old.usulan_pecah then usulan_pecah_enc
                             else extensions.pgp_sym_encrypt(new.usulan_pecah, k, opsi) end,
    ref_bank          = new.ref_bank,
    ref_bank_tujuan   = new.ref_bank_tujuan,
    perlu_dilengkapi  = coalesce(new.perlu_dilengkapi, false),
    ref_bukti         = new.ref_bukti,
    pembayaran_id     = new.pembayaran_id
  where id = old.id and user_id = auth.uid();
  return new;
end;
$$;
revoke execute on function private.transactions_tulis() from public, anon, authenticated;

-- 4. Simpan satu pembayaran gabungan dalam satu transaksi database (semua atau tidak sama sekali).
--    security invoker: tulis lewat view public.transactions, jadi RLS, enkripsi, dan pemeriksaan
--    rujukan di trigger tulis tetap berlaku. Barisnya disusun aplikasi (src/lib/pinjaman.ts,
--    susunPembayaran): tiap elemen p_baris = amount, category, merchant, description,
--    transaction_date, waktu, kantong_id, cicilan_id, cicilan_ke, pembayaran_id (sama untuk semua).
--    Cicilan yang sudah dibayar (confirmed) ditolak. Mengembalikan {jumlah, pada, pembayaran_id};
--    `pada` dipakai urungkan_pembayaran untuk memastikan barisnya belum diubah sesudahnya.
create or replace function public.simpan_pembayaran_gabungan(p_baris jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  x jsonb;
  n integer := 0;
  pada timestamptz := now();
  pid uuid;
  cid uuid;
  ke integer;
begin
  if jsonb_typeof(p_baris) is distinct from 'array' or jsonb_array_length(p_baris) = 0 or jsonb_array_length(p_baris) > 60 then
    raise exception 'Daftar pembayaran kosong atau terlalu banyak' using errcode = '22023';
  end if;
  for x in select value from jsonb_array_elements(p_baris) loop
    if coalesce((x ->> 'amount')::numeric, 0) <= 0 then
      raise exception 'Nominal tiap baris harus lebih dari 0' using errcode = '22023';
    end if;
    pid := coalesce(pid, (x ->> 'pembayaran_id')::uuid);
    if pid is null or (x ->> 'pembayaran_id')::uuid is distinct from pid then
      raise exception 'Satu pembayaran harus punya satu penanda' using errcode = '22023';
    end if;
    cid := nullif(x ->> 'cicilan_id', '')::uuid;
    ke := nullif(x ->> 'cicilan_ke', '')::integer;
    if cid is not null then
      if not exists (select 1 from public.cicilan c where c.id = cid and c.user_id = auth.uid()) then
        raise exception 'Rencana cicilan tidak ditemukan' using errcode = 'P0002';
      end if;
      if ke is null or ke < 1 or exists (
        select 1 from public.transactions t where t.cicilan_id = cid and t.cicilan_ke = ke and t.status = 'confirmed'
      ) then
        raise exception 'Cicilan ke-% sudah dibayar atau tidak sah', coalesce(ke::text, '?') using errcode = '23505';
      end if;
    end if;
    insert into public.transactions (
      user_id, type, status, source, transaction_date, waktu, kantong_id, amount, category,
      merchant, description, cicilan_id, cicilan_ke, pembayaran_id
    ) values (
      auth.uid(), 'expense', 'confirmed', 'text', (x ->> 'transaction_date')::date, nullif(x ->> 'waktu', '')::time,
      nullif(x ->> 'kantong_id', '')::uuid, (x ->> 'amount')::numeric, coalesce(nullif(x ->> 'category', ''), 'other'),
      nullif(x ->> 'merchant', ''), nullif(x ->> 'description', ''), cid, ke, pid
    );
    n := n + 1;
  end loop;
  return jsonb_build_object('jumlah', n, 'pada', pada, 'pembayaran_id', pid);
end;
$$;
revoke execute on function public.simpan_pembayaran_gabungan(jsonb) from public, anon;
grant execute on function public.simpan_pembayaran_gabungan(jsonb) to authenticated;

-- 5. Urungkan satu pembayaran gabungan: semua barisnya dihapus (cicilan kembali "belum dibayar"),
--    hanya bila belum ada yang diubah sesudah `p_sejak` (updated_at, pola urungkan_aksi).
create or replace function public.urungkan_pembayaran(p_id uuid, p_sejak timestamptz)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  if not exists (select 1 from public.transactions where pembayaran_id = p_id) then
    raise exception 'Pembayarannya sudah tidak ada' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.transactions where pembayaran_id = p_id and updated_at > p_sejak) then
    raise exception 'Transaksinya sudah berubah, tidak bisa diurungkan' using errcode = '40001';
  end if;
  delete from public.transactions where pembayaran_id = p_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.urungkan_pembayaran(uuid, timestamptz) from public, anon;
grant execute on function public.urungkan_pembayaran(uuid, timestamptz) to authenticated;
