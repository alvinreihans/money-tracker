import type { SupabaseClient } from "@supabase/supabase-js";
import { isoLokal } from "@/lib/format";
import { isianArah, kantongBank, kantongNomor, tentukanArah, type BuktiTransfer } from "@/lib/arah";
import { namaLembaga } from "@/lib/lembaga";
import { penyediaPaylater } from "@/lib/paylater-nama";
import { nomorAkhir, simpanPetunjuk, type Petunjuk } from "@/lib/petunjuk";
import { ambilIngatanDetail } from "@/lib/ingat";
import { slugDariKamus } from "@/lib/kamus-merchant";
import { cocokkanKantong, kantongDeposito, type Kantong } from "@/lib/kantong";
import {
  arahPindah,
  EMOJI_ORANG,
  kantongUang,
  keteranganCicilan,
  kandidatCicilan,
  rencanaPaylater,
  statusCicilan,
  SALDO_PER_PINJAMAN,
  tampakKartuKredit,
  cocokkanKartu,
  type Cicilan,
  type InfoPaylater,
} from "@/lib/pinjaman";
import { barisIkutan } from "@/lib/transaksi-input";
import { kantongCashback } from "@/lib/lengkapi";
import { pertanyaanDraft, type JenisTanya } from "@/lib/draft";
import { jamTransaksi, perluTanyaJam, saldoSejak, type PetunjukJam } from "@/lib/waktu";
import type { Transaction } from "@/types/transaction";

/**
 * Belanja paylater jadi rencana cicilan (SPEC-paylater): tidak ada pengeluaran
 * dan tidak ada saldo yang berubah; tiap cicilan dicatat saat dibayar.
 * `draftId`: draft yang menunggu tenornya — dihapus begitu rencananya ada.
 */
export async function jadikanCicilan(
  supabase: SupabaseClient,
  userId: string,
  belanja: Parameters<typeof rencanaPaylater>[0] & { description?: string | null },
  info: InfoPaylater & { tenor: number },
  draftId?: string,
): Promise<Cicilan> {
  const { data, error } = await supabase
    .from("cicilan")
    .insert({ user_id: userId, ...rencanaPaylater(belanja, info), catatan: belanja.description?.slice(0, 500) || null })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (draftId) await supabase.from("transactions").delete().eq("id", draftId);
  return data as Cicilan;
}

/**
 * Draft bayar cicilan yang selesai dijawab: nomornya ditetapkan sekarang —
 * nomor terkecil yang belum dibayar — karena selama jadi draft cicilan lain
 * bisa sudah tercatat. Rencana yang sudah lunas dilepas; uangnya tetap
 * tercatat sebagai pengeluaran (SPEC-tagihan-cicilan).
 */
export async function tetapkanCicilan(
  supabase: SupabaseClient,
  cicilanId: string,
  hariIni: string,
): Promise<Pick<Transaction, "cicilan_id" | "cicilan_ke" | "description">> {
  const [{ data: rencana }, { data: bayar }] = await Promise.all([
    supabase.from("cicilan").select("nama, penyedia, tenor, jatuh_tempo_awal, nominal").eq("id", cicilanId).maybeSingle(),
    supabase.from("transactions").select("cicilan_ke").eq("cicilan_id", cicilanId).eq("status", "confirmed"),
  ]);
  const r = rencana as Pick<Cicilan, "nama" | "penyedia" | "tenor" | "jatuh_tempo_awal" | "nominal"> | null;
  if (!r) return { cicilan_id: null, cicilan_ke: null, description: null };
  const ke = statusCicilan(r, ((bayar ?? []) as { cicilan_ke: number | null }[]).flatMap((b) => (b.cicilan_ke ? [b.cicilan_ke] : [])), hariIni).berikutnya?.ke;
  return ke
    ? { cicilan_id: cicilanId, cicilan_ke: ke, description: keteranganCicilan(r, ke) }
    : { cicilan_id: null, cicilan_ke: null, description: `Rencana cicilan “${r.nama}” sudah lunas` };
}

/** Isian manual tanpa kantong padahal user sudah punya kantong. */
export class KantongKurang extends Error {}

/**
 * Nama user di rekening/dompetnya, dipelajari dari jawaban "kirim atau
 * terima?" (SPEC-catat-tuntas). Dibaca dari Auth, bukan dari token: nama yang
 * baru disimpan belum ada di token sampai token diperbarui.
 */
