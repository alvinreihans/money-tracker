/**
 * Uji impor rekening koran (SPEC-impor-rekening): parser SeaBank, Jago
 * bulanan & riwayat, BRI terhadap potongan teks BUATAN yang meniru tata letak
 * aslinya (posisi x, baris berlapis, nama bulan, format angka) — bukan data
 * user. Validasi saldo, pengenal baris, aturan kategori, penggabungan bunga,
 * pasangan pindah kantong, "sudah tercatat", impor ulang, dan saldo.
 *
 * Pemakaian: npm run uji:rekening
 */
import assert from "node:assert/strict";
import { bacaRekening, cekSaldo } from "../src/lib/rekening/baca.ts";
import { GalatRekening, PESAN_BANK_LAIN, type BarisPdf } from "../src/lib/rekening/jenis.ts";
import { golongkan, rencanakan, ringkasRupiah, samaPemilik, type DepositoRencana, type KantongRencana, type MasukanRencana, type PeriodeRencana, type TransaksiLama } from "../src/lib/rekening/rencana.ts";
import type { HasilBaca } from "../src/lib/rekening/jenis.ts";
import { angkaID, angkaUS, susunBaris, tanggalTeks } from "../src/lib/rekening/teks.ts";
import { pihakBri } from "../src/lib/rekening/bri.ts";
import { bri as briContoh, briNov, briOkt, Halaman, jagoBulanan, jagoDepositoOkt, jagoGopay, jagoGopayTopUp, jagoKeSea, jagoRiwayat, jagoUat, seabank as seabankContoh, seabankBulan, seaDariJago } from "./contoh-rekening.mjs";
import { bersihkanMerchant, kategoriLayanan, layananGopay } from "../src/lib/rekening/merchant.ts";
import { hitungSaldo, type Kantong } from "../src/lib/kantong.ts";
import type { Rencana } from "../src/lib/rekening/rencana.ts";
import { rincianImpor, ubahKecuali } from "../src/lib/rekening/rincian.ts";

const pdf = (...hal: { items: { x: number; y: number; s: string }[] }[]): BarisPdf[] => susunBaris(hal);
const seabank = (akhir?: string) => pdf(...seabankContoh(akhir));
const bri = (akhir?: string) => pdf(...briContoh(akhir));

/** fmtIDR memakai spasi tak terputus. */
const sp = (t: string | null | undefined) => t?.replace(/ /g, " ") ?? t;

// ------------------------------------------------------------ teks dasar

assert.equal(angkaID("1.234.567"), 1234567);
assert.equal(angkaID("+7.813.240,00"), 7813240);
assert.equal(angkaID("-60.000"), -60000);
assert.equal(angkaID("0,67"), 0.67);
assert.equal(angkaUS("6,143,500.00"), 6143500);
assert.equal(tanggalTeks("04 Mei 2022"), "2022-05-04");
assert.equal(tanggalTeks("01 Agt 2026"), "2026-08-01");
assert.equal(tanggalTeks("02 Sep 2026"), "2026-09-02");
assert.equal(tanggalTeks("15 OCT 2026"), "2026-10-15");
assert.equal(tanggalTeks("03 Des 2022"), "2022-12-03");
assert.equal(tanggalTeks("31 May 2026"), "2026-05-31");

const sea = bacaRekening(seabank());
assert.equal(sea.format, "seabank");
assert.equal(sea.pemilik, "BUDI SANTOSO");
const rs = sea.rekening[0];
assert.deepEqual([rs.nomorAkhir, rs.dari, rs.sampai, rs.saldoAwal, rs.saldoAkhir, rs.baris.length], ["1234", "2026-09-01", "2026-09-30", 3_000_000, 911_040, 11]);
assert.deepEqual(
  rs.baris.map((b) => b.nominal),
  [200, -24_000, -40, -100_000, 50_000, -30_000, -400, 180, 15_000, -2_000_000, 100],
  "keluar/masuk dari posisi x",
);
assert.deepEqual(rs.baris.map((b) => b.jenis), ["Interest", "Payment", "Tax", "Transfer", "Transfer", "Top Up - eWallet", "Top Up - eWallet", "Interest", "Payment", "Time Deposit", "Interest"]);
assert.equal(rs.baris[2].pihak?.nama, "Savings Withholding Tax", "pihak dua baris");
assert.deepEqual(rs.baris[3].pihak, { nama: "BUDI SANTOSO", bank: "JAGO", nomor: "102000005678" }, "rekening lawan di baris tanggal");
assert.deepEqual(rs.baris[4].pihak, { nama: "ANI WIJAYA", bank: "SeaBank", nomor: "901000009999" });
assert.equal(rs.baris[0].jam, null, "SeaBank tanpa jam");
assert.equal(rs.baris[1].ref, "sea:1234:2026-09-01:-24000:2976200");
assert.deepEqual(sea.deposito, [{ nama: "Deposito Contoh", kode: "TD000000001-1", tenor: 6, satuan: "bulan", jatuhTempo: "2027-01-06", bunga: 6, pokok: 2_000_000 }]);

// Validasi saldo: saldo akhir yang tidak cocok → ditolak dengan pesan.
assert.throws(() => bacaRekening(seabank("911.041")), (e: unknown) => e instanceof GalatRekening && /tidak bisa dicocokkan/.test((e as Error).message) && /Tidak ada yang diimpor/.test((e as Error).message));
assert.match(cekSaldo({ ...rs, baris: rs.baris.map((b, i) => (i === 4 ? { ...b, saldo: 1 } : b)) }) ?? "", /saldo sesudah baris 2026-09-02/);

// Bank lain (K5).
assert.throws(
  () => bacaRekening(pdf(new Halaman().baris(700, [40, "REKENING KORAN"]).baris(680, [40, "Bank Contoh Lain"]))),
  (e: unknown) => e instanceof GalatRekening && (e as Error).message === PESAN_BANK_LAIN,
);
assert.equal(PESAN_BANK_LAIN, "Rekening koran dari bank ini belum bisa dibaca.");

const jb = bacaRekening(pdf(...jagoBulanan()));
assert.equal(jb.format, "jagoBulanan");
assert.equal(jb.pemilik, "BUDI SANTOSO");
assert.deepEqual(
  jb.rekening.map((r) => [r.saku, r.nomorAkhir, r.utama, r.saldoAwal, r.saldoAkhir, r.baris.length, r.dari, r.sampai]),
  [
    ["Kantong Utama", "5678", true, 1000, 176_008, 6, "2026-09-01", "2026-09-30"],
    ["Dana Darurat", "3928", false, 0, 400_800, 3, "2026-09-01", "2026-09-30"],
    ["Kantong Kosong", "8177", false, 0, 0, 0, "2026-09-01", "2026-09-30"],
  ],
);
const ju = jb.rekening[0].baris;
assert.deepEqual(ju.map((b) => b.jam), ["08:12", "08:13", "09:30", "12:00", "04:59", "04:59"]);
assert.deepEqual(ju.map((b) => b.nominal), [500_000, -400_000, 100_000, -25_000, 10, -2]);
assert.deepEqual(ju[0].pihak, { nama: "BUDI SANTOSO", bank: "ShopeePay", nomor: "6280000001234" });
assert.equal(ju[1].jenis, "Pindah uang antar Kantong");
assert.deepEqual(ju[1].pihak, { nama: "Dana Darurat", bank: "Jago", nomor: null });
assert.equal(ju[3].catatan, "Kopi");
assert.equal(jb.rekening[1].baris[0].jenis, "Pindah uang antar Kantong", "rincian terbungkus dua baris");
assert.equal(ju[0].ref, "jago:5678:2026-09-02T08:12:500000:501000");

const jr = bacaRekening(pdf(...jagoRiwayat()));
assert.equal(jr.format, "jagoRiwayat");
const rr = jr.rekening[0];
assert.deepEqual([rr.saku, rr.nomorAkhir, rr.utama, rr.dari, rr.sampai, rr.saldoAwal, rr.saldoAkhir, rr.baris.length], ["Kantong Utama", "5678", true, "2026-08-01", "2026-09-30", 0, 176_008, 7]);
assert.equal(rr.baris[0].tanggal, "2026-08-15", "bulan Indonesia (Agt)");
assert.equal(rr.baris[2].nominal, -400_000, "debit tanpa desimal");
assert.deepEqual(
  rr.baris.slice(1).map((b) => b.ref),
  ju.map((b) => b.ref),
  "pengenal sama dengan laporan bulanan walau ID# berbeda",
);

const br = bacaRekening(bri());
const rb = br.rekening[0];
assert.equal(br.format, "bri");
assert.equal(br.pemilik, "BUDI SANTOSO");
assert.deepEqual([rb.nomorAkhir, rb.dari, rb.sampai, rb.saldoAwal, rb.saldoAkhir, rb.baris.length], ["4321", "2026-09-01", "2026-09-30", 1_000_000, 730_500, 5]);
assert.deepEqual(rb.baris.map((b) => b.nominal), [-200_000, -2_500, -50_000, -5_000, -12_000]);
assert.equal(rb.baris[0].uraian, "Transfer BI-Fast ke Bank Lain - 1230009876 - Budi Santoso", "uraian dua baris");
assert.equal(rb.baris[0].jam, "09:00:00");
assert.equal(rb.baris[1].ref, "bri:4321:2026-09-01T09:00:00:-2500:797500");
assert.throws(() => bacaRekening(bri("730,501.00")), GalatRekening);
assert.deepEqual(pihakBri("Transfer BI-Fast dari PT BANK CONTOH - 1234567890 - Ani Wijaya"), { nama: "Ani Wijaya", bank: "PT BANK CONTOH", nomor: "1234567890" });
assert.deepEqual(pihakBri("Pembayaran BRIVA ke PT Contoh Jaya - 123456789 - Budi via BRImo"), { nama: "PT Contoh Jaya", bank: null, nomor: null });

// ------------------------------------------------------------ aturan

assert.equal(samaPemilik("BUDX SAXXXXX", "BUDI SANTOSO PUTRA"), true, "huruf tersamar");
assert.equal(samaPemilik("BUDI SANTOSO P", "BUDI SANTOSO PUTRA"), true, "kata terakhir terpotong");
assert.equal(samaPemilik("Budi Santoso Putra", "BUDI SANTOSO PUTRA"), true);
assert.equal(samaPemilik("DNID SXXX WXXX", "BUDI SANTOSO PUTRA"), false);
assert.equal(samaPemilik("BUDI", "BUDI SANTOSO"), false, "satu kata terlalu lemah");
assert.equal(golongkan(rs.baris[0], "seabank"), "bunga");
assert.equal(golongkan(rs.baris[2], "seabank"), "pajak");
assert.equal(golongkan(rs.baris[6], "seabank"), "biaya", "Fee di bawah top up");
assert.equal(golongkan(rs.baris[8], "seabank"), "refund");
assert.equal(golongkan(rs.baris[9], "seabank"), "deposito");
assert.equal(golongkan(ju[1], "jago"), "antarJago");
assert.equal(golongkan(ju[3], "jago"), "bayar");
assert.equal(golongkan(rb.baris[3], "bri"), "biaya");
assert.equal(golongkan(rb.baris[4], "bri"), "bayar");
assert.equal(ringkasRupiah(2_000_000), "Rp 2 jt");
assert.equal(ringkasRupiah(1_500_000), "Rp 1,5 jt");

// ------------------------------------------------------------ rencana

