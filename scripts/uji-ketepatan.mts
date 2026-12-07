/**
 * Uji ketepatan AI (SPEC-ketepatan-ai): pencocokan sebutan merchant (A1), rentang
 * waktu bawaan Tanya AI (A3), bukti gagal/bukan transaksi (B1), tanggal tebakan (B2),
 * kamus merchant (C1), dan ingatan (C2 dibatalkan: terbaru tetap menang). Tanpa AI maupun database.
 */
import assert from "node:assert/strict";
import { ingatKategori, ingatKategoriDetail, lipatOcr, merchantMengandung, merchantSama, type BarisIngat } from "../src/lib/ingat.ts";
import { perbaikiBayarPaylater, saringHalusinasiPaylater } from "../src/lib/pinjaman.ts";
import { kategoriDariKamus, slugDariKamus } from "../src/lib/kamus-merchant.ts";
import { lengkapiArgumen, periodeDisebut, SEMUA_WAKTU_DARI, tanggalSah } from "../src/lib/tanya.ts";
import { buildSystemPrompt, normalize, penolakanBukti, teksBuktiGagal } from "../src/lib/extract.ts";
import { KATEGORI_BAWAAN } from "../src/lib/kategori.ts";
import { bacaPetunjuk, simpanPetunjuk } from "../src/lib/petunjuk.ts";
import { alasanTidakIkut } from "../src/lib/draft.ts";
import { usulUbahKategori, type KonteksUsulan, type TxUsulan } from "../src/lib/usulan.ts";

// ---------------------------------------------------------------- A1: sebutan merchant
assert.ok(merchantMengandung("MIDI KOTA WISATA 2", "MIDI"), "MIDI cocok dengan MIDI KOTA WISATA 2");
assert.ok(merchantMengandung("midi livingston f", "Midi"), "tanpa beda huruf");
assert.ok(merchantMengandung("MIDI KOTA WISATA 2", "midi kota"), "dua kata, keduanya awalan");
assert.ok(merchantMengandung("QRIS IDM TCJ7 BOSTON SQU", "idm"), "kata di tengah nama");
assert.ok(merchantMengandung("AFM RUKO ORANGE", "afm ruko"), "urutan tak dipaksa, tiap kata awalan");
assert.ok(merchantMengandung("Waitenjoy.com ROI", "waitenjoy"), "tanda baca tidak menghalangi");
assert.ok(!merchantMengandung("AMIDI", "MIDI"), "bukan awalan kata");
assert.ok(!merchantMengandung("MIDI KOTA WISATA 2", "mi"), "sebutan < 3 huruf ditolak");
assert.ok(!merchantMengandung("MIDI KOTA WISATA 2", ""), "kosong ditolak");
assert.ok(!merchantMengandung(null, "MIDI"));
assert.ok(!merchantMengandung("MIDI KOTA WISATA 2", "midi bandung"), "semua kata sebutan harus cocok");
// merchantSama (ingatan otomatis) sengaja TIDAK ikut longgar.
assert.ok(!merchantSama("MIDI KOTA WISATA 2", "MIDI"), "ingatan otomatis tetap ketat");