export async function namaRekening(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.auth.getUser();
  const n = data.user?.user_metadata?.nama_rekening;
  return Array.isArray(n) ? n.filter((x): x is string => typeof x === "string") : [];
}

/**
 * Simpan satu transaksi (dari struk, teks, atau isian manual): tautkan
 * kantong, putuskan arah bukti transfer, pinjaman & cicilan, ingat kategori
 * per merchant, tandai duplikat, lalu pecah rincian ketikan bila ada. Hasil AI
 * selalu jadi draft yang dicek dulu (SPEC-periksa-dulu); isian manual langsung tersimpan.
 */
export async function simpanTransaksi(
  supabase: SupabaseClient,
  userId: string,
  input: Record<string, unknown>,
): Promise<{ transaction: unknown; pertanyaan: JenisTanya | null; cicilan?: Cicilan }> {
  const {
    payment_target,
    biaya_admin,
    cashback,
    pinjaman,
    cicilan: sebutanCicilan,
    jam,
    petunjuk_jam,
    info_paylater,
    bukti_transfer,
    rincian,
    usulan_pecah,
    dompet,
    rekening_tujuan,
    tanggal_tebakan,
    ...row
  } = input;
  const dariAi = "payment_target" in input;
  // Hasil AI yang dianggap tidak valid oleh pipeline (angka tidak terbaca pasti): ragu,
  // tidak ikut "Simpan semua" (SPEC-periksa-dulu §2). Dugaan dobel punya tandanya sendiri.
  const raguAi = dariAi && row.status !== "confirmed" && !row.duplikat_dari;
  // Nama kantong yang terbaca tapi belum ada: disimpan di draft untuk "+ Buat kantong" (src/lib/petunjuk.ts).
  const petunjuk: Petunjuk = {};

  // Belanja pakai paylater. Tenor diketahui → langsung jadi rencana cicilan
  // (SPEC-paylater). Tanpa tenor → pengeluaran dari kantong utang penyedianya,
  // tanpa ditanya tenornya (SPEC-kantong-sendiri D-4, K3); kantongnya belum ada →
  // ditanya dengan tawaran "+ Buat kantong Shopee PayLater".
  const paylater = dariAi && row.type === "expense" ? (info_paylater as InfoPaylater | null) : null;
  if (paylater && !paylater.tenor && Number(row.amount) > 0) {
    row.payment_method = paylater.penyedia;
    petunjuk.sumber = paylater.penyedia;
  } else if (paylater) {
    const belanja = {
      amount: Number(row.amount),
      merchant: (row.merchant as string | null) ?? null,
      category: String(row.category),
      transaction_date: String(row.transaction_date),
      description: (row.description as string | null) ?? null,
    };
    if (paylater.tenor && belanja.amount > 0) {
      const cicilan = await jadikanCicilan(supabase, userId, belanja, { ...paylater, tenor: paylater.tenor });
      return { transaction: null, pertanyaan: null, cicilan };
    }
    // Nominal belum terbaca: draft paylater seperti dulu (nominal lalu tenor).
    const draft = {
      ...row,
      paylater: paylater.penyedia,
      payment_method: paylater.penyedia,
      kantong_id: null,
      kantong_tujuan_id: null,
      status: "needs_review",
    };
    const { data: tersimpan, error } = await supabase.from("transactions").insert(draft).select().single();
    if (error) throw new Error(error.message);
    return { transaction: tersimpan, pertanyaan: pertanyaanDraft(tersimpan) };
  }

  // Tautkan ke kantong. Form mengirim id-nya langsung (dicek memang milik
  // user); teks dan struk membawa nama ("gopay", "BRImo") yang dicocokkan.
  const KOLOM = "id, name, kind, aliases, saldo_per, saldo_sejak, macam_simpanan, nomor_akhir";
  const { data } = await supabase.from("user_accounts").select(KOLOM).eq("user_id", userId);
  const daftar = (data ?? []) as (Pick<Kantong, "id" | "name" | "kind" | "aliases" | "saldo_per" | "saldo_sejak" | "macam_simpanan"> & { nomor_akhir?: string | null })[];
  // Nama yang ditulis/terbaca tidak pernah dicocokkan ke deposito: "pakai
  // deposito" → ditanya kantongnya (SPEC-simpanan). Id dari form tetap berlaku.
  const dicocokkan = daftar.filter((k) => !kantongDeposito(k));

  // Bukti transfer antar dua pihak dari AI (SPEC-catat-tuntas): arahnya
  // diputuskan di sini — nama user yang sudah dikenal, lalu kantongnya.
  // Masih ragu → draft yang menanyakan "kirim atau terima?"; kantongnya
  // belum ditautkan, karena belum jelas sisi mana yang milik user.
  let target = payment_target as string | null;
  const bukti = dariAi ? ((bukti_transfer as BuktiTransfer | null) ?? null) : null;
  // Rekening tujuan dari gambar ("JAGO …4321", SPEC-kantong-sendiri B-2).
  const rekTujuan = dariAi && typeof rekening_tujuan === "string" ? rekening_tujuan : null;
  if (bukti) {
    const uang = dicocokkan.filter((k) => k.kind !== "orang");
    const arah = tentukanArah(bukti, await namaRekening(supabase), uang, rekTujuan);
    if (arah) {
      const isi = isianArah(bukti, arah);
      Object.assign(row, { type: isi.type, merchant: isi.merchant, ...("category" in isi ? { category: isi.category } : {}) });
      row.payment_method = kantongBank(isi.payment_method, uang)?.name ?? isi.payment_method;
      // Pindah: tujuan dari nomor rekening, lalu nama bank; yang belum ada ditawarkan dibuat (A-1) dengan nomornya.
      target = isi.payment_target ? (kantongNomor(rekTujuan, uang)?.name ?? kantongBank(isi.payment_target, uang)?.name ?? isi.payment_target) : null;
      if (arah === "pindah") Object.assign(petunjuk, { sumber: isi.payment_method, tujuan: isi.payment_target, nomor_tujuan: nomorAkhir(rekTujuan) });
    } else {
      row.bukti_transfer = JSON.stringify(bukti);
      row.payment_method = null;
      row.status = "needs_review";
      petunjuk.nomor_tujuan = nomorAkhir(rekTujuan);
    }
  }

  // Bayar cicilan dari AI ("bayar cicilan spaylater 150rb"): tempelkan ke
  // rencananya sebagai cicilan berikutnya. Beberapa rencana penyedia itu →
  // ditanya yang mana (SPEC-kantong-sendiri D-2). Tidak ada rencana: tagihan
  // paylater → pindah kantong ke kantong utang penyedianya (D-4); selain itu
  // tetap pengeluaran biasa (uangnya memang keluar), dengan catatan.
  if (dariAi && typeof sebutanCicilan === "string" && row.type === "expense") {
    const [{ data: rencana }, { data: bayar }] = await Promise.all([
      supabase.from("cicilan").select("id, nama, penyedia, category, tenor, jatuh_tempo_awal, nominal"),
      // Hanya yang sudah tercatat: draft belum membayar apa pun (SPEC-tagihan-cicilan).
      supabase.from("transactions").select("cicilan_id, cicilan_ke").not("cicilan_id", "is", null).eq("status", "confirmed"),
    ]);
    const dibayar: Record<string, number[]> = {};
    for (const b of (bayar ?? []) as { cicilan_id: string; cicilan_ke: number | null }[]) {
      if (b.cicilan_ke) (dibayar[b.cicilan_id] ??= []).push(b.cicilan_ke);
    }
    const kandidat = kandidatCicilan(sebutanCicilan, (rencana ?? []) as Cicilan[], dibayar, isoLokal(new Date()));
    const penyedia = penyediaPaylater(sebutanCicilan);
    // Sebutan nama barang ("cicilan hp") cukup yang jatuh temponya terdekat; sebutan penyedia saja ditanyakan.
    const pilih = kandidat.length === 1 || (kandidat.length > 1 && !penyedia) ? kandidat[0] : null;
    if (pilih) {
      row.cicilan_id = pilih.rencana.id;
      row.cicilan_ke = pilih.ke;
      row.category = pilih.rencana.category;
      row.merchant = pilih.rencana.nama;
      row.description = keteranganCicilan(pilih.rencana, pilih.ke);
    } else if (kandidat.length > 1) {
      petunjuk.cicilan = penyedia;
      row.merchant = penyedia;
      row.status = "needs_review";
    } else if (penyedia) {
      Object.assign(row, { type: "transfer", category: "other", merchant: penyedia, kelompok: null });
      target = penyedia;
      petunjuk.tujuan = penyedia;
    } else {
      row.description = [row.description, `Rencana cicilan “${sebutanCicilan}” belum dicatat`].filter(Boolean).join(" · ");
    }
  }

  let kantong: (typeof daftar)[number] | null;
  let tujuan: (typeof daftar)[number] | null;
  const p = dariAi ? (pinjaman as { arah: "beri" | "terima_bayar" | "pinjam" | "bayar"; pihak: string } | null) : null;
  if (p && daftar.length > 0) {
    // Lend & Borrow dari AI ("minjemin budi 200rb dari bca"): pindah kantong
    // antara kantong uang dan kantong orang/kartu. Orang yang belum ada
    // dibuatkan kantongnya — pinjaman ke orang baru itu wajar. Kartu kredit
    // yang belum terdaftar tidak (tagihannya tidak diketahui): sisi kartunya
    // dikosongkan, jadi draft yang menanyakan kantongnya (SPEC-tagihan-cicilan).
    let pihak = cocokkanKantong(p.pihak, daftar.filter((k) => k.kind === "orang" || k.kind === "kredit"));
    if (!pihak && !tampakKartuKredit(p.pihak)) {
      const { data: baru } = await supabase
        .from("user_accounts")
        .insert({ user_id: userId, name: p.pihak, kind: "orang", emoji: EMOJI_ORANG, saldo_awal: 0, saldo_per: SALDO_PER_PINJAMAN })
        .select(KOLOM)
        .single();
      pihak = (baru as (typeof daftar)[number] | null) ?? null;
    }
    const uang = cocokkanKantong(row.payment_method as string | null, dicocokkan.filter(kantongUang));
    const arah = uang ? arahPindah(p.arah, uang.id, pihak?.id ?? "") : null;
    const semua = [...daftar, ...(pihak ? [pihak] : [])];
    kantong = arah ? (semua.find((k) => k.id === arah.dari) ?? null) : null;
    tujuan = arah ? (semua.find((k) => k.id === arah.ke) ?? null) : null;
    row.type = "transfer";
    row.category = "other";
    row.merchant = pihak?.name ?? p.pihak;
  } else {
    kantong =
      daftar.find((k) => k.id === row.kantong_id) ??
      // Orang (Lend & Borrow) hanya lewat pindah kantong; "kopi 25rb budi" bukan pinjaman.
      cocokkanKantong(row.payment_method as string | null, row.type === "transfer" ? dicocokkan : dicocokkan.filter((k) => k.kind !== "orang")) ??
      // "pakai cc mandiri" → kartu "Kartu kredit Mandiri" (SPEC-perbaikan-temuan G4).
      (dariAi ? cocokkanKartu(row.payment_method as string | null, daftar) : null);
    tujuan =
      row.type === "transfer"
        ? (daftar.find((k) => k.id === row.kantong_tujuan_id) ?? cocokkanKantong(target, dicocokkan))
        : null;
  }
  row.kantong_id = kantong?.id ?? null;
  row.kantong_tujuan_id = tujuan && tujuan.id !== kantong?.id ? tujuan.id : null;
  if (kantong) row.payment_method = kantong.name;

  // Sisi yang kantongnya belum ada: namanya diingat untuk "+ Buat kantong <nama>" (A-1).
  if (!kantong && typeof row.payment_method === "string") petunjuk.sumber ??= row.payment_method;
  if (row.type === "transfer" && !row.kantong_tujuan_id && target) petunjuk.tujuan ??= target;
  // Uang masuk dari bank/e-wallet (bukan orang) yang belum jadi kantong, dari gambar (B-4):
  // ditanya "Uang dari Jago ini dari rekeningmu sendiri?" — bukan langsung kantong asalnya.
  const lembaga = !p && row.type === "transfer" && !kantong && row.source !== "text" ? namaLembaga(row.payment_method as string | null) : null;
  if (lembaga) petunjuk.lembaga = lembaga;

  // Ingat kategori per merchant (SPEC-ingat-kategori): transaksi terakhir dari
  // merchant yang sama menggantikan tebakan AI ("WAITENJOY" yang pernah
  // dibetulkan jadi Laundry tidak lupa lagi). Pinjaman, cicilan, dan belanja
  // yang dipecah dari rincian ketikan kategorinya ditentukan alurnya sendiri.
  const dipecah = Array.isArray(rincian) && rincian.length > 1;
  let diIngat = false;
  // Kamus awalan merchant (SPEC-ketepatan-ai C1): nama yang jelas kategorinya ("QRIS IDM …" = Indomaret,
  // ShopeeFood, SPP). Ketikan asli ikut dibaca (merchant sering kosong pada "bayar spp anak 500rb").
  const bisaKamus = dariAi && !p && !row.cicilan_id && !dipecah && row.type === "expense";
  const slugKamus = bisaKamus ? slugDariKamus([row.merchant, row.description, row.source === "text" ? row.raw_ocr_text : null].filter(Boolean).join(" ")) : null;
  if (dariAi && !p && !row.cicilan_id && !dipecah && (row.type === "expense" || row.type === "income") && row.merchant) {
    const ingat = await ambilIngatanDetail(supabase, String(row.merchant), String(row.type));
    // K3b: ingatan yang hanya cocok lewat awalan nama ("Shopee" untuk "ShopeeFood") dikalahkan kamus;
    // ingatan dengan nama yang sama persis tetap menang (koreksi user untuk merchant itu).
    if (ingat && !(slugKamus && !ingat.persis)) {
      Object.assign(row, { category: ingat.category, kelompok: ingat.kelompok });
      diIngat = true;
    }
  }
  // Kamus menggantikan tebakan AI, kecuali ingatan yang persis sudah menentukan. Hanya bila kategorinya ada di akun.
  if (bisaKamus && !diIngat) {
    const slug = slugKamus;
    if (slug && slug !== row.category) {
      const { data: ada } = await supabase.from("categories").select("slug").eq("type", "expense").eq("slug", slug).maybeSingle();
      if (ada) row.category = slug;
    }
  }

  // Begitu user punya kantong, tiap transaksi harus jelas kantongnya — kalau
  // tidak, saldonya diam-diam meleset (mis. kantong yang disebut sudah
  // dihapus). Hasil AI yang kantongnya tidak cocok jadi draft "Perlu
  // dibenerin"; isian manual ditolak karena user-nya ada di depan form.
  const kurangKantong = !row.kantong_id || (row.type === "transfer" && !row.kantong_tujuan_id);
  if (daftar.length > 0 && kurangKantong) {
    if (!dariAi) throw new KantongKurang(row.kantong_id ? "Pilih kantong tujuannya dulu." : "Pilih kantongnya dulu.");
    row.status = "needs_review";
  }
  // Belum punya kantong sama sekali: "transfer" dari AI tidak bisa dipastikan
  // pindah kantong sendiri, jadi dicatat pengeluaran seperti dulu.
  if (dariAi && daftar.length === 0 && row.type === "transfer") row.type = "expense";
  // Jam transaksi (SPEC-saldo-waktu). Dari AI: jam tertera/disebut, perkiraan
  // bagian hari, atau jam saat dicatat. Di hari saldo kantongnya, jam yang
  // belum pasti ditanyakan dulu ("Tadi itu jam berapa?") — transaksi sebelum
  // jam saldo tidak boleh memotong saldo yang sudah mencakupnya.
  if (dariAi) {
    const j = jamTransaksi({ time: jam as string | null, hint: petunjuk_jam as PetunjukJam | null }, String(row.transaction_date));
    row.waktu = j.waktu;
    const cek = { transaction_date: String(row.transaction_date), waktu: j.waktu, perkiraan: j.perkiraan };
    if ([kantong, tujuan].some((k) => k && perluTanyaJam(cek, saldoSejak(k)))) {
      row.waktu = null;
      row.status = "needs_review";
    }
  }


  const amount = Number(row.amount);
  const date = String(row.transaction_date);

  // Duplikat (SPEC-catat-andal): hasil AI yang sama persis dengan transaksi
  // tercatat — nominal, jenis, tanggal, jam (menit), kantong — jadi draft dan
  // ditanya "Catat lagi?"; user yang memutuskan. Merchant sengaja tidak
  // dibandingkan: AI membacanya berbeda-beda antar unggahan.
  if (dariAi && row.status === "confirmed") {
    const sama = (q: ReturnType<typeof cariSama>, kolom: string, nilai: unknown) => (nilai == null ? q.is(kolom, null) : q.eq(kolom, nilai));
    const cariSama = () =>
      supabase
        .from("transactions")
        .select("id")
        .eq("status", "confirmed")
        .is("induk_id", null)
        .eq("type", String(row.type))
        .eq("amount", amount)
        .eq("transaction_date", date);
    let q = sama(sama(cariSama(), "waktu", row.waktu), "kantong_id", row.kantong_id);
    if (row.type === "transfer") q = sama(q, "kantong_tujuan_id", row.kantong_tujuan_id);
    const { data: kembar } = await q.limit(1);
    if (kembar?.[0]) {
      row.duplikat_dari = (kembar[0] as { id: string }).id;
      row.status = "needs_review";
    }
  }

  // Periksa dulu (SPEC-periksa-dulu D1): hasil Catat selalu jadi draft dulu, juga
  // bila semua isian sudah lengkap — tersimpan (dihitung) baru setelah user menekan
  // Simpan. Catat manual tidak berubah: formnya sendiri adalah cek.
  if (dariAi) {
    if (raguAi) petunjuk.ragu = true;
    // Tanggal tidak tertera di bukti (SPEC-ketepatan-ai B2): dipakai hari ini, jadi wajib dicek satu per satu.
    if (tanggal_tebakan === true) {
      petunjuk.ragu = true;
      petunjuk.tanggal_tebakan = true;
    }
    if (daftar.length === 0) petunjuk.tanpa_kantong = true;
    row.status = "needs_review";
  }

  // Teks asli/OCR hanya disimpan untuk draft, sebagai bahan membetulkan.
  if (row.status === "confirmed") row.raw_ocr_text = null;
  // Petunjuk kantong hanya berguna selama jadi draft.
  if (row.status === "needs_review" && Object.values(petunjuk).some(Boolean)) row.bukti_transfer = simpanPetunjuk(row.bukti_transfer, petunjuk);

  // Belanja campuran yang diketik dengan rinciannya (SPEC-metode-budget):
  // satu transaksi dengan beberapa bagian — aslinya memegang bagian pertama,
  // bagian lain baris sendiri yang menempel lewat pecahan_dari.
  type Bagian = { amount: number; category: string; kelompok: string | null; description: string | null };
  const bagian = dariAi && row.type === "expense" && Array.isArray(rincian) && rincian.length > 1 ? (rincian as Bagian[]) : null;
  if (bagian) Object.assign(row, { ...bagian[0], description: bagian[0].description ?? row.description });

  // Struk campuran (SPEC-tawar-pecah): usulannya disimpan untuk ditawarkan,
  // tidak langsung dipecah. Bukan untuk pinjaman, cicilan, atau yang sudah dipecah.
  const usulan = Array.isArray(usulan_pecah) && usulan_pecah.length > 1 ? (usulan_pecah as Bagian[]) : null;
  if (usulan && dariAi && !bagian && !p && !row.cicilan_id && row.type === "expense" && usulan.reduce((n, b) => n + b.amount, 0) === Number(row.amount)) {
    row.usulan_pecah = JSON.stringify(usulan);
  }

  const { data: tersimpan, error } = await supabase.from("transactions").insert(row).select().single();

  if (error) throw new Error(error.message);

  // Biaya admin / cashback: baris sendiri yang menempel ke induknya. Kalau
  // gagal, induknya tetap tersimpan — lebih baik kurang satu ikutan daripada
  // transaksi utamanya hilang.
  const ikutan = barisIkutan(
    tersimpan,
    { biaya_admin: biaya_admin as number | null, cashback: cashback as number | null },
    tujuan?.name,
  );
  // Cashback dari bukti e-wallet (SPEC-lengkapi K2): dikreditkan ke kantong
  // e-wallet perantaranya (mis. ShopeePay), bukan kantong sumber dananya.
  const kantongCb = ikutan && ikutan.type === "income" && typeof dompet === "string" ? kantongCashback(dompet, daftar) : null;
  if (ikutan) await supabase.from("transactions").insert(kantongCb ? { ...ikutan, kantong_id: kantongCb.id, payment_method: kantongCb.name } : ikutan);

  // Tanggal, jam, kantong, merchant, jenis & status disalin trigger dari aslinya.
  if (bagian) {
    await supabase.from("transactions").insert(
      bagian.slice(1).map((b) => ({
        ...b,
        user_id: userId,
        type: "expense",
        status: tersimpan.status,
        source: tersimpan.source,
        transaction_date: tersimpan.transaction_date,
        kantong_id: tersimpan.kantong_id,
        pecahan_dari: tersimpan.id,
      })),
    );
  }

  // Pertanyaan berikutnya untuk obrolan, kalau belum lengkap.
  const semua = [...daftar, ...[kantong, tujuan].filter((k): k is NonNullable<typeof k> => Boolean(k))];
  const pertanyaan = pertanyaanDraft(tersimpan, (id) => {
    const k = semua.find((x) => x.id === id);
    return k ? saldoSejak(k) : undefined;
  });
  return { transaction: tersimpan, pertanyaan };
}