const KANTONG: KantongRencana[] = [
  { id: "sea", name: "SeaBank", kind: "bank", nomor_akhir: "1234", saldo_awal: 3_000_000, saldo_per: "2026-09-01", saldo_sejak: "2026-09-01T00:00:00+07:00" },
  { id: "jago", name: "Jago", kind: "bank", nomor_akhir: "5678", saldo_awal: 1000, saldo_per: "2026-09-01", saldo_sejak: "2026-09-01T00:00:00+07:00" },
  { id: "bri", name: "BRI", kind: "bank", nomor_akhir: "4321", saldo_awal: 0, saldo_per: "2026-01-01", saldo_sejak: "2026-01-01T00:00:00+07:00" },
  { id: "spay", name: "ShopeePay", kind: "ewallet", saldo_awal: 0, saldo_per: "2026-01-01" },
  { id: "tunai", name: "Tunai", kind: "cash", saldo_awal: 0, saldo_per: "2026-01-01" },
  { id: "bca", name: "BCA", kind: "bank", nomor_akhir: "9876", saldo_awal: 0, saldo_per: "2026-10-01" },
];
const dasar = (m: Partial<MasukanRencana> = {}): MasukanRencana => ({ bacaan: [sea, jb, br], kantong: KANTONG, transaksi: [], kategori: null, sudahAda: new Set(), ...m });

{
  const r = rencanakan(dasar());
  assert.deepEqual(r.belumDipetakan, []);
  const cari = (ref: string) => r.sisip.find((t) => t.ref_bank === ref || t.ref_bank_tujuan === ref)!;

  // Pindah kantong dua sisi: SeaBank → Jago (4 digit akhir lawan = nomor kantong).
  const ke = cari(rs.baris[3].ref);
  assert.deepEqual([ke.type, ke.kantong_id, ke.kantong_tujuan_id, ke.amount, ke.ref_bank, ke.ref_bank_tujuan], ["transfer", "sea", "jago", 100_000, rs.baris[3].ref, ju[2].ref]);
  assert.equal(ke.waktu, "09:30", "jam dari sisi yang punya jam");
  // Dari e-wallet sendiri (nama pihak = pemilik, bank ShopeePay): satu sisi.
  const dariSpay = cari(ju[0].ref);
  assert.deepEqual([dariSpay.type, dariSpay.kantong_id, dariSpay.kantong_tujuan_id, dariSpay.ref_bank, dariSpay.ref_bank_tujuan], ["transfer", "spay", "jago", null, ju[0].ref]);
  // Antar kantong Jago (K1): simpanan di dalam Jago, dibuat; kantong kosong tidak.
  assert.deepEqual(
    r.kantongBaru.map((k) => [k.name, k.kind, k.induk_id, k.macam_simpanan, k.saldo_awal, k.saldo_sejak, k.nomor_akhir]),
    [["Dana Darurat", "simpanan", "jago", "tabungan", 0, "2026-09-01T00:00:00+07:00", "3928"]],
  );
  const pocket = cari(ju[1].ref);
  assert.deepEqual([pocket.kantong_id, pocket.kantong_tujuan_id, pocket.ref_bank_tujuan], ["jago", "baru:jago:3928", jb.rekening[1].baris[0].ref]);
  // BRI → BCA (rekening koran BCA tidak diunggah) satu sisi, biaya BI-Fast menempel sebagai ikutan.
  const bifast = cari(rb.baris[0].ref);
  assert.deepEqual([bifast.type, bifast.kantong_id, bifast.kantong_tujuan_id, bifast.ref_bank_tujuan], ["transfer", "bri", "bca", null]);
  const biaya = cari(rb.baris[1].ref);
  assert.deepEqual([biaya.type, biaya.category, biaya.induk, biaya.amount], ["expense", "fees", bifast.kunci, 2500]);
  // Top up ShopeePay dari BRI (nama tersamar = pemilik).
  assert.deepEqual([cari(rb.baris[2].ref).type, cari(rb.baris[2].ref).kantong_tujuan_id], ["transfer", "spay"]);
  // Aturan kategori.
  const t = (ref: string) => {
    const x = cari(ref);
    return [x.type, x.category, x.merchant, x.perlu_dilengkapi];
  };
  assert.deepEqual(t(rs.baris[1].ref), ["expense", "other", "ShopeePay", true], "pembayaran e-wallet: Lainnya, perlu dilengkapi (K3)");
  assert.deepEqual(t(rs.baris[4].ref), ["income", "other", "ANI WIJAYA", true], "transfer dari orang");
  assert.deepEqual(t(rs.baris[5].ref), ["expense", "other", "DNID SXXX WXXX", true], "top up e-wallet orang lain");
  assert.deepEqual(t(rs.baris[6].ref), ["expense", "fees", "SeaBank", false], "fee tanpa transfer induk: berdiri sendiri");
  assert.deepEqual(t(rs.baris[8].ref), ["income", "refund", "Shopee", false]);
  assert.deepEqual(t(rs.baris[9].ref), ["expense", "other", "Fund Placement", true], "deposito tanpa simpanan");
  assert.deepEqual(t(rb.baris[3].ref), ["expense", "fees", "BRI", false]);
  assert.deepEqual(t(rb.baris[4].ref), ["expense", "other", "QRIS", true]);
  assert.deepEqual(t(ju[3].ref), ["expense", "other", "Toko Kopi Contoh", true]);
  // Bunga: satu pemasukan bersih per bulan per rekening (K2), pajak di keterangan.
  const bunga = r.sisip.filter((x) => x.category === "investment");
  assert.deepEqual(
    bunga.map((x) => [x.kantong_id, x.amount, sp(x.description), x.ref_bank, x.transaction_date, x.waktu]),
    [
      ["sea", 440, "Bunga Sep 2026 (3 hari) · kotor Rp 480, pajak Rp 40", "seabank:1234:bunga:2026-09", "2026-09-30", null],
      ["jago", 8, "Bunga Sep 2026 · kotor Rp 10, pajak Rp 2", "jago:5678:bunga:2026-09", "2026-09-28", "04:59"],
      ["baru:jago:3928", 800, "Bunga Sep 2026 · kotor Rp 1.000, pajak Rp 200", "jago:3928:bunga:2026-09", "2026-09-28", "06:24"],
    ],
  );
  const rsea = r.rekening.find((x) => x.kunci === "seabank:1234")!;
  assert.deepEqual([rsea.baris, rsea.barisBunga, rsea.bunga, rsea.pindah, rsea.baru, rsea.perluDilengkapi], [11, 4, 1, 1, 6, 4]);
  // Deposito SeaBank ditawarkan (§8).
  assert.equal(r.tawaranDeposito.length, 1);
  assert.equal(r.tawaranDeposito[0].teks, "Buat deposito Contoh 6 bulan, 6%, Rp 2 jt?");
  assert.deepEqual([r.tawaranDeposito[0].mulai, r.tawaranDeposito[0].pajak_persen], ["2026-07-06", 0]);
  // Saldo (§7): SeaBank & Jago cocok; BRI (saldo awal asal-asalan) ditawari disamakan (K4).
  assert.deepEqual(r.rekening.map((x) => [x.kunci, x.saldoBank, x.saldoAplikasi, Boolean(x.samakan)]), [
    ["seabank:1234", 911_040, 911_040, false],
    ["jago:5678", 176_008, 176_008, false],
    ["jago:3928", 400_800, 400_800, false],
    ["jago:8177", 0, null, false],
    ["bri:4321", 730_500, -269_500, true],
  ]);
  const samakan = r.rekening.find((x) => x.kunci === "bri:4321")!.samakan!;
  assert.deepEqual([samakan.saldo_awal, samakan.saldo_sejak], [1_000_000, "2026-09-01T00:00:00+07:00"]);
  assert.match(sp(samakan.teks)!, /^Samakan saldo awal BRI supaya akhir September( 2026)? = Rp 730\.500$/);
  assert.deepEqual(r.saldo, [], "belum diterima");
  assert.deepEqual(r.nomorAkhir, []);

  // Diterima: deposito dibuat & penempatan jadi pindah kantong; saldo BRI disamakan.
  const r2 = rencanakan(dasar({ pilihan: { deposito: [r.tawaranDeposito[0].kunci], samakan: ["bri:4321"] } }));
  const fp = r2.sisip.find((x) => x.ref_bank === rs.baris[9].ref)!;
  assert.deepEqual([fp.type, fp.kantong_id, fp.kantong_tujuan_id], ["transfer", "sea", r.tawaranDeposito[0].kunci]);
  assert.equal(r2.depositoBaru.length, 1);
  assert.deepEqual(r2.saldo, [{ kantong_id: "bri", saldo_awal: 1_000_000, saldo_sejak: "2026-09-01T00:00:00+07:00" }]);
  assert.equal(r2.rekening.find((x) => x.kunci === "bri:4321")!.saldoAplikasi, 730_500);

  // Impor ulang semua berkas: tidak ada yang baru (ref tersimpan), bunga tidak dobel.
  const sudahAda = new Set(r.sisip.flatMap((x) => [x.ref_bank, x.ref_bank_tujuan].filter((v): v is string => Boolean(v))));
  const lama: TransaksiLama[] = r.sisip.map((x, i) => ({ ...x, id: `x${i}` }));
  const ulang = rencanakan(dasar({ transaksi: lama, sudahAda }));
  assert.equal(ulang.sisip.length, 0);
  assert.equal(ulang.perbarui.length, 0);
  assert.equal(ulang.ringkas.tercatat, ulang.ringkas.baris);
}

// Riwayat & bulanan tumpang tindih di satu unggahan: baris yang sama hanya sekali.
{
  const r = rencanakan(dasar({ bacaan: [jr, jb] }));
  assert.equal(r.ringkas.dobel, 6);
  assert.equal(r.rekening.find((x) => x.kunci === "jago:5678")!.berkas, 2);
  assert.equal(r.sisip.filter((x) => x.ref_bank?.startsWith("jago:5678:2026-09-05")).length, 1);
}

// Sudah tercatat (§5): transaksi lama dipertahankan & ditautkan; yang ragu dipilih.
{
  const minimarket: TransaksiLama = { id: "a1", amount: 24_000, type: "expense", kantong_id: "sea", kantong_tujuan_id: null, transaction_date: "2026-09-01", waktu: "08:40", merchant: "Minimarket" };
  const r = rencanakan(dasar({ bacaan: [sea], transaksi: [minimarket] }));
  assert.deepEqual(r.tautkan, [{ id: "a1", ref_bank: rs.baris[1].ref }]);
  assert.equal(r.sisip.some((x) => x.ref_bank === rs.baris[1].ref), false);
  assert.equal(r.rekening[0].tercatat, 1);
  assert.equal(r.ragu.length, 0);
  // Tanggal +1 hari juga cocok; kantong lain tidak.
  assert.equal(rencanakan(dasar({ bacaan: [sea], transaksi: [{ ...minimarket, transaction_date: "2026-09-02" }] })).tautkan.length, 1);
  assert.equal(rencanakan(dasar({ bacaan: [sea], transaksi: [{ ...minimarket, kantong_id: "bri" }] })).tautkan.length, 0);
  // Dua kandidat di hari yang sama untuk satu baris tanpa jam: ragu, bawaan yang jamnya lebih awal.
  const dua = [minimarket, { ...minimarket, id: "a2", waktu: "07:00", merchant: "Warung" }];
  const rg = rencanakan(dasar({ bacaan: [sea], transaksi: dua }));
  assert.equal(rg.ragu.length, 1);
  assert.deepEqual(rg.ragu[0].kandidat.map((k) => k.id), ["a2", "a1"]);
  assert.deepEqual(rg.tautkan, [{ id: "a2", ref_bank: rs.baris[1].ref }]);
  const pilihA1 = rencanakan(dasar({ bacaan: [sea], transaksi: dua, pilihan: { ragu: { [rs.baris[1].ref]: "a1" } } }));
  assert.deepEqual(pilihA1.tautkan, [{ id: "a1", ref_bank: rs.baris[1].ref }]);
  const pilihBaru = rencanakan(dasar({ bacaan: [sea], transaksi: dua, pilihan: { ragu: { [rs.baris[1].ref]: "baru" } } }));
  assert.equal(pilihBaru.tautkan.length, 0);
  assert.equal(pilihBaru.sisip.filter((x) => x.ref_bank === rs.baris[1].ref).length, 1);
}