// usul_ubah_kategori memakai sebutan: catatan jujur untuk beberapa nama.
{
  const BCA = "00000000-0000-4000-8000-000000000001";
  let n = 0;
  const tx = (isi: Partial<TxUsulan>): TxUsulan =>
    ({
      id: `10000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
      amount: 17100,
      type: "expense",
      status: "confirmed",
      source: "statement",
      merchant: null,
      description: null,
      category: "other",
      kantong_id: BCA,
      kantong_tujuan_id: null,
      transaction_date: "2026-11-05",
      waktu: null,
      updated_at: "2026-11-05T10:00:00.000000+00:00",
      ...isi,
    }) as TxUsulan;
  const k: KonteksUsulan = {
    hariIni: "2026-12-06",
    kantong: [],
    saldo: new Map(),
    kategori: [
      { type: "expense", slug: "groceries", name: "Belanja harian" },
      { type: "expense", slug: "other", name: "Lainnya" },
    ],
  };
  const banyak = usulUbahKategori({ expense: [tx({ merchant: "MIDI KOTA WISATA 2" }), tx({ merchant: "MIDI LIVINGSTON F" })], income: [] }, { merchant: "MIDI", kategori: "Belanja harian" }, k);
  assert.equal(banyak.usulan?.jumlah, 2);
  assert.ok(banyak.usulan!.catatan.some((c) => c.startsWith("Mencakup nama merchant: MIDI KOTA WISATA 2, MIDI LIVINGSTON F")), "menyebut nama yang ikut");
  assert.ok(!banyak.usulan!.catatan.some((c) => c.includes("Transaksi berikutnya")), "sebutan sebagian tidak berjanji soal berikutnya");
  const satu = usulUbahKategori({ expense: [tx({ merchant: "WAITENJOY.CO" }), tx({ merchant: "Waitenjoy.com" })], income: [] }, { merchant: "waitenjoy.co", kategori: "Belanja harian" }, k);
  assert.ok(satu.usulan!.catatan.some((c) => c.startsWith("Transaksi berikutnya")), "nama yang sama tetap berjanji");
}

// ---------------------------------------------------------------- A3: rentang waktu bawaan
assert.ok(!periodeDisebut("Ada berapa transaksi saya yang masih berkategori Lainnya?"), "tanpa periode");
assert.ok(!periodeDisebut("Cari semua transaksi dengan merchant MIDI KOTA WISATA"), "tanpa periode");
assert.ok(periodeDisebut("Berapa pengeluaran saya bulan ini?"));
assert.ok(periodeDisebut("belanja di Shopee minggu lalu"));
assert.ok(periodeDisebut("total kopi kemarin"));
assert.ok(periodeDisebut("pengeluaran Juli berapa?"));
assert.ok(periodeDisebut("pemasukan 2026"));
assert.ok(periodeDisebut("hari ini makan apa"));
assert.ok(!periodeDisebut("Ada berapa transaksi Lainnya sepanjang waktu, sejak awal?"), "semua waktu bukan periode");
assert.ok(!periodeDisebut("total belanja di Alfamart sejak awal"), "sejak awal = semua waktu");
assert.ok(!periodeDisebut("berapa total seluruh waktu"), "seluruh waktu");
const dari = (a: Record<string, unknown>) => [a.dari, a.sampai];
assert.deepEqual(dari(lengkapiArgumen("cari_transaksi", {}, "2026-12", "berapa transaksi Lainnya?")), [SEMUA_WAKTU_DARI, undefined], "tanpa periode: semua waktu");
assert.deepEqual(dari(lengkapiArgumen("cari_transaksi", {}, "2026-12", "pengeluaran bulan ini")), ["2026-12-01", "2026-12-31"], "periode disebut: bulan yang dilihat");
assert.deepEqual(dari(lengkapiArgumen("cari_transaksi", { dari: "2026-07-01", sampai: "2026-07-31" }, "2026-12", "tanpa periode")), ["2026-07-01", "2026-07-31"], "isian model dihormati");
assert.deepEqual(dari(lengkapiArgumen("cari_transaksi", {}, "2026-12")), ["2026-12-01", "2026-12-31"], "tanpa teks pertanyaan: perilaku lama");
assert.deepEqual(lengkapiArgumen("saldo_kantong", {}, "2026-12", "apa saja"), {}, "alat lain tidak diubah");

// ---------------------------------------------------------------- tanggalSah tidak boleh melempar galat
assert.equal(tanggalSah("2026-12-06"), true);
assert.equal(tanggalSah("2028-02-29"), true, "kabisat");
for (const salah of ["2026-13-40", "2026-02-30", "2026-00-10", "2026-12-32", "abc", "2026-1-1", "", null, undefined, 20261206]) assert.equal(tanggalSah(salah), false, `tanggal tidak sah: ${String(salah)}`);

// ---------------------------------------------------------------- C1: kamus merchant
const bawaan = KATEGORI_BAWAAN;
for (const [teks, slug] of [
  ["QRIS IDM TCJ7 BOSTON SQU", "groceries"],
  ["QRIS IDM TZ3D CIANGSANA", "groceries"],
  ["MIDI KOTA WISATA 2", "groceries"],
  ["AFM RUKO ORANGE", "groceries"],
  ["Indomaret Point", "groceries"],
  ["Alfamart Ciangsana", "groceries"],
  ["ShopeeFood", "food"],
  ["GoFood", "food"],
  ["Grab Food Bekasi", "food"],
  ["SPBU BP GUNUNG PUTRI", "transport"],
  ["BP CIANGSANA", "transport"],
  ["Token PLN 100.000", "bills"],
  ["byU", "bills"],
  ["bayar spp anak 500rb", "education"],
  ["Shopee Indonesia", "shopping"],
  ["PT Tokopedia", "shopping"],
] as const) {
  assert.equal(slugDariKamus(teks), slug, `kamus: ${teks}`);
  assert.equal(kategoriDariKamus(teks, bawaan), slug, `kamus + akun: ${teks}`);
}
for (const teks of ["Warteg Selera Bahari", "WAITENJOY.COM ROI", "Kopi Kenangan", "", "Shopee PayLater", "SPayLater", "ShopeePay", "AMIDI Store", "Dkriuk Samber"]) {
  assert.equal(slugDariKamus(teks), null, `kamus tidak menyentuh: "${teks}"`);
}
assert.equal(slugDariKamus(null), null);
assert.equal(kategoriDariKamus("ShopeeFood 2000", bawaan.filter((c) => c.slug !== "food")), null, "kategori tidak ada di akun: tidak dipakai");
assert.equal(kategoriDariKamus("ShopeeFood", [{ type: "income", slug: "food" }]), null, "hanya kategori pengeluaran");
assert.equal(kategoriDariKamus("ShopeeFood", bawaan.filter((c) => c.slug !== "food")), null, "tidak jatuh ke aturan Shopee yang kebetulan ada");

// ---------------------------------------------------------------- C2 (dibatalkan): yang terbaru menang, juga saat seri
// Koreksi user ("waitenjoy itu laundry") tidak boleh terlupa hanya karena riwayat lamanya satu lawan satu.
const b = (merchant: string, category: string, extra: Partial<BarisIngat> = {}): BarisIngat => ({ merchant, category, type: "expense", ...extra });
assert.deepEqual(ingatKategori([b("Shopee", "bills"), b("Shopee", "shopping")], "Shopee", "expense"), { category: "bills", kelompok: null }, "seri 1-1: koreksi terbaru menang");
assert.deepEqual(ingatKategori([b("Shopee", "bills"), b("Shopee", "shopping"), b("Shopee", "shopping")], "Shopee", "expense"), { category: "bills", kelompok: null }, "terbaru menang walau minoritas");
assert.equal(ingatKategori([b("Shopee", "other"), b("Shopee", "other")], "Shopee", "expense"), null, "Lainnya tidak diingat");
assert.equal(ingatKategori([b("Kopi", "food")], "Kopi Kenangan Mantan", "expense"), null, "awalan terlalu pendek tidak cocok");

// ---------------------------------------------------------------- K3b: ingatan persis vs lewat awalan
assert.deepEqual(ingatKategoriDetail([b("Shopee", "bills")], "Shopee", "expense"), { category: "bills", kelompok: null, persis: true }, "nama sama persis");
assert.equal(ingatKategoriDetail([b("SHOPEE", "bills")], "shopee", "expense")?.persis, true, "beda huruf besar-kecil tetap persis");
assert.equal(ingatKategoriDetail([b("QRIS IDM TCJ7", "food")], "qris idm-tcj7", "expense")?.persis, true, "beda tanda baca tetap persis");
assert.equal(ingatKategoriDetail([b("Shopee", "bills")], "ShopeeFood", "expense")?.persis, false, "awalan: Shopee untuk ShopeeFood");
assert.equal(ingatKategoriDetail([b("WAITENJOY.CO", "food")], "WAITENJOY.COM", "expense")?.persis, false, "nama terpotong bukan persis");
assert.equal(ingatKategoriDetail([b("Shopee", "bills")], "Lazada", "expense"), null, "tidak cocok");
assert.deepEqual(ingatKategori([b("Shopee", "bills")], "ShopeeFood", "expense"), { category: "bills", kelompok: null }, "ingatKategori lama tetap mengembalikan hasilnya (impor & Lengkapi tidak berubah)");

// ---------------------------------------------------------------- C3: salah baca OCR pada nama merchant
assert.equal(lipatOcr("waitenjoycomro1"), "waitenjoycomroi");
assert.equal(lipatOcr("waitenjoycomr01"), "waitenjoycomroi");
assert.ok(merchantSama("WAITENJOY.COM RO1", "WAITENJOY.COM ROI"), "RO1 = ROI");
assert.ok(merchantSama("WAITENJOY.COM R01", "WAITENJOY.COM ROI"), "R01 = ROI");
assert.ok(merchantSama("WAITENJOY.COM R01", "WAITENJOY.COM RO1"), "R01 = RO1");
assert.ok(merchantSama("WAITENJOY.CO", "WAITENJOY.COM R01"), "aturan awalan tetap bekerja pada nama yang dilipat");
assert.ok(merchantSama("Alfamart", "AIfamart"), "l dan I tertukar");
assert.ok(!merchantSama("WAITENJOY.COM ROI", "WAITENJOY.COM RAI"), "huruf lain yang benar-benar beda tetap beda");
assert.ok(!merchantSama("QRIS IDM TCJ7 BOSTON SQU", "QRIS IDM TZ3D CIANGSANA"), "toko lain tetap beda");
assert.ok(!merchantSama("Kopi Kenangan", "Kopi Janji Jiwa"), "merchant berbeda tetap beda");
// Aturan lama tidak berubah.
assert.ok(merchantSama("WAITENJOY.CO", "WAITENJOY.COM"), "terpotong tetap cocok");
assert.ok(!merchantSama("Kopi", "Kopi Kenangan"), "awalan terlalu pendek tetap ditolak");
// Ingatan memakai riwayat bersalah-baca; persis ikut melipat.
const riwayatWaitenjoy = [b("WAITENJOY.COM RO1", "food"), b("WAITENJOY.COM R01", "food")];
assert.deepEqual(ingatKategori(riwayatWaitenjoy, "WAITENJOY.COM ROI", "expense"), { category: "food", kelompok: null }, "riwayat RO1/R01 dikenali untuk ROI");
assert.equal(ingatKategoriDetail(riwayatWaitenjoy, "WAITENJOY.COM ROI", "expense")?.persis, true, "nama yang dilipat dianggap persis");
assert.equal(ingatKategoriDetail([b("Shopee", "bills")], "ShopeeFood", "expense")?.persis, false, "Shopee vs ShopeeFood tetap bukan persis");

// ---------------------------------------------------------------- B5: pengaman halusinasi paylater
{
  const dasar = { paylater: null, cicilan: null, merchant: null as string | null, payment_method: null as string | null, amount: 16_500 };
  const halu = { ...dasar, merchant: "Shopee PayLater", cicilan: "Shopee PayLater", paylater: { penyedia: "Shopee PayLater", tenor: null, per_cicilan: null, jatuh_tempo: null }, payment_method: "ShopeePay" };
  const bersih = saringHalusinasiPaylater(halu, "JUS ANTARA ESB - QRIS 16500 shopeepay");
  assert.deepEqual([bersih.paylater, bersih.cicilan, bersih.merchant, bersih.payment_method], [null, null, null, "ShopeePay"], "dikarang model: dibuang; ShopeePay yang disebut ketikan tetap");
  assert.equal(bersih.amount, 16_500, "bidang lain tidak disentuh");
  // Ketikan yang memang bicara paylater/cicilan: tidak berubah (objek yang sama).
  for (const teks of ["beli sepatu 300rb spaylater 3x", "bayar spaylater 150rb dari seabank", "bayar cicilan spinjam 350rb", "beli hp 3jt kredivo 6x", "cicilan laptop 500rb", "bayar tagihan shopee paylater", "angsuran motor 800rb", "beli tv 5jt 12 x"]) {
    assert.equal(saringHalusinasiPaylater(halu, teks), halu, `dipertahankan: ${teks}`);
  }
  // Tanpa halusinasi: objek yang sama.
  const biasa = { ...dasar, merchant: "Warteg Bahari", payment_method: "ShopeePay" };
  assert.equal(saringHalusinasiPaylater(biasa, "warteg 17rb shopeepay"), biasa);
  // Hanya merchant nama paylater (tanpa paylater/cicilan): dikosongkan.
  assert.equal(saringHalusinasiPaylater({ ...dasar, merchant: "SPayLater" }, "es teh 5rb").merchant, null);
  assert.equal(saringHalusinasiPaylater({ ...dasar, payment_method: "Kredivo" }, "kopi 20rb").payment_method, null, "payment_method nama paylater tanpa petunjuk dikosongkan");
  // Merchant lain yang kebetulan mengandung kata biasa tidak ikut dibuang.
  assert.equal(saringHalusinasiPaylater({ ...dasar, merchant: "Shopee Indonesia" }, "beli case hp 35rb").merchant, "Shopee Indonesia");
}

// ---------------------------------------------------------------- B6: bayar tagihan paylater, sumber uang
{
  const kantong = ["SeaBank", "BRI", "Jago", "Shopee PayLater"];
  const groqKeliru = { paylater: null, cicilan: null as string | null, payment_method: "Shopee PayLater" as string | null, amount: 150_000 };
  // Kasus nyata UAT lokal: Groq mengisi sumber dengan nama paylater dan melewatkan cicilan.
  const a = perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb dari seabank", kantong);
  assert.deepEqual([a.payment_method, a.cicilan, a.amount], ["SeaBank", "Shopee PayLater", 150_000], "sumber dari kantong yang disebut; cicilan terisi");
  assert.equal(perbaikiBayarPaylater(groqKeliru, "bayar tagihan spaylater pake bri", kantong).payment_method, "BRI", "pake");
  assert.equal(perbaikiBayarPaylater(groqKeliru, "lunasi spaylater 150rb via jago", kantong).payment_method, "Jago", "via");
  assert.equal(perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb dari Sea Bank", kantong).payment_method, "SeaBank", "spasi di nama kantong tidak menghalangi");
  const tanpaSumber = perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb", kantong);
  assert.deepEqual([tanpaSumber.payment_method, tanpaSumber.cicilan], [null, "Shopee PayLater"], "sumber tidak disebut: dikosongkan supaya ditanya");
  assert.equal(perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb dari bank antah berantah", kantong).payment_method, null, "kantong yang disebut tidak ada di daftar: dikosongkan");
  assert.equal(perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb dari shopee paylater", kantong), groqKeliru, "sumbernya paylater itu sendiri: dibiarkan (belanja, bukan pelunasan)");
  const objekKosong = { ...groqKeliru, payment_method: null, cicilan: null, paylater: { penyedia: "Shopee PayLater", tenor: null, per_cicilan: null, jatuh_tempo: null } };
  const c = perbaikiBayarPaylater(objekKosong, "bayar spaylater 150rb dari seabank", kantong);
  assert.deepEqual([c.paylater, c.cicilan, c.payment_method], [null, "Shopee PayLater", "SeaBank"], "B6b: paylater hanya nama = pelunasan, bukan rencana cicilan");
  const adaTenor = { ...objekKosong, paylater: { penyedia: "Shopee PayLater", tenor: 3, per_cicilan: null, jatuh_tempo: null } };
  assert.equal(perbaikiBayarPaylater(adaTenor, "bayar spaylater 150rb dari seabank", kantong), adaTenor, "B6b: paylater bertenor dibiarkan");
  assert.equal(perbaikiBayarPaylater({ ...groqKeliru, cicilan: "Shopee PayLater" }, "bayar spaylater 150rb dari seabank", kantong).payment_method, "SeaBank", "cicilan sudah terisi: sumber tetap dibetulkan");
  // Penyedia lain.
  assert.deepEqual([perbaikiBayarPaylater({ ...groqKeliru, payment_method: "SPinjam" }, "bayar cicilan spinjam 350rb dari jago", kantong).payment_method, perbaikiBayarPaylater({ ...groqKeliru, payment_method: "SPinjam" }, "bayar cicilan spinjam 350rb dari jago", kantong).cicilan], ["Jago", "SPinjam"]);
  // Tidak berubah (objek yang sama): sudah benar, belanja, tanpa kata bayar, tanpa penyedia.
  const benar = { paylater: null, cicilan: "Shopee PayLater", payment_method: "SeaBank" };
  assert.equal(perbaikiBayarPaylater(benar, "bayar spaylater 150rb dari seabank", kantong), benar, "sudah benar");
  const belanja = { paylater: { penyedia: "Shopee PayLater", tenor: 3, per_cicilan: null, jatuh_tempo: null }, cicilan: null, payment_method: null };
  assert.equal(perbaikiBayarPaylater(belanja, "bayar sepatu 300rb spaylater 3x", kantong), belanja, "ada hasil paylater (belanja bertenor)");
  const pakai = { paylater: null, cicilan: null, payment_method: "Shopee PayLater" };
  assert.equal(perbaikiBayarPaylater(pakai, "bayar listrik 100rb pakai spaylater", kantong), pakai, "memakai paylater sebagai sumber = belanja");
  assert.equal(perbaikiBayarPaylater(pakai, "beli hp 3jt kredivo 6x", kantong), pakai, "tanpa kata bayar");
  assert.equal(perbaikiBayarPaylater(pakai, "bayar kopi 25rb gopay", kantong), pakai, "tanpa penyedia paylater");
  const biasa = { paylater: null, cicilan: null, payment_method: "ShopeePay" };
  assert.equal(perbaikiBayarPaylater(biasa, "bayar warteg 17rb shopeepay", kantong), biasa, "ShopeePay biasa tidak dianggap paylater");
  assert.deepEqual(perbaikiBayarPaylater(groqKeliru, "bayar spaylater 150rb dari seabank"), { ...groqKeliru, cicilan: "Shopee PayLater", payment_method: null }, "tanpa daftar kantong: dikosongkan, tidak error");
}

// ---------------------------------------------------------------- B1 & B2: status & tanggal bukti
const dasar = { amount: 0, type: "expense" as const, category: "other", transaction_date: "2026-10-11", document_type: "payment_proof" as const };
assert.equal(normalize({ ...dasar }, undefined, true).status_bukti, "berhasil", "bawaan berhasil");
assert.equal(normalize({ ...dasar, status_bukti: "gagal" }, undefined, true).status_bukti, "gagal");
assert.equal(normalize({ ...dasar, status_bukti: "bukan_transaksi" }, undefined, true).status_bukti, "bukan_transaksi");
assert.equal(normalize({ ...dasar, status_bukti: "ngawur" as never }, undefined, true).status_bukti, "berhasil", "nilai tak dikenal = berhasil");
assert.equal(normalize({ ...dasar }, undefined, true).tanggal_terbaca, true, "bawaan: tanggal terbaca");
assert.equal(normalize({ ...dasar, tanggal_terbaca: false }, undefined, true).tanggal_terbaca, false);
assert.equal(normalize({ ...dasar, status_bukti: "gagal" }, undefined, false).status_bukti, undefined, "ketikan tidak membawa status bukti");
assert.deepEqual(penolakanBukti({ status_bukti: "gagal" })?.kode, "gagal");
assert.match(penolakanBukti({ status_bukti: "gagal" })!.pesan, /gagal dan dananya dikembalikan/);
assert.deepEqual(penolakanBukti({ status_bukti: "bukan_transaksi" })?.kode, "bukan_transaksi");
assert.match(penolakanBukti({ status_bukti: "bukan_transaksi" })!.pesan, /bukan bukti transaksi/);
assert.equal(penolakanBukti({ status_bukti: "berhasil" }), null);
assert.equal(penolakanBukti({}), null);
assert.equal(penolakanBukti(null), null);
for (const t of ["Transaksimu gagal, silakan coba lagi", "Dana Telah Dikembalikan", "Pembayaran gagal", "Saldo Kaget telah berakhir pada 11-10-2026 23:59", "Pesanan sudah dibatalkan"]) assert.ok(teksBuktiGagal(t), `gagal: ${t}`);
for (const t of ["Terima kasih sudah membeli", "Berhasil", "Total Pembayaran Rp12.250", "Cashback up to 100rb, berakhir pada akhir bulan"]) assert.ok(!teksBuktiGagal(t), `bukan gagal: ${t}`);
// Tanggal tebakan dibawa lewat petunjuk dan membuat draft tidak ikut "Simpan semua".
{
  const p = simpanPetunjuk(null, { ragu: true, tanggal_tebakan: true });
  assert.deepEqual([bacaPetunjuk(p).ragu, bacaPetunjuk(p).tanggal_tebakan], [true, true]);
  const draft = { status: "needs_review", amount: 100990, type: "expense", merchant: "Token PLN", category: "bills", kantong_id: "k1", kantong_tujuan_id: null, transaction_date: "2026-12-06", bukti_transfer: p, paylater: null, duplikat_dari: null };
  assert.equal(alasanTidakIkut(draft as never), "ragu");
}
// Prompt: aturan baru ada di prompt struk; ketikan tidak memuat bidang bukti.
{
  const struk = buildSystemPrompt("2026-12-06", { kategori: bawaan }, "struk");
  const ketik = buildSystemPrompt("2026-12-06", { kategori: bawaan }, "ketik");
  for (const t of ["status_bukti", "tanggal_terbaca", "bukan_transaksi", "Dana Telah Dikembalikan"]) assert.ok(struk.includes(t), `prompt struk memuat ${t}`);
  assert.ok(!ketik.includes("status_bukti"), "prompt ketikan tanpa status_bukti");
  for (const p of [struk, ketik]) {
    assert.ok(p.includes("NAMA PRODUK"), "aturan nominal nama produk (B3)");
    assert.ok(p.includes("payment_target"), "aturan target");
    assert.ok(p.includes('payment_method "BRI"'), "contoh isi saldo (B4)");
  }
}

console.log("✓ ketepatan ai: sebutan merchant, rentang waktu, kamus merchant, ingatan (terbaru menang), bukti gagal/bukan transaksi, tanggal tebakan, prompt");
