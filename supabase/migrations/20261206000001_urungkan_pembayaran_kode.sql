-- Perbaikan 20261206000000_paylater_gabungan.sql: urungkan_pembayaran memakai kode galat 40001
-- (serialization_failure) untuk "baris sudah diubah". Lapisan di depan database mencoba ulang kode itu
-- sampai habis waktu ("upstream request timeout"), jadi penolakannya menggantung alih-alih sampai ke
-- pengguna. Migrasi lain di repo memakai 22023 untuk "datanya sudah berubah"; ini mengikutinya.
-- Hanya mengganti satu fungsi; tidak menyentuh data.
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
    raise exception 'Transaksinya sudah berubah, tidak bisa diurungkan' using errcode = '22023';
  end if;
  delete from public.transactions where pembayaran_id = p_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.urungkan_pembayaran(uuid, timestamptz) from public, anon;
grant execute on function public.urungkan_pembayaran(uuid, timestamptz) to authenticated;