// Sisi kedua diimpor belakangan (§6): tertaut ke pindah kantong yang sama.
{
  const r1 = rencanakan(dasar({ bacaan: [sea] }));
  const t = r1.sisip.find((x) => x.ref_bank === rs.baris[3].ref)!;
  assert.deepEqual([t.kantong_tujuan_id, t.ref_bank_tujuan], ["jago", null]);
  const lama: TransaksiLama[] = r1.sisip.map((x, i) => ({ ...x, id: `s${i}` }));
  const sudah = new Set(r1.sisip.flatMap((x) => [x.ref_bank, x.ref_bank_tujuan].filter((v): v is string => Boolean(v))));
  const r2 = rencanakan(dasar({ bacaan: [jb], transaksi: lama, sudahAda: sudah }));
  assert.ok(r2.tautkan.some((x) => x.id === `s${r1.sisip.indexOf(t)}` && x.ref_bank_tujuan === ju[2].ref));
  assert.equal(r2.sisip.some((x) => x.ref_bank_tujuan === ju[2].ref || x.ref_bank === ju[2].ref), false);
}

// Bunga bulan yang sama dari rekening koran yang lebih lengkap: diperbarui, bukan dobel.
{
  const lama: TransaksiLama[] = [{ id: "b1", amount: 300, type: "income", kantong_id: "sea", kantong_tujuan_id: null, transaction_date: "2026-09-03", ref_bank: "seabank:1234:bunga:2026-09" }];
  const r = rencanakan(dasar({ bacaan: [sea], transaksi: lama }));
  assert.equal(r.sisip.filter((x) => x.category === "investment").length, 0);
  assert.deepEqual(r.perbarui.map((x) => [x.id, x.amount]), [["b1", 440]]);
}

// Rekening belum dipetakan: ditanya; "Buat kantong SeaBank" membuat kantong baru bernomor.
{
  const tanpa = KANTONG.filter((k) => k.id !== "sea");
  const r = rencanakan(dasar({ bacaan: [sea], kantong: tanpa }));
  assert.deepEqual(r.belumDipetakan, [{ kunci: "seabank:1234", nama: "SeaBank …1234", bank: "seabank", nomorAkhir: "1234", utama: true }]);
  assert.equal(r.sisip.length, 0);
  const baru = rencanakan(dasar({ bacaan: [sea], kantong: tanpa, pilihan: { peta: { "seabank:1234": "baru" } } }));
  assert.deepEqual(
    baru.kantongBaru.map((k) => [k.kunci, k.name, k.kind, k.saldo_awal, k.saldo_sejak, k.nomor_akhir]),
    [["baru:seabank:1234", "SeaBank", "bank", 3_000_000, "2026-09-01T00:00:00+07:00", "1234"]],
  );
  assert.equal(baru.rekening[0].saldoAplikasi, 911_040);
  // Dipetakan ke kantong yang ada → 4 digit akhirnya diingat.
  const lain = rencanakan(dasar({ bacaan: [sea], kantong: [...tanpa, { id: "x", name: "Rekening Harian", kind: "bank", saldo_awal: 0, saldo_per: "2026-09-01" }], pilihan: { peta: { "seabank:1234": "x" } } }));
  assert.deepEqual(lain.nomorAkhir, [{ id: "x", nomor_akhir: "1234" }]);
  // Nama "SeaBank" sudah dipakai kantong lain → nama dengan 4 digit akhir.
  const kembar = rencanakan(dasar({ bacaan: [sea], kantong: [...tanpa, { id: "y", name: "seabank", kind: "ewallet" }], pilihan: { peta: { "seabank:1234": "baru" } } }));
  assert.equal(kembar.kantongBaru[0].name, "SeaBank …1234");
}

// Kategori bawaan yang sudah dihapus user → Lainnya.
{
  const r = rencanakan(dasar({ bacaan: [br], kategori: [{ type: "expense", slug: "other" }, { type: "income", slug: "other" }] }));
  assert.equal(r.sisip.find((x) => x.ref_bank === rb.baris[3].ref)!.category, "other");
}


// ------------------------------------------------------------ deposito SeaBank tidak dobel

/**
 * Database tiruan: menerapkan rencana seperti RPC impor_rekening (kantong baru,
 * deposito via buat_simpanan, transaksi, tautan, ubah penempatan jadi pindah),
 * lalu saldo dihitung dengan aturan aplikasi (hitungSaldo, SPEC-saldo-waktu).
 */
interface Db {
  kantong: (Kantong & KantongRencana)[];
  tx: (TransaksiLama & { category?: string | null; perlu_dilengkapi?: boolean })[];
}
const tanggalWIB = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
function terapkan(db: Db, r: Rencana, sekarang: string) {
  const peta = new Map<string, string>();
  const id = (v: string | null) => (v ? (peta.get(v) ?? v) : null);
  const tambahKantong = (kunci: string, k: Omit<Kantong & KantongRencana, "id" | "saldo_per">) => {
    const baru = { ...k, id: `k${db.kantong.length}`, saldo_per: tanggalWIB(k.saldo_sejak!) } as Kantong & KantongRencana;
    db.kantong.push(baru);
    peta.set(kunci, baru.id);
  };
  for (const k of [...r.kantongBaru].sort((a, b) => Number(a.kind === "simpanan") - Number(b.kind === "simpanan")))
    tambahKantong(k.kunci, { name: k.name, kind: k.kind, aliases: null, induk_id: id(k.induk_id), macam_simpanan: k.macam_simpanan, saldo_awal: k.saldo_awal, saldo_sejak: k.saldo_sejak ?? sekarang, nomor_akhir: k.nomor_akhir || null, saldo_sementara: Boolean(k.tanyaSaldo) });
  for (const d of r.depositoBaru)
    tambahKantong(d.kunci, { name: d.name, kind: "simpanan", aliases: null, induk_id: id(d.induk_id), macam_simpanan: "deposito", saldo_awal: d.didanai ? 0 : d.pokok, saldo_sejak: d.didanai ? `${d.didanai}T00:00:00+07:00` : sekarang });
  for (const t of r.sisip) {
    const baru = { ...t, id: `t${db.tx.length}`, kantong_id: id(t.kantong_id), kantong_tujuan_id: id(t.kantong_tujuan_id), induk_id: t.induk ? id(t.induk) : null };
    db.tx.push(baru);
    peta.set(t.kunci, baru.id);
  }
  for (const x of r.tautkan) Object.assign(db.tx.find((t) => t.id === x.id)!, x.ref_bank ? { ref_bank: x.ref_bank } : {}, x.ref_bank_tujuan ? { ref_bank_tujuan: x.ref_bank_tujuan } : {});
  for (const x of r.jadiPindah) Object.assign(db.tx.find((t) => t.id === x.id)!, { type: "transfer", category: null, kantong_tujuan_id: id(x.kantong_tujuan_id), perlu_dilengkapi: false });
  for (const x of r.ubahPindah ?? [])
    Object.assign(db.tx.find((t) => t.id === x.id)!, { type: "transfer", category: null, merchant: x.merchant, kantong_id: id(x.kantong_id), kantong_tujuan_id: id(x.kantong_tujuan_id), ref_bank: x.ref_bank, ref_bank_tujuan: x.ref_bank_tujuan, perlu_dilengkapi: false });
  db.tx = db.tx.filter((t) => !r.hapus.includes(t.id));
  // Samakan saldo awal / saldo dari rekening koran (U1): seperti RPC, penanda saldo sementara mati.
  for (const x of r.saldo) Object.assign(db.kantong.find((k) => k.id === id(x.kantong_id))!, { saldo_awal: x.saldo_awal, saldo_sejak: x.saldo_sejak, saldo_per: tanggalWIB(x.saldo_sejak), saldo_sementara: false });
}
/** Impor dengan semua tawaran deposito diterima dan rekening baru → "Buat kantong". */
function impor(db: Db, bacaan: ReturnType<typeof bacaRekening>[], sekarang: string) {
  const sudahAda = new Set(db.tx.flatMap((t) => [t.ref_bank, t.ref_bank_tujuan].filter((v): v is string => Boolean(v))));
  const masukan = { bacaan, kantong: db.kantong, transaksi: db.tx, kategori: null, sudahAda };
  const peta = Object.fromEntries(rencanakan(masukan).belumDipetakan.map((b) => [b.kunci, "baru"]));
  const tawaran = rencanakan({ ...masukan, pilihan: { peta } }).tawaranDeposito.map((t) => t.kunci);
  const r = rencanakan({ ...masukan, pilihan: { peta, deposito: tawaran } });
  terapkan(db, r, sekarang);
  return r;
}
const saldoDb = (db: Db) => Object.fromEntries(hitungSaldo(db.kantong, db.tx).map((x) => [db.kantong.find((k) => k.id === x.id)!.name, x.saldo]));

const PENEMPATAN = { tgl: "06 JUL", atas: ["Fund Placement"], n: -2_000_000, bawah: ["Time Deposit"] };
const bunga = (tgl: string, n: number) => ({ tgl, atas: ["Savings Interest"], n, bawah: ["Interest"] });
// Juli: bulan penempatan, tanpa tabel deposito. Agustus: tabel deposito.
const juli = bacaRekening(pdf(...seabankBulan({ dari: "01 JUL 2026", sampai: "31 JUL 2026", awal: 2_500_000, baris: [PENEMPATAN, bunga("31 JUL", 50)] })));
const agustus = bacaRekening(pdf(...seabankBulan({ dari: "01 AUG 2026", sampai: "31 AUG 2026", awal: 2_500_050 - 2_000_000, baris: [bunga("31 AUG", 40)], deposito: { nama: "Deposito Uji", pokok: 2_000_000 } })));
const SEKARANG = "2026-11-07T10:00:00+07:00";
for (const [nama, urutan] of [
  ["sekaligus", [[juli, agustus]]],
  ["Juli lalu Agustus", [[juli], [agustus]]],
  ["Agustus lalu Juli", [[agustus], [juli]]],
] as const) {
  const db: Db = { kantong: [], tx: [] };
  for (const b of urutan) impor(db, [...b], SEKARANG);
  const saldo = saldoDb(db);
  assert.equal(saldo["Deposito Uji"], 2_000_000, `${nama}: deposito = pokok`);
  assert.equal(saldo.SeaBank, 500_090, `${nama}: SeaBank = saldo akhir rekening koran`);
  assert.equal(Object.values(saldo).reduce((a, b) => a + b, 0), 2_500_090, `${nama}: total aset`);
  assert.equal(db.tx.filter((t) => t.type === "expense" && Number(t.amount) === 2_000_000).length, 0, `${nama}: penempatan bukan pengeluaran`);
  const pindah = db.tx.filter((t) => t.type === "transfer");
  assert.equal(pindah.length, 1, `${nama}: satu pindah kantong SeaBank → deposito`);
  assert.equal(db.kantong.find((k) => k.id === pindah[0].kantong_tujuan_id)?.name, "Deposito Uji", nama);
}
// Penempatan di hari impor (tanpa jam = dianggap sesudah saldo): deposito tetap = pokok,
// karena didanai pindah kantongnya, bukan uang baru + pindah kantong.
{
  const db: Db = { kantong: [], tx: [] };
  const hariIni = bacaRekening(pdf(...seabankBulan({ dari: "01 JUL 2026", sampai: "31 JUL 2026", awal: 2_500_000, baris: [PENEMPATAN], deposito: { nama: "Deposito Uji", pokok: 2_000_000 } })));
  const r = impor(db, [hariIni], "2026-07-06T15:00:00+07:00");
  assert.equal(r.depositoBaru[0].didanai, "2026-07-06");
  const saldo = saldoDb(db);
  assert.deepEqual([saldo["Deposito Uji"], saldo.SeaBank], [2_000_000, 500_000]);
}
// Tanpa baris penempatan (deposito lama): uang baru sejak saat impor.
{
  const db: Db = { kantong: [], tx: [] };
  const r = impor(db, [agustus], SEKARANG);
  assert.equal(r.depositoBaru[0].didanai ?? null, null);
  assert.equal(saldoDb(db)["Deposito Uji"], 2_000_000);
}

// ------------------------------------------------------------ deposito jatuh tempo (SPEC-deposito-jatuh-tempo)

{
  type Baris = HasilBaca["rekening"][number]["baris"][number];
  const bJ = (nomor: string, tanggal: string, jam: string, nominal: number, jenis: string, pihak: string, urut: number): Baris => ({
    tanggal, jam, nominal, saldo: null, uraian: jenis, jenis, pihak: { nama: pihak, bank: "Jago", nomor: null }, catatan: null, ref: `jago:${nomor}:${tanggal}T${jam}:${nominal}`, urut,
  });
  const rekJ = (nomor: string, saku: string, utama: boolean, dari: string, sampai: string, saldoAwal: number, baris: Baris[]) => ({
    bank: "jago" as const, nomorAkhir: nomor, saku, utama, dari, sampai, saldoAwal, saldoAkhir: saldoAwal + baris.reduce((n, b) => n + b.nominal, 0), baris,
  });
  const jago = (...rekening: ReturnType<typeof rekJ>[]): HasilBaca => ({ format: "jagoBulanan", bank: "jago", pemilik: "BUDI SANTOSO", rekening, deposito: [] });
  const bS = (tanggal: string, nominal: number, jenis: string, pihak: string, urut: number): Baris => ({
    tanggal, jam: null, nominal, saldo: null, uraian: pihak, jenis, pihak: { nama: pihak, bank: null, nomor: null }, catatan: null, ref: `sea:1234:${tanggal}:${nominal}:${urut}`, urut,
  });
  const seaOkt = (baris: Baris[]): HasilBaca => ({
    format: "seabank", bank: "seabank", pemilik: "BUDI SANTOSO", deposito: [],
    rekening: [{ bank: "seabank", nomorAkhir: "1234", saku: null, utama: true, dari: "2026-10-01", sampai: "2026-10-31", saldoAwal: 100_000, saldoAkhir: 100_000 + baris.reduce((n, b) => n + b.nominal, 0), baris }],
  });

  // Jago: kantong "Deposito" pokok Rp 10 jt, 5%, 30 hari, diperpanjang dengan bunga.
  const KJ: KantongRencana[] = [
    { id: "jago", name: "Jago", kind: "bank", nomor_akhir: "5678", saldo_awal: 500_000, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" },
    { id: "depo", name: "Deposito", kind: "simpanan", induk_id: "jago", macam_simpanan: "deposito", nomor_akhir: "7001", saldo_awal: 10_000_000, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" },
  ];
  const P1: PeriodeRencana = { id: "p1", ke: 1, mulai: "2026-09-10", jatuh_tempo: "2026-10-10", pokok: 10_000_000, bunga_kotor: 41_096, pajak: 8_219, bunga_bersih: 32_877, bunga_diterima: null, dicairkan_awal: false, transaksi_tutup: null };
  const DJ = (periode: PeriodeRencana[], ubah: Partial<DepositoRencana> = {}): DepositoRencana[] => [
    { kantong_id: "depo", name: "Deposito", induk_id: "jago", bunga_persen: 5, tenor: 1, satuan_tenor: "bulan", pajak_persen: 20, pajak_otomatis: true, perpanjangan: "pokok_bunga", selesai: false, periode, ...ubah },
  ];
  const utamaOkt = rekJ("5678", "Kantong Utama", true, "2026-10-01", "2026-10-31", 500_000, [bJ("5678", "2026-10-31", "04:59", 100, "Bunga", "Bunga", 0), bJ("5678", "2026-10-31", "04:59", -20, "Pajak Bunga", "Pajak Bunga", 1)]);
  const BUNGA = bJ("7001", "2026-10-11", "00:15", 41_096, "Bunga", "Bunga", 0); // sehari sesudah jatuh tempo: masih dalam ± 3 hari
  const PAJAK = bJ("7001", "2026-10-11", "00:15", -8_219, "Pajak Bunga", "Pajak Bunga", 1);
  const okt = jago(utamaOkt, rekJ("7001", "Deposito", false, "2026-10-01", "2026-10-31", 10_000_000, [BUNGA, PAJAK]));
  const masukJ = (m: Partial<MasukanRencana>): MasukanRencana => ({ bacaan: [okt], kantong: KJ, transaksi: [], kategori: null, sudahAda: new Set(), ...m });

  // Belum dievaluasi → ditutup dari rekening koran, periode baru pokok + bunga, tidak masuk "Bunga Okt".
  const r = rencanakan(masukJ({ deposito: DJ([P1]) }));
  assert.equal(r.tutup.length, 1);
  const t = r.tutup[0];
  const bunga = r.sisip.find((x) => x.ref_bank === BUNGA.ref)!;
  assert.deepEqual([bunga.type, bunga.amount, bunga.kantong_id, bunga.category, bunga.merchant, bunga.transaction_date], ["income", 32_877, "depo", "investment", "Deposito", "2026-10-11"]);
  assert.match(sp(bunga.description)!, /^Bunga deposito ke-1 · kotor Rp 41\.096, pajak Rp 8\.219 · dari rekening koran$/);
  assert.deepEqual([t.periode, t.deposito, t.bunga, t.cair, t.transaksi], ["p1", "depo", 32_877, false, [bunga.kunci]]);
  assert.deepEqual(t.baru, { kunci: "periode:depo:2", mulai: "2026-10-10", jatuh_tempo: "2026-11-10", pokok: 10_032_877, bunga_kotor: 42_605, pajak: 8_521, bunga_bersih: 34_084 });
  assert.deepEqual(r.sisip.filter((x) => x.category === "investment").map((x) => [x.kantong_id, x.ref_bank]), [["depo", BUNGA.ref], ["jago", "jago:5678:bunga:2026-10"]], "bunga deposito tidak ikut Bunga Okt");
  const kartu = r.rekening.find((x) => x.kunci === "jago:7001")!;
  assert.deepEqual(kartu.deposito.map((d) => [sp(d.teks), d.peringatan]), [["Deposito jatuh tempo 10 Okt 2026: bunga bersih Rp 32.877 (perkiraan Rp 32.877) · diperpanjang sampai 10 Nov 2026", false]]);
  assert.equal(kartu.saldoAplikasi, kartu.saldoBank);
  assert.deepEqual([r.sesuaikan, r.tawaranJadikan, r.jadikan], [[], [], []]);

  // Impor ulang sesudahnya: periodenya sudah ditutup dari rekening koran → 0 baru, tidak ditutup lagi.
  const lama: TransaksiLama[] = r.sisip.map((x, i) => ({ ...x, id: `u${i}` }));
  const idBunga = `u${r.sisip.indexOf(bunga)}`;
  const tertutup = [{ ...P1, bunga_diterima: 32_877, transaksi_tutup: [idBunga] }, { id: "p2", ke: 2, ...t.baru!, bunga_diterima: null, dicairkan_awal: false }];
  const sudahAda = new Set(r.sisip.flatMap((x) => [x.ref_bank, x.ref_bank_tujuan].filter((v): v is string => Boolean(v))));
  const ulang = rencanakan(masukJ({ deposito: DJ(tertutup), transaksi: lama, sudahAda }));
  assert.deepEqual([ulang.sisip.length, ulang.tutup.length, ulang.sesuaikan.length, ulang.tautkan.length, ulang.perbarui.length], [0, 0, 0, 0, 0]);
  assert.equal(ulang.ringkas.tercatat, ulang.ringkas.baris);

  // Sudah dievaluasi di aplikasi dengan angka yang sama → ditautkan, tanpa transaksi baru.
  const evaluasi: TransaksiLama = { id: "ev1", amount: 32_877, type: "income", kantong_id: "depo", kantong_tujuan_id: null, transaction_date: "2026-10-12", merchant: "Deposito", description: "Bunga deposito ke-1 · kotor Rp 41.096, pajak Rp 8.219" };
  const P2 = { id: "p2", ke: 2, mulai: "2026-10-10", jatuh_tempo: "2026-11-10", pokok: 10_032_877, bunga_kotor: 42_605, pajak: 8_521, bunga_bersih: 34_084, bunga_diterima: null, dicairkan_awal: false };
  const dicek = rencanakan(masukJ({ deposito: DJ([{ ...P1, bunga_diterima: 32_877, transaksi_tutup: ["ev1"] }, P2]), transaksi: [evaluasi] }));
  assert.deepEqual(dicek.tautkan, [{ id: "ev1", ref_bank: BUNGA.ref }]);
  assert.equal(dicek.sisip.some((x) => x.kantong_id === "depo"), false, "tidak ada transaksi baru untuk deposito");
  assert.equal(dicek.tutup.length, 0);
  // Dievaluasi sehari sesudahnya: tanggal & jam bunganya ikut baris bank (saldo akhir periode sama dengan bank).
  assert.deepEqual(dicek.sesuaikan, [{ periode: "p1", bunga: 32_877, transaksi: null, tambah: null, berikut: null, tanggal: [{ id: "ev1", transaction_date: "2026-10-11", waktu: "00:15" }] }]);
  assert.match(sp(dicek.rekening.find((x) => x.kunci === "jago:7001")!.deposito[0].teks)!, /ditautkan ke rekening koran; tanggalnya ikut bank \(11 Okt 2026\)$/);
  // Tanggal & jam sudah sama: cukup ditautkan.
  assert.deepEqual(rencanakan(masukJ({ deposito: DJ([{ ...P1, bunga_diterima: 32_877, transaksi_tutup: ["ev1"] }, P2]), transaksi: [{ ...evaluasi, transaction_date: "2026-10-11", waktu: "00:15" }] })).sesuaikan, []);
  assert.deepEqual(dicek.rekening.find((x) => x.kunci === "jago:7001")!.deposito.map((d) => d.peringatan), [false]);
  assert.equal(dicek.rekening.find((x) => x.kunci === "jago:7001")!.tercatat, 2);

  // K1: isian user beda dengan bank → transaksi bunga ikut bank, perpanjangan dihitung ulang.
  const k1 = rencanakan(masukJ({ deposito: DJ([{ ...P1, bunga_diterima: 30_000, transaksi_tutup: ["ev1"] }, { ...P2, pokok: 10_030_000 }]), transaksi: [{ ...evaluasi, amount: 30_000 }] }));
  assert.deepEqual(k1.tautkan, [{ id: "ev1", ref_bank: BUNGA.ref }]);
  assert.equal(k1.sesuaikan.length, 1);
  const s1 = k1.sesuaikan[0];
  assert.deepEqual([s1.periode, s1.bunga, s1.transaksi?.id, s1.transaksi?.amount, s1.tambah, s1.tanggal?.map((x) => x.id)], ["p1", 32_877, "ev1", 32_877, null, ["ev1"]]);
  assert.equal(sp(s1.transaksi?.description), "Bunga deposito ke-1 · kotor Rp 41.096, pajak Rp 8.219 · disesuaikan dengan rekening koran");
  assert.deepEqual(s1.berikut, { id: "p2", pokok: 10_032_877, bunga_kotor: 42_605, pajak: 8_521, bunga_bersih: 34_084 });
  assert.equal(k1.rekening.find((x) => x.kunci === "jago:7001")!.deposito[0].peringatan, true);

  // Tidak ada baris yang dikenali (jatuh tempo di luar ± 3 hari) → periode tetap terbuka, bunga ikut bulanan.
  const jauh = rencanakan(masukJ({ deposito: DJ([{ ...P1, jatuh_tempo: "2026-10-20" }]) }));
  assert.deepEqual([jauh.tutup.length, jauh.sisip.some((x) => x.ref_bank === "jago:7001:bunga:2026-10")], [0, true]);
  // Sekali saja tanpa baris pencairan: tidak ditutup otomatis.
  assert.equal(rencanakan(masukJ({ deposito: DJ([P1], { perpanjangan: "sekali" }) })).tutup.length, 0);
  // Tanpa data deposito: seperti sebelumnya.
  const tanpa = rencanakan(masukJ({}));
  assert.deepEqual([tanpa.tutup.length, tanpa.sisip.some((x) => x.ref_bank === "jago:7001:bunga:2026-10")], [0, true]);
  // "Bunga Okt" kantong itu sudah terimpor sebelumnya (isinya hanya baris deposito): dipakai jadi bunga deposito.
  const bulanan: TransaksiLama = { id: "bln", amount: 32_877, type: "income", kantong_id: "depo", kantong_tujuan_id: null, transaction_date: "2026-10-11", ref_bank: "jago:7001:bunga:2026-10" };
  const pakai = rencanakan(masukJ({ deposito: DJ([P1]), transaksi: [bulanan] }));
  assert.deepEqual([pakai.tutup[0].transaksi, pakai.sisip.some((x) => x.kantong_id === "depo"), pakai.tautkan], [["bln"], false, [{ id: "bln", ref_bank: BUNGA.ref }]]);

  // K2: kantong Jago "Deposito" yang masih tabungan → "Jadikan deposito?" (mulai dari baris Penempatan Dana).
  const KT: KantongRencana[] = [KJ[0], { ...KJ[1], macam_simpanan: "tabungan" }];
  const tempat = bJ("7001", "2026-09-10", "09:00", 10_000_000, "Penempatan Dana Pokok", "Kantong Utama", 0);
  const keluar = bJ("5678", "2026-09-10", "09:00", -10_000_000, "Penempatan Dana Pokok", "Deposito", 0);
  const sep = jago(rekJ("5678", "Kantong Utama", true, "2026-09-01", "2026-09-30", 10_500_000, [keluar]), rekJ("7001", "Deposito", false, "2026-09-01", "2026-09-30", 0, [tempat]));
  const tawar = rencanakan({ bacaan: [sep, okt], kantong: KT, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(tawar.tawaranJadikan.map((x) => [x.kunci, x.kantong, x.mulai, x.pokok, x.teks, x.isian, x.galat]), [["jago:7001", "depo", "2026-09-10", 10_000_000, "Jadikan deposito?", null, null]]);
  assert.equal(tawar.tutup.length, 0, "ditolak: tetap tabungan");
  assert.ok(tawar.sisip.some((x) => x.ref_bank === "jago:7001:bunga:2026-10"), "ditolak: bunganya ikut bulanan");
  const isian = { tenor: 1, satuan_tenor: "bulan" as const, bunga_persen: 5, perpanjangan: "pokok_bunga" as const };
  const jadi = rencanakan({ bacaan: [sep, okt], kantong: KT, transaksi: [], kategori: null, sudahAda: new Set(), pilihan: { jadikan: { "jago:7001": isian } } });
  assert.deepEqual(jadi.jadikan, [{ kantong_id: "depo", bunga_persen: 5, tenor: 1, satuan_tenor: "bulan", pajak_persen: 20, pajak_otomatis: true, perpanjangan: "pokok_bunga", periode: { kunci: "periode:jago:7001:1", mulai: "2026-09-10", jatuh_tempo: "2026-10-10", pokok: 10_000_000, bunga_kotor: 41_096, pajak: 8_219, bunga_bersih: 32_877 } }]);
  assert.deepEqual(jadi.tutup.map((x) => [x.periode, x.bunga, x.baru?.pokok]), [["periode:jago:7001:1", 32_877, 10_032_877]], "periode ke-1 langsung ditutup dari rekening koran");
  assert.equal(jadi.sisip.some((x) => x.ref_bank === "jago:7001:bunga:2026-10"), false);
  // Isian tidak lengkap → galat, tidak diterapkan.
  const salah = rencanakan({ bacaan: [sep, okt], kantong: KT, transaksi: [], kategori: null, sudahAda: new Set(), pilihan: { jadikan: { "jago:7001": { ...isian, bunga_persen: 0 } } } });
  assert.deepEqual([salah.tawaranJadikan[0].galat, salah.jadikan.length], ["Bunganya diisi dulu, mis. 4,5.", 0]);

  // SeaBank cair (sintetis, perlu dicek ulang dengan rekening koran asli).
  const KS: KantongRencana[] = [
    { id: "sea", name: "SeaBank", kind: "bank", nomor_akhir: "1234", saldo_awal: 100_000, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" },
    { id: "tds", name: "Deposito Uji", kind: "simpanan", induk_id: "sea", macam_simpanan: "deposito", saldo_awal: 2_000_000, saldo_per: "2026-07-06", saldo_sejak: "2026-07-06T00:00:00+07:00" },
  ];
  const PS: PeriodeRencana = { id: "ps1", ke: 1, mulai: "2026-07-06", jatuh_tempo: "2026-10-06", pokok: 2_000_000, bunga_kotor: 30_247, pajak: 0, bunga_bersih: 30_247, bunga_diterima: null, dicairkan_awal: false, transaksi_tutup: null };
  const DS = (periode: PeriodeRencana[], selesai = false): DepositoRencana[] => [{ kantong_id: "tds", name: "Deposito Uji", induk_id: "sea", bunga_persen: 6, tenor: 3, satuan_tenor: "bulan", pajak_persen: 0, pajak_otomatis: true, perpanjangan: "sekali", selesai, periode }];
  const tabungan = bS("2026-10-06", 15, "Interest", "Savings Interest", 1);
  // Pokok + bunga digabung dalam satu baris pencairan.
  const CAIR = bS("2026-10-07", 2_030_247, "Time Deposit", "Fund Withdrawal", 0);
  const gabung = rencanakan({ bacaan: [seaOkt([CAIR, tabungan])], kantong: KS, transaksi: [], kategori: null, sudahAda: new Set(), deposito: DS([PS]) });
  const bg = gabung.sisip.find((x) => x.ref_bank === `${CAIR.ref}:bunga`)!;
  const pg = gabung.sisip.find((x) => x.ref_bank_tujuan === CAIR.ref)!;
  assert.deepEqual([bg.type, bg.amount, bg.kantong_id], ["income", 30_247, "tds"]);
  assert.deepEqual([pg.type, pg.amount, pg.kantong_id, pg.kantong_tujuan_id], ["transfer", 2_030_247, "tds", "sea"]);
  assert.deepEqual(gabung.tutup.map((x) => [x.periode, x.bunga, x.cair, x.baru, x.transaksi]), [["ps1", 30_247, true, null, [bg.kunci, pg.kunci]]]);
  assert.ok(gabung.sisip.some((x) => x.ref_bank === "seabank:1234:bunga:2026-10" && x.amount === 15), "bunga tabungan tetap bulanan");
  assert.match(sp(gabung.rekening[0].deposito[0].teks)!, /: bunga bersih Rp 30\.247 \(perkiraan Rp 30\.247\) · Rp 2\.030\.247 kembali ke SeaBank$/);
  // Impor ulang sesudahnya (deposito selesai, periode tertutup dari rekening koran): 0 baru.
  {
    const lama: TransaksiLama[] = gabung.sisip.map((x, i) => ({ ...x, id: `g${i}` }));
    const ids = gabung.tutup[0].transaksi.map((k) => `g${gabung.sisip.findIndex((x) => x.kunci === k)}`);
    const sudahAda = new Set(gabung.sisip.flatMap((x) => [x.ref_bank, x.ref_bank_tujuan].filter((v): v is string => Boolean(v))));
    const ulang = rencanakan({ bacaan: [seaOkt([CAIR, tabungan])], kantong: KS, transaksi: lama, kategori: null, sudahAda, deposito: DS([{ ...PS, bunga_diterima: 30_247, transaksi_tutup: ids }], true) });
    assert.deepEqual([ulang.sisip.length, ulang.tutup.length, ulang.sesuaikan.length, ulang.tautkan.length], [0, 0, 0, 0]);
  }
  // Pencairan pokok dengan bunga & pajak terpisah: bunga bersih ke SeaBank.
  const pisah = rencanakan({
    bacaan: [seaOkt([bS("2026-10-06", 2_000_000, "Time Deposit", "Fund Withdrawal", 0), bS("2026-10-06", 30_250, "Interest", "Time Deposit Interest", 1), bS("2026-10-06", -3, "Tax", "Time Deposit Tax", 2)])],
    kantong: KS, transaksi: [], kategori: null, sudahAda: new Set(), deposito: DS([PS]),
  });
  const bp = pisah.sisip.find((x) => x.type === "income")!;
  assert.deepEqual([bp.amount, bp.kantong_id, pisah.sisip.find((x) => x.type === "transfer")?.amount], [30_247, "sea", 2_000_000]);
  assert.deepEqual([pisah.tutup[0].bunga, pisah.tutup[0].cair, pisah.tutup[0].transaksi.length], [30_247, true, 2]);
  assert.equal(pisah.sisip.some((x) => x.ref_bank === "seabank:1234:bunga:2026-10"), false, "bunga deposito bukan bunga bulanan");
  // Sudah dicairkan di aplikasi (deposito selesai): pencairan & bunga ditautkan, bukan pindah kantong kedua.
  const hasilCair: TransaksiLama[] = [
    { id: "eb", amount: 30_000, type: "income", kantong_id: "sea", kantong_tujuan_id: null, transaction_date: "2026-10-06", description: "Bunga deposito ke-1" },
    { id: "ep", amount: 2_000_000, type: "transfer", kantong_id: "tds", kantong_tujuan_id: "sea", transaction_date: "2026-10-06" },
  ];
  const cairDulu = rencanakan({ bacaan: [seaOkt([CAIR])], kantong: KS, transaksi: hasilCair, kategori: null, sudahAda: new Set(), deposito: DS([{ ...PS, bunga_diterima: 30_000, transaksi_tutup: ["eb", "ep"] }], true) });
  assert.deepEqual(cairDulu.sisip, []);
  assert.deepEqual(cairDulu.tautkan, [{ id: "ep", ref_bank_tujuan: CAIR.ref }, { id: "eb", ref_bank: `${CAIR.ref}:bunga` }]);
  assert.deepEqual(cairDulu.sesuaikan.map((x) => [x.bunga, x.transaksi?.amount, x.berikut, x.tanggal]), [[30_247, 30_247, null, [{ id: "ep", transaction_date: "2026-10-07", waktu: null }, { id: "eb", transaction_date: "2026-10-07", waktu: null }]]], "K1, tanggal ikut pencairan");
  assert.equal(cairDulu.rekening[0].saldoAplikasi, cairDulu.rekening[0].saldoBank, "saldo akhir periode = bank");
  // Tanpa baris deposito di sekitar jatuh tempo → tetap terbuka.
  assert.equal(rencanakan({ bacaan: [seaOkt([tabungan])], kantong: KS, transaksi: [], kategori: null, sudahAda: new Set(), deposito: DS([PS]) }).tutup.length, 0);

  // K3 saat impor: deposito "Sudah termasuk" (pindah kantong pembuatan) + pengeluaran Fund Placement
  // tanggal & nominal sama → pengeluarannya dihapus, pengenal barisnya pindah ke pindah kantong itu.
  const fp: TransaksiLama = { id: "fp", amount: 2_000_000, type: "expense", merchant: "Fund Placement", kantong_id: "sea", kantong_tujuan_id: null, transaction_date: "2026-07-06", ref_bank: "sea:1234:2026-07-06:-2000000:500000" };
  const buatan: TransaksiLama = { id: "bt", amount: 2_000_000, type: "transfer", kantong_id: "sea", kantong_tujuan_id: "tds", transaction_date: "2026-10-20" };
  const k3 = rencanakan({ bacaan: [seaOkt([tabungan])], kantong: KS, transaksi: [fp, buatan], kategori: null, sudahAda: new Set([fp.ref_bank!]), deposito: DS([{ ...PS, jatuh_tempo: "2026-11-06" }]) });
  assert.deepEqual([k3.hapus, k3.jadiPindah, k3.tautkan], [["fp"], [], [{ id: "bt", ref_bank: fp.ref_bank }]]);
  // Tanggal beda dengan mulai deposito → seperti sebelumnya (jadi pindah kantong).
  const k3b = rencanakan({ bacaan: [seaOkt([tabungan])], kantong: KS, transaksi: [{ ...fp, transaction_date: "2026-07-07" }, buatan], kategori: null, sudahAda: new Set([fp.ref_bank!]), deposito: DS([{ ...PS, jatuh_tempo: "2026-11-06" }]) });
  assert.deepEqual([k3b.hapus, k3b.jadiPindah.map((x) => x.id)], [[], ["fp"]]);

  // Laporan Jago buatan untuk E2E (PDF yang sama): kantong "Deposito" baru → "Jadikan deposito?",
  // diterima → periode ke-1 ditutup dari Bunga & Pajak Bunga-nya.
  const okt2 = bacaRekening(pdf(...jagoDepositoOkt()));
  assert.deepEqual(okt2.rekening.map((x) => [x.saku, x.nomorAkhir, x.utama, x.saldoAwal, x.saldoAkhir, x.baris.length]), [["Kantong Utama", "5678", true, 176_008, 176_008, 2], ["Deposito", "7001", false, 0, 10_015_342, 3]]);
  const KE: KantongRencana[] = [{ id: "jago", name: "Jago", kind: "bank", nomor_akhir: "5678", saldo_awal: 176_008, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" }];
  const e1 = rencanakan({ bacaan: [okt2], kantong: KE, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(e1.tawaranJadikan.map((x) => [x.kantong, x.mulai, x.pokok]), [["baru:jago:7001", "2026-10-12", 10_000_000]]);
  const e2 = rencanakan({ bacaan: [okt2], kantong: KE, transaksi: [], kategori: null, sudahAda: new Set(), pilihan: { jadikan: { "jago:7001": { tenor: 14, satuan_tenor: "hari", bunga_persen: 5, perpanjangan: "pokok_bunga" } } } });
  assert.deepEqual(e2.tutup.map((x) => [x.periode, x.bunga, x.baru?.jatuh_tempo, x.baru?.pokok]), [["periode:jago:7001:1", 15_342, "2026-11-09", 10_015_342]]);
  assert.equal(e2.sisip.filter((x) => x.type === "transfer").length, 1, "penempatan: satu pindah kantong dua sisi");
  assert.deepEqual(e2.rekening.map((x) => x.saldoAplikasi === x.saldoBank), [true, true]);
}

// ------------------------------------------------------------ temuan UAT (SPEC-impor-rekening R1, R2)

/**
 * Impor seperti di server (src/lib/rekening/server.ts): transaksi lama hanya sejak
 * sehari sebelum periode paling awal, saldo kantong sekarang dari saldo_kantong.
 * Rekening baru → "Buat kantong". Mengembalikan rencana (= yang tampil di pratinjau).
 */
function imporServer(db: Db, bacaan: ReturnType<typeof bacaRekening>[], sekarang = SEKARANG, opsi: { tolakKantong?: boolean; tambah?: Partial<MasukanRencana> } = {}) {
  const dari = bacaan.flatMap((h) => h.rekening.map((x) => x.dari)).sort()[0];
  const kemarin = new Date(Date.parse(`${dari}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const masukan: MasukanRencana = {
    bacaan,
    kantong: db.kantong,
    transaksi: db.tx.filter((t) => t.transaction_date >= kemarin).map((t) => ({ ...t, source: "statement" })),
    kategori: null,
    sudahAda: new Set(db.tx.flatMap((t) => [t.ref_bank, t.ref_bank_tujuan].filter((v): v is string => Boolean(v)))),
    saldoSekarang: Object.fromEntries(hitungSaldo(db.kantong, db.tx).map((x) => [x.id, x.saldo])),
    ...opsi.tambah,
  };
  const awal = rencanakan(masukan);
  const peta = Object.fromEntries(awal.belumDipetakan.map((b) => [b.kunci, "baru"]));
  // Tawaran kantong baru (SPEC-kantong-sendiri A-2) bawaannya tercentang; tolakKantong = tidak dicentang.
  const tolakKantong = opsi.tolakKantong ? rencanakan({ ...masukan, pilihan: { peta } }).tawaranKantong.map((t) => t.kunci) : undefined;
  const r = rencanakan({ ...masukan, pilihan: { peta, tolakKantong } });
  terapkan(db, r, sekarang);
  return r;
}
const tanpaPeringatan = (r: Rencana) => r.rekening.filter((x) => x.saldoAplikasi !== null).every((x) => x.saldoAplikasi === x.saldoBank && !x.samakan);

// R1: beberapa bulan diimpor, lalu bulan berikutnya sendiri → pratinjau tidak boleh memperingatkan
// saldo bila sesudah impor saldonya sama dengan bank (dulu transaksi sebelum periode tidak ikut dihitung).
{
  const db: Db = { kantong: [], tx: [] };
  imporServer(db, [bacaRekening(pdf(...jagoUat(0))), bacaRekening(pdf(...jagoUat(1)))]);
  const okt = bacaRekening(pdf(...jagoUat(2)));
  const r = imporServer(db, [okt]);
  assert.deepEqual(r.rekening.map((x) => [x.nama, x.saldoBank, x.saldoAplikasi]), [["Jago …5678", 1_900_240, 1_900_240], ["Jago · Tabungan", 600_120, 600_120]], "R1: pratinjau = sesudah impor");
  assert.ok(tanpaPeringatan(r), "R1: tanpa peringatan & tawaran Samakan");
  assert.deepEqual([saldoDb(db).Jago, saldoDb(db).Tabungan], [1_900_240, 600_120], "sesudah impor = bank");
  // Pratinjau ulang berkas yang sama: 0 baru, tetap tanpa peringatan.
  const ulang = imporServer(db, [okt]);
  assert.deepEqual([ulang.sisip.length, tanpaPeringatan(ulang)], [0, true]);
}

// R2: rekening A (Jago) diimpor saat kantong B (SeaBank …5555) belum ada → transfer A↔B jadi
// pengeluaran/pemasukan biasa. Lalu B diimpor: transaksi A diubah jadi pindah kantong, tidak ada
// transaksi baru untuk pasangannya; transfer ke/dari orang lain tidak diubah.
{
  const db: Db = { kantong: [], tx: [] };
  // Tawaran "Kantong baru SeaBank" (A-2) tidak dicentang: transfernya tetap pengeluaran/pemasukan.
  const a = imporServer(db, [bacaRekening(pdf(...jagoKeSea()))], SEKARANG, { tolakKantong: true });
  assert.deepEqual(a.tawaranKantong.map((t) => [t.name, t.kind, t.dipilih, t.teks]), [["SeaBank", "bank", false, "Kantong baru SeaBank (1 transfer dari Jago, 1 uang masuk ke Jago)"]]);
  assert.deepEqual(a.sisip.map((x) => [x.type, x.amount]), [["income", 100_000], ["expense", 300_000], ["expense", 75_000]], "A: belum ada kantong B");
  const sea = bacaRekening(pdf(...seaDariJago()));
  const r = imporServer(db, [sea]);
  assert.equal(r.ubahPindah.length, 2, "dua transaksi Jago diubah jadi pindah kantong");
  assert.deepEqual(r.sisip.map((x) => [x.type, x.amount, x.merchant]), [["income", 75_000, "ANI WIJAYA"]], "B: hanya uang masuk dari orang lain yang baru");
  const kartu = r.rekening.find((x) => x.kunci === "seabank:5555")!;
  assert.deepEqual(kartu.diubahPindah, [{ nama: "Jago", n: 2 }]);
  assert.ok(tanpaPeringatan(r), "pratinjau B: saldo sama dengan bank");
  const nama = (id: string | null) => db.kantong.find((k) => k.id === id)?.name;
  const pindah = db.tx.filter((t) => t.type === "transfer").map((t) => [nama(t.kantong_id), nama(t.kantong_tujuan_id), Number(t.amount), Boolean(t.ref_bank), Boolean(t.ref_bank_tujuan)]);
  assert.deepEqual(pindah, [["SeaBank", "Jago", 100_000, true, true], ["Jago", "SeaBank", 300_000, true, true]]);
  assert.equal(db.tx.filter((t) => t.type === "expense" && Number(t.amount) === 75_000).length, 1, "transfer ke orang lain tetap pengeluaran");
  assert.deepEqual([saldoDb(db).Jago, saldoDb(db).SeaBank], [1_000, 425_000], "saldo A & B = bank");
  // Impor ulang keduanya: 0 baru, tidak ada yang diubah lagi.
  const ulang = imporServer(db, [bacaRekening(pdf(...jagoKeSea())), sea]);
  assert.deepEqual([ulang.sisip.length, ulang.ubahPindah.length, tanpaPeringatan(ulang)], [0, 0, true]);
}

// ------------------------------------------------------------ SPEC-kantong-sendiri

// C-2: kode referensi bukan judul; Jago Pay ke GoPay berjudul layanannya.
assert.deepEqual(bersihkanMerchant("GoPay 0220260527A1B2C3D4"), { nama: "GoPay", kode: ["0220260527A1B2C3D4"] });
assert.deepEqual(bersihkanMerchant("Toko Contoh #RB-778899"), { nama: "Toko Contoh", kode: ["#RB-778899"] });
assert.deepEqual(bersihkanMerchant("Warung Contoh ID-1"), { nama: "Warung Contoh", kode: ["ID-1"] });
assert.deepEqual(bersihkanMerchant("Kopi 7 Pagi"), { nama: "Kopi 7 Pagi", kode: [] }, "angka pendek tetap");
assert.equal(bersihkanMerchant("0220260527A1B2C3D4").nama, null);
assert.equal(layananGopay("GoPay … GO-RIDE"), "GO-RIDE");
assert.equal(layananGopay("pembayaran gofood"), "GO-FOOD");
assert.equal(layananGopay("GoPay"), null);
assert.deepEqual(["GoPay · GO-RIDE", "GoPay · GO-CAR", "GoPay · GO-FOOD", "GoPay · GO-MART", "GoPay · GO-SEND", "Toko"].map(kategoriLayanan), ["transport", "transport", "food", "shopping", "other", null]);
{
  const jg = bacaRekening(pdf(...jagoGopay()));
  const baris = jg.rekening[0].baris;
  assert.deepEqual(baris.map((b) => b.pihak?.nama), ["GoPay · GO-RIDE", "GoPay · GO-FOOD", "Toko Contoh"]);
  assert.match(baris[0].uraian, /0220260527A1B2C3D4/, "kodenya tetap di uraian (keterangan)");
  const kJago: KantongRencana[] = [{ id: "jago", name: "Jago", kind: "bank", nomor_akhir: "5678", saldo_awal: 176_008, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" }];
  const r = rencanakan({ bacaan: [jg], kantong: kJago, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(r.sisip.map((t) => [t.merchant, t.category, t.perlu_dilengkapi]), [["GoPay · GO-RIDE", "transport", false], ["GoPay · GO-FOOD", "food", false], ["Toko Contoh", "other", true]]);
  // Ingat kategori boleh menimpa aturan layanan (user pernah mengubah GO-FOOD jadi Hiburan).
  const ingat = rencanakan({ bacaan: [jg], kantong: kJago, transaksi: [], kategori: null, sudahAda: new Set(), ingatan: [{ merchant: "GoPay · GO-FOOD", category: "entertainment", kelompok: "keinginan", type: "expense" }] });
  assert.deepEqual(ingat.sisip[1].category, "entertainment");
}

// A-2: BRI top up DANA atas nama sendiri (tersamar), kantong DANA belum ada → tawaran kantong baru.
const okt = bacaRekening(pdf(...briOkt()));
const KANTONG_BRI: KantongRencana[] = [{ id: "bri", name: "BRI", kind: "bank", nomor_akhir: "4321", saldo_awal: 1_000_000, saldo_per: "2026-10-01", saldo_sejak: "2026-10-01T00:00:00+07:00" }];
{
  const r = rencanakan({ bacaan: [okt], kantong: KANTONG_BRI, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(r.tawaranKantong, [{ kunci: "baru:lawan:dana", name: "DANA", kind: "ewallet", n: 3, teks: "Kantong baru DANA (3 top up dari BRI)", dipilih: true }]);
  assert.deepEqual(r.kantongBaru.map((k) => [k.name, k.kind, k.emoji, k.saldo_awal, k.saldo_sejak, k.tanyaSaldo]), [["DANA", "ewallet", "📱", 0, "2026-10-05T00:00:00+07:00", true]], "K1: Rp 0 sejak transaksi pertamanya");
  assert.deepEqual(r.sisip.filter((t) => t.type === "transfer").map((t) => [t.kantong_id, t.kantong_tujuan_id, t.amount, t.merchant]), [
    ["bri", "baru:lawan:dana", 100_000, "Pindah ke DANA"],
    ["bri", "baru:lawan:dana", 50_000, "Pindah ke DANA"],
    ["bri", "baru:lawan:dana", 25_000, "Pindah ke DANA"],
  ]);
  assert.equal(r.sisip.filter((t) => t.type === "expense" && /DANA/.test(t.merchant ?? "")).length, 0, "bukan pengeluaran");
  // Tidak dicentang → pengeluaran seperti sebelumnya, tanpa kantong baru.
  const tolak = rencanakan({ bacaan: [okt], kantong: KANTONG_BRI, transaksi: [], kategori: null, sudahAda: new Set(), pilihan: { tolakKantong: ["baru:lawan:dana"] } });
  assert.deepEqual([tolak.kantongBaru.length, tolak.tawaranKantong[0].dipilih, tolak.sisip.filter((t) => t.type === "expense" && t.merchant === "DANA").length], [0, false, 3]);
  // Kantong DANA sudah ada → langsung pindah kantong, tanpa tawaran.
  const ada = rencanakan({ bacaan: [okt], kantong: [...KANTONG_BRI, { id: "dana", name: "DANA", kind: "ewallet" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual([ada.tawaranKantong.length, ada.sisip.filter((t) => t.kantong_tujuan_id === "dana").length], [0, 3]);
  // Tanpa tanda rekening sendiri (pemilik tidak terbaca, nama user belum dikenal) → tidak ditawarkan.
  const tanpa = rencanakan({ bacaan: [{ ...okt, pemilik: null }], kantong: KANTONG_BRI, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.equal(tanpa.tawaranKantong.length, 0);
  // B-1: nama_rekening user (dari impor sebelumnya) juga tanda rekening sendiri.
  const kenal = rencanakan({ bacaan: [{ ...okt, pemilik: null }], kantong: KANTONG_BRI, transaksi: [], kategori: null, sudahAda: new Set(), namaUser: ["Budi Santoso"] });
  assert.equal(kenal.tawaranKantong.length, 1);
  // Database tiruan: saldo DANA = jumlah top up, BRI = saldo akhir bank.
  const db: Db = { kantong: KANTONG_BRI.map((k) => ({ ...k, aliases: null }) as Kantong & KantongRencana), tx: [] };
  imporServer(db, [okt]);
  assert.deepEqual([saldoDb(db).BRI, saldoDb(db).DANA], [5_475_000, 175_000]);
}

// C-1: bulan kedua — gaji & tagihan wifi berkategori dari bulan pertama, tanpa Perlu dilengkapi (K2).
{
  const nov = bacaRekening(pdf(...briNov()));
  const ingatan = [
    { merchant: "PT Contoh Kerja", category: "salary", kelompok: null, type: "income" },
    { merchant: "PT Wifi Contoh", category: "bills", kelompok: "kebutuhan", type: "expense" },
    { merchant: "QRIS", category: "other", kelompok: null, type: "expense" },
  ];
  const r = rencanakan({ bacaan: [nov], kantong: KANTONG_BRI, transaksi: [], kategori: null, sudahAda: new Set(), ingatan });
  assert.deepEqual(r.sisip.map((t) => [t.merchant, t.type, t.category, t.kelompok ?? null, t.perlu_dilengkapi]), [
    ["PT Contoh Kerja", "income", "salary", null, false],
    ["PT Wifi Contoh", "expense", "bills", "kebutuhan", false],
    ["QRIS", "expense", "other", null, true],
  ], "Lainnya tidak diingat; QRIS tetap perlu dilengkapi");
  assert.deepEqual([r.rekening[0].dariIngatan, r.ringkas.dariIngatan, r.rekening[0].perluDilengkapi], [2, 2, 1]);
  // Kategori yang sudah dihapus user tidak dipakai.
  const tanpaKat = rencanakan({ bacaan: [nov], kantong: KANTONG_BRI, transaksi: [], kategori: [{ type: "expense", slug: "other" }, { type: "income", slug: "other" }, { type: "income", slug: "salary" }], sudahAda: new Set(), ingatan });
  assert.deepEqual(tanpaKat.sisip.map((t) => t.category), ["salary", "other", "other"]);
}

// D-3: bayar SPayLater di rekening koran → cicilan rencana yang jatuh tempo ±7 hari, nominal sama.
{
  const KANTONG_SEA: KantongRencana[] = [{ id: "sea", name: "SeaBank", kind: "bank", nomor_akhir: "1234", saldo_awal: 500_000, saldo_per: "2026-08-01", saldo_sejak: "2026-08-01T00:00:00+07:00" }];
  const sea = bacaRekening(pdf(...seabankBulan({
    dari: "01 AUG 2026", sampai: "31 AUG 2026", awal: 500_000,
    baris: [
      { tgl: "03 AUG", atas: ["Shopee - SPayLater"], n: -100_000, bawah: ["Payment"] },
      { tgl: "10 AUG", atas: ["Shopee - SPinjam"], n: -60_000, bawah: ["Payment"] },
      { tgl: "20 AUG", atas: ["Shopee - SPayLater"], n: -45_000, bawah: ["Payment"] },
    ],
  })));
  const cicilan = [{ id: "c1", nama: "Sepatu", penyedia: "Shopee PayLater", category: "shopping", tenor: 3, jatuh_tempo_awal: "2026-07-05", nominal: 100_000, dibayar: [1] }];
  const r = rencanakan({ bacaan: [sea], kantong: KANTONG_SEA, transaksi: [], kategori: null, sudahAda: new Set(), cicilan });
  const bayar = r.sisip.find((t) => t.cicilan_id);
  assert.deepEqual([bayar?.type, bayar?.amount, bayar?.cicilan_ke, bayar?.category, bayar?.merchant, bayar?.perlu_dilengkapi], ["expense", 100_000, 2, "shopping", "Sepatu", false], "cicilan ke-2 (jatuh tempo 5 Agu)");
  assert.match(bayar!.description!, /^Cicilan 2\/3 · Shopee PayLater/);
  assert.equal(r.rekening[0].cicilan, 1);
  // Sisanya: SPinjam & SPayLater tanpa cicilan cocok → kantong utang per penyedia (D-4), SPinjam tersendiri.
  assert.deepEqual(r.tawaranKantong.map((t) => [t.name, t.kind, t.teks]), [
    ["SPinjam", "kredit", "Kantong baru SPinjam (1 bayar tagihan dari SeaBank)"],
    ["Shopee PayLater", "kredit", "Kantong baru Shopee PayLater (1 bayar tagihan dari SeaBank)"],
  ]);
  assert.deepEqual(r.sisip.filter((t) => t.type === "transfer").map((t) => [t.amount, t.kantong_tujuan_id, t.merchant]), [
    [60_000, "baru:lawan:spinjam", "Bayar SPinjam"],
    [45_000, "baru:lawan:shopeepaylater", "Bayar Shopee PayLater"],
  ]);
  assert.ok(r.kantongBaru.every((k) => k.kind === "kredit" && k.emoji === "💳" && k.tanyaSaldo));
  // Kantong utang yang sudah ada bernama "SPayLater" → dibakukan, langsung pindah kantong.
  const ada = rencanakan({ bacaan: [sea], kantong: [...KANTONG_SEA, { id: "spl", name: "SPayLater", kind: "kredit" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(ada.sisip.filter((t) => t.kantong_tujuan_id === "spl").map((t) => t.amount), [100_000, 45_000]);
  assert.deepEqual(ada.tawaranKantong.map((t) => t.name), ["SPinjam"]);
}

// D-3b (SPEC-paylater-gabungan G4): satu baris bayar tagihan melunasi beberapa cicilan lintas rencana.
{
  const KANTONG_SEA: KantongRencana[] = [{ id: "sea", name: "SeaBank", kind: "bank", nomor_akhir: "1234", saldo_awal: 900_000, saldo_per: "2026-08-01", saldo_sejak: "2026-08-01T00:00:00+07:00" }];
  const bacaTagihan = (nominal: number) =>
    bacaRekening(pdf(...seabankBulan({ dari: "01 AUG 2026", sampai: "31 AUG 2026", awal: 900_000, baris: [{ tgl: "03 AUG", atas: ["Shopee - SPayLater"], n: -nominal, bawah: ["Payment"] }] })));
  const rencana = (id: string, nama: string, nominal: number, tenor: number, awal: string, dibayar: number[]) => ({ id, nama, penyedia: "Shopee PayLater", category: "shopping", tenor, jatuh_tempo_awal: awal, nominal, dibayar });
  const jalankan = (nominal: number, cicilan: ReturnType<typeof rencana>[], sudahAda = new Set<string>()) =>
    rencanakan({ bacaan: [bacaTagihan(nominal)], kantong: KANTONG_SEA, transaksi: [], kategori: null, sudahAda, cicilan });

  // Sepatu (100rb, ke-2 jatuh tempo 5 Agu) + HP (250rb, ke-1 jatuh tempo 3 Agu) = 350rb: kombinasi tunggal.
  const sepatu = rencana("c1", "Sepatu", 100_000, 3, "2026-07-05", [1]);
  const hp = rencana("c2", "HP", 250_000, 2, "2026-08-03", []);
  const r = jalankan(350_000, [sepatu, hp]);
  const bayar = r.sisip.filter((t) => t.cicilan_id);
  assert.deepEqual(bayar.map((t) => [t.merchant, t.amount, t.cicilan_ke, t.type]), [["HP", 250_000, 1, "expense"], ["Sepatu", 100_000, 2, "expense"]], "dua cicilan, urut jatuh tempo");
  assert.ok(bayar.every((t) => t.perlu_dilengkapi === false && /tagihan gabungan 2 cicilan/.test(t.description ?? "")));
  assert.ok(bayar[0].ref_bank && !bayar[0].ref_bank.includes("#"), "pengenal baris bank di cicilan pertama");
  assert.equal(bayar[1].ref_bank, `${bayar[0].ref_bank}#2`, "cicilan kedua: pengenal turunan (indeks unik)");
  assert.equal(r.rekening[0].cicilan, 2);
  assert.equal(r.sisip.filter((t) => t.type === "transfer").length, 0, "bukan pindah kantong ke kantong utang");
  assert.equal(r.tawaranKantong.length, 0, "tanpa tawaran kantong Shopee PayLater");
  assert.equal(new Set(bayar.map((t) => t.kunci)).size, 2, "kunci tiap transaksi berbeda");

  // Impor ulang: pengenal baris bank sudah ada → tidak menggandakan.
  const ulang = jalankan(350_000, [sepatu, hp], new Set([bayar[0].ref_bank!]));
  assert.equal(ulang.sisip.filter((t) => t.cicilan_id).length, 0, "impor ulang tidak menggandakan");

  // Ambigu: dua rencana bernominal sama dan jatuh tempo sama → beberapa kombinasi → tidak ditebak (pindah kantong biasa).
  const kopi = rencana("c3", "Kopi", 50_000, 2, "2026-08-03", []);
  const teh = rencana("c4", "Teh", 50_000, 2, "2026-08-03", []);
  const ambigu = jalankan(100_000, [kopi, teh]);
  assert.equal(ambigu.sisip.filter((t) => t.cicilan_id).length, 0, "ambigu: tidak ada cicilan yang ditautkan");
  assert.equal(ambigu.sisip.filter((t) => t.type === "transfer").length, 1, "jatuh ke pindah kantong ke kantong utang (D-4)");

  // Bentrok dengan satu cicilan tunggal bernominal sama (di luar ±7 hari): tidak ditebak sebagai kombinasi.
  const jauh = rencana("c5", "Tas", 100_000, 2, "2026-08-25", []);
  const lain = rencana("c6", "Kaos", 60_000, 2, "2026-08-03", []);
  const bentrok = jalankan(100_000, [jauh, lain]);
  assert.equal(bentrok.sisip.filter((t) => t.cicilan_id).length, 0, "ada cicilan tunggal sama nominal: tidak dipaksa jadi kombinasi");

  // Kombinasi yang melompati cicilan (ke-1 tanpa ke-2) tidak sah: 100rb + 100rb dari rencana yang sama = ke-2 + ke-3 bila ke-1 sudah dibayar.
  const dua = jalankan(200_000, [rencana("c7", "Jaket", 100_000, 3, "2026-07-05", [1])]);
  assert.deepEqual(dua.sisip.filter((t) => t.cicilan_id).map((t) => t.cicilan_ke), [2, 3], "satu rencana, dua cicilan berurutan");
  // Bank lain dan jumlah yang tidak cocok: perilaku lama.
  assert.equal(jalankan(123_456, [sepatu, hp]).sisip.filter((t) => t.cicilan_id).length, 0, "jumlah tidak cocok kombinasi mana pun");
}

// E-3: rekening yang belum dikenal → satu-satunya kantong bank bernama sama tanpa nomor_akhir.
{
  const tanpaNomor: KantongRencana[] = [{ id: "b0", name: "BRI", kind: "bank", nomor_akhir: null, saldo_awal: 0, saldo_per: "2026-10-01" }];
  const r = rencanakan({ bacaan: [okt], kantong: tanpaNomor, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual([r.belumDipetakan.length, r.nomorAkhir, r.rekening[0].kantong], [0, [{ id: "b0", nomor_akhir: "4321" }], "b0"]);
  // Dua kantong BRI tanpa nomor, atau kantongnya e-wallet → tetap ditanya.
  const dua = rencanakan({ bacaan: [okt], kantong: [...tanpaNomor, { id: "b1", name: "bri", kind: "bank" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.equal(dua.belumDipetakan.length, 1);
  const bukanBank = rencanakan({ bacaan: [okt], kantong: [{ id: "b0", name: "BRI", kind: "ewallet" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.equal(bukanBank.belumDipetakan.length, 1);
}

// ------------------------------------------------------------ temuan UAT SPEC-kantong-sendiri (U1–U3)

// U2: sisa potongan kode referensi sesudah nama e-wallet ikut dibuang → "GoPay".
assert.equal(bersihkanMerchant("GoPay 0220260527A1B2C3 …ID-1").nama, "GoPay");
assert.equal(bersihkanMerchant("GoPay 0220260527A1B2 C3D4-ID-1").nama, "GoPay");
assert.equal(bersihkanMerchant("GoPay 02202605 27A1").nama, "GoPay", "potongan pendek sesudah nama e-wallet");
assert.equal(bersihkanMerchant("GoPay Top up").nama, "GoPay Top up", "kata biasa tetap");
assert.equal(bersihkanMerchant("Klinik COVID-19").nama, "Klinik COVID-19", "bukan kode");
assert.equal(bersihkanMerchant("Toko 88 Jaya").nama, "Toko 88 Jaya", "bukan e-wallet: angka pendek tetap");
{
  const jt = bacaRekening(pdf(...jagoGopayTopUp()));
  assert.deepEqual(jt.rekening[0].baris.map((b) => b.pihak?.nama), ["GoPay", "GoPay Top up"]);
  const kJago: KantongRencana[] = [{ id: "jago", name: "Jago", kind: "bank", nomor_akhir: "5678", saldo_awal: 117_008, saldo_per: "2026-11-01", saldo_sejak: "2026-11-01T00:00:00+07:00" }];
  // U3: kantong GoPay sudah ada → top up jadi pindah kantong walau tanpa tanda milik sendiri;
  //     pembayaran lewat GoPay tetap pengeluaran.
  const ada = rencanakan({ bacaan: [jt], kantong: [...kJago, { id: "gopay", name: "GoPay", kind: "ewallet" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(ada.sisip.map((t) => [t.type, t.amount, t.merchant, t.kantong_tujuan_id]).sort((x, y) => Number(x[1]) - Number(y[1])), [["expense", 15_000, "GoPay", null], ["transfer", 100_000, "Pindah ke GoPay", "gopay"]]);
  // Kantong GoPay belum ada & tidak ada tanda milik sendiri → pengeluaran, tanpa tawaran kantong baru (A-2).
  const belum = rencanakan({ bacaan: [jt], kantong: kJago, transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual([belum.sisip.map((t) => t.type), belum.tawaranKantong.length], [["expense", "expense"], 0]);
  // Kantong "GoPay" yang bukan e-wallet (mis. kantong orang) tidak dipakai.
  const orang = rencanakan({ bacaan: [jt], kantong: [...kJago, { id: "g", name: "GoPay", kind: "orang" }], transaksi: [], kategori: null, sudahAda: new Set() });
  assert.deepEqual(orang.sisip.map((t) => t.type), ["expense", "expense"]);
}

// U1: Jago dulu (tawaran "Kantong baru SeaBank" diterima, saldo Rp 0 sementara), lalu rekening koran
//     SeaBank-nya sendiri → saldo awal dari rekening koran, tanpa peringatan/Samakan, saldo = bank.
for (const isiSendiri of [false, true]) {
  const db: Db = { kantong: [], tx: [] };
  const a = imporServer(db, [bacaRekening(pdf(...jagoKeSea()))]);
  assert.equal(a.tawaranKantong[0].dipilih, true);
  const sb = db.kantong.find((k) => k.name === "SeaBank")!;
  assert.deepEqual([sb.kind, sb.nomor_akhir, Number(sb.saldo_awal), sb.saldo_sementara], ["bank", "5555", 0, true]);
  // Pertanyaan K1 dijawab (saldo diisi user) → penandanya mati, saldo tidak ditimpa.
  if (isiSendiri) Object.assign(sb, { saldo_awal: 999_000, saldo_sejak: "2026-11-07T09:00:00+07:00", saldo_per: "2026-11-07", saldo_sementara: false });
  const r = imporServer(db, [bacaRekening(pdf(...seaDariJago()))]);
  const kartu = r.rekening.find((x) => x.kunci === "seabank:5555")!;
  assert.equal(r.belumDipetakan.length, 0, "terpetakan lewat 4 digit akhir");
  if (!isiSendiri) {
    assert.ok(kartu.saldoDariRekening && !kartu.samakan && kartu.saldoAplikasi === kartu.saldoBank, "U1: saldo awal dari rekening koran, tanpa Samakan");
    assert.deepEqual(r.saldo, [{ kantong_id: sb.id, saldo_awal: 150_000, saldo_sejak: "2026-08-01T00:00:00+07:00" }]);
    assert.ok(tanpaPeringatan(r));
    assert.deepEqual([saldoDb(db).SeaBank, saldoDb(db).Jago, sb.saldo_sementara], [425_000, 1_000, false], "saldo = bank; penanda mati");
    assert.equal(r.sisip.filter((t) => t.type === "transfer").length, 0, "pindah kantong dari Jago ditautkan, tidak dobel");
    // Rekening koran berikutnya: perilaku biasa (penanda sudah mati).
    assert.equal(imporServer(db, [bacaRekening(pdf(...seaDariJago()))]).rekening.find((x) => x.kunci === "seabank:5555")!.saldoDariRekening, false);
  } else {
    assert.ok(!kartu.saldoDariRekening && kartu.samakan, "saldo yang diisi user tidak ditimpa; peringatan + Samakan seperti biasa");
    assert.deepEqual(r.saldo, []);
  }
}

// ------------------------------------------------------------ rincian pratinjau (SPEC-periksa-dulu §3)
{
  const r = rencanakan(dasar());
  const rin = rincianImpor(r);
  const rsea = rin.find((x) => x.kunci === "seabank:1234")!;
  // Yang perlu perhatian di atas.
  const batas = rsea.baris.findIndex((b) => !b.perhatian);
  assert.ok(batas > 0 && rsea.baris.slice(batas).every((b) => !b.perhatian), JSON.stringify(rsea.baris.map((b) => b.tanda)));
  // Pasangan pindah kantong dua sisi: satu baris, dua ref, dicentang bersama; tidak muncul lagi di Jago.
  const pasangan = rsea.baris.find((b) => b.refs.includes(rs.baris[3].ref))!;
  assert.deepEqual([pasangan.tanda, pasangan.label, [...pasangan.refs].sort(), pasangan.nominal], ["pindah", "Pindah ke Jago", [rs.baris[3].ref, ju[2].ref].sort(), -100_000]);
  assert.ok(!rin.some((x) => x.baris.some((b) => b !== pasangan && b.refs.includes(ju[2].ref))));
  // Biaya BI-Fast menempel ke transfernya.
  const bf = rin.find((x) => x.kunci === "bri:4321")!.baris.find((b) => b.refs.includes(rb.baris[0].ref))!;
  assert.ok(bf.refs.includes(rb.baris[1].ref));
  // Kantong baru (simpanan Jago) ditandai.
  assert.ok(rin.find((x) => x.kunci === "jago:5678")!.baris.some((b) => b.tanda === "kantongBaru" && b.label === "Kantong baru Dana Darurat"));
  // Hapus centang satu baris: tidak diimpor, saldo menurut aplikasi dihitung ulang, peringatan muncul.
  const satu = rsea.baris.find((b) => b.refs[0] === rs.baris[1].ref)!;
  const tanpa = rencanakan(dasar({ pilihan: { kecuali: satu.refs } }));
  const s1 = r.rekening.find((x) => x.kunci === "seabank:1234")!;
  const s2 = tanpa.rekening.find((x) => x.kunci === "seabank:1234")!;
  assert.equal(s2.saldoAplikasi, s1.saldoAplikasi! - satu.nominal);
  assert.equal(s2.saldoBank, s1.saldoBank);
  assert.ok(s2.samakan, "beda dengan bank: ditawari disamakan");
  assert.ok(!tanpa.sisip.some((t) => t.ref_bank === rs.baris[1].ref));
  assert.equal(tanpa.sisip.length, r.sisip.length - 1);
  // Pasangan tidak dicentang bersama: kedua sisinya tidak diimpor (sisi Jago tidak jadi pemasukan biasa).
  const tanpaPasangan = rencanakan(dasar({ pilihan: { kecuali: pasangan.refs } }));
  assert.ok(!tanpaPasangan.sisip.some((t) => [t.ref_bank, t.ref_bank_tujuan].some((x) => x && pasangan.refs.includes(x))));
  // Bunga bulanan bisa tidak dicentang.
  const bunga = rsea.baris.find((b) => b.refs[0] === "seabank:1234:bunga:2026-09")!;
  assert.ok(bunga);
  assert.ok(!rencanakan(dasar({ pilihan: { kecuali: bunga.refs } })).sisip.some((t) => t.ref_bank === "seabank:1234:bunga:2026-09"));
  // Tidak dicentang tidak diingat: rincian dari rencana tanpa pengecualian tetap memuatnya.
  assert.ok(rincianImpor(r).find((x) => x.kunci === "seabank:1234")!.baris.some((b) => b.refs[0] === rs.baris[1].ref));
  assert.deepEqual(ubahKecuali(["a"], ["b", "c"], false), ["a", "b", "c"]);
  assert.deepEqual(ubahKecuali(["a", "b", "c"], ["b", "c"], true), ["a"]);
  // Kategori dari bulan lalu ditandai.
  const ingat = rencanakan(dasar({ ingatan: [{ merchant: "ANI WIJAYA", category: "salary", type: "income" }], kategori: null }));
  assert.ok(rincianImpor(ingat).find((x) => x.kunci === "seabank:1234")!.baris.some((b) => b.tanda === "ingatan" && b.label === "Kategori dari bulan lalu"));
}

console.log("uji:rekening lulus");
