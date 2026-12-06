/**
 * Uji Lend & Borrow dan cicilan (src/lib/pinjaman.ts).
 *
 * Pemakaian: npm run uji:pinjaman
 */
import assert from "node:assert/strict";
import { fmtIDR } from "../src/lib/format.ts";
import { hitungSaldo, type Kantong } from "../src/lib/kantong.ts";
import {
  arahPindah,
  bacaBunga,
  bagiRata,
  daftarUtang,
  urutPelunasan,
  jadwalCicilan,
  rencanaPaylater,
  jatuhTempoKe,
  kantongUang,
  kantongSumber,
  kelebihanBayar,
  jatuhTempoKartu,
  bacaJatuhTempoHari,
  dampakHapusPihak,
  pilihCicilan,
  ringkasanPinjaman,
  SALDO_PER_PINJAMAN,
  ringkasBeranda,
  statusCicilan,
  tampakKartuKredit,
  cocokkanKartu,
  barangKetikan,
  rapikanPaylater,
  bawaanTercentang,
  kombinasiCicilan,
  penyediaBanyakRencana,
  susunPembayaran,
  tagihanPenyedia,
  type Cicilan,
  type TagihanCicilan,
} from "../src/lib/pinjaman.ts";
import { susunBarisPembayaran } from "../src/lib/paylater-gabungan.ts";

// --- Jatuh tempo per bulan ---
assert.equal(jatuhTempoKe("2026-10-15", 1), "2026-10-15");
assert.equal(jatuhTempoKe("2026-10-15", 3), "2026-12-15");
assert.equal(jatuhTempoKe("2026-10-15", 4), "2027-01-15"); // ganti tahun
assert.equal(jatuhTempoKe("2026-01-31", 2), "2026-02-28"); // Februari pendek
assert.equal(jatuhTempoKe("2028-01-31", 2), "2028-02-29"); // kabisat
assert.equal(jatuhTempoKe("2026-01-31", 3), "2026-03-31"); // kembali ke tgl 31
assert.equal(jatuhTempoKe("2026-08-31", 2), "2026-09-30");

// --- Jadwal & status cicilan ---
const hp = { tenor: 6, jatuh_tempo_awal: "2026-08-10", nominal: "500000.00" };
const jadwal = jadwalCicilan(hp, [1, 2]);
assert.equal(jadwal.length, 6);
assert.deepEqual(jadwal[2], { ke: 3, jatuhTempo: "2026-10-10", dibayar: false });
const st = statusCicilan(hp, [1, 2], "2026-10-22");
assert.equal(st.terbayar, 2);
assert.equal(st.sisa, 4);
assert.equal(st.berikutnya?.ke, 3);
assert.equal(st.telat, true); // cicilan ke-3 jatuh tempo 10 Okt, belum dibayar
assert.equal(st.sisaNominal, 2_000_000);
assert.equal(statusCicilan(hp, [1, 2, 3], "2026-10-22").telat, false);
const lunas = statusCicilan(hp, [1, 2, 3, 4, 5, 6], "2026-10-22");
assert.equal(lunas.lunas, true);
assert.equal(lunas.berikutnya, null);
// Bayar loncat (ke-2 dulu): yang berikutnya tetap ke-1.
assert.equal(statusCicilan(hp, [2], "2026-08-01").berikutnya?.ke, 1);

// --- Arah pindah kantong ---
assert.deepEqual(arahPindah("beri", "bca", "budi"), { dari: "bca", ke: "budi" });
assert.deepEqual(arahPindah("terima_bayar", "bca", "budi"), { dari: "budi", ke: "bca" });
assert.deepEqual(arahPindah("pinjam", "bri", "ibu"), { dari: "ibu", ke: "bri" });
assert.deepEqual(arahPindah("bayar", "bri", "ibu"), { dari: "bri", ke: "ibu" });

// --- Saldo kantong orang lewat rumus saldo yang sama, lalu ringkasan ---
const k = (id: string, kind: Kantong["kind"], saldo_awal = 0, saldo_per = SALDO_PER_PINJAMAN): Kantong => ({
  id, name: id, kind, aliases: null, saldo_awal, saldo_per,
});
const daftar = [k("bca", "bank", 5_000_000, "2026-10-01"), k("budi", "orang"), k("ibu", "orang"), k("andi", "orang"), k("cc", "kredit", -1_200_000, "2026-10-01")];
const tx = (amount: number, type: string, dari: string | null, ke: string | null, tanggal = "2026-10-05") => ({
  amount, type, transaction_date: tanggal, kantong_id: dari, kantong_tujuan_id: ke,
});
const saldo = hitungSaldo(daftar, [
  tx(500_000, "transfer", ...Object.values(arahPindah("beri", "bca", "budi")) as [string, string]),
  tx(200_000, "transfer", ...Object.values(arahPindah("terima_bayar", "bca", "budi")) as [string, string]),
  tx(1_000_000, "transfer", ...Object.values(arahPindah("pinjam", "bca", "ibu")) as [string, string], "2025-12-01"), // mundur
  tx(100_000, "transfer", ...Object.values(arahPindah("beri", "bca", "andi")) as [string, string]),
  tx(100_000, "transfer", ...Object.values(arahPindah("terima_bayar", "bca", "andi")) as [string, string]),
  tx(300_000, "expense", "cc", null), // belanja pakai kartu kredit
  tx(1_000_000, "transfer", "bca", "cc"), // bayar tagihan
]);
const denganSaldo = daftar.map((d) => ({ ...d, saldo: saldo.find((x) => x.id === d.id)!.saldo }));
const r = ringkasanPinjaman(denganSaldo);
assert.deepEqual(r.lend.map((x) => [x.kantong.id, x.jumlah]), [["budi", 300_000]]);
assert.deepEqual(r.borrow.map((x) => [x.kantong.id, x.jumlah]), [["ibu", 1_000_000], ["cc", 500_000]]);
assert.deepEqual(r.lunas.map((x) => x.id), ["andi"]);
assert.equal(r.totalLend, 300_000);
assert.equal(r.totalBorrow, 1_500_000);
// Total aset hanya kantong uang.
assert.deepEqual(denganSaldo.filter(kantongUang).map((x) => x.id), ["bca"]);
assert.deepEqual(r.lebihBayar, []);

// --- C1: kelebihan bayar kartu kredit ---
// Tagihan 500 rb dibayar 600 rb → lebih 100 rb; tampil di Utang, tidak menambah total.
assert.equal(kelebihanBayar(-500_000, 600_000), 100_000);
assert.equal(kelebihanBayar(-500_000, 500_000), 0);
assert.equal(kelebihanBayar(-500_000, 200_000), 0);
assert.equal(kelebihanBayar(0, 50_000), 50_000); // tanpa tagihan: seluruhnya
assert.equal(kelebihanBayar(20_000, 50_000), 50_000);
const lebih = ringkasanPinjaman([...denganSaldo.filter((x) => x.id !== "cc"), { ...k("cc", "kredit"), saldo: 100_000 }]);
assert.deepEqual(lebih.lebihBayar.map((x) => [x.kantong.id, x.jumlah]), [["cc", 100_000]]);
assert.ok(!lebih.borrow.some((x) => x.kantong.id === "cc"));
assert.equal(lebih.totalBorrow, 1_000_000);
// Bayar 600 rb + catat selisih 100 rb sebagai biaya dari kartu → tagihan 0.
const [selisih] = hitungSaldo([k("cc", "kredit", -500_000, "2026-10-01")], [tx(600_000, "transfer", "bca", "cc"), tx(100_000, "expense", "cc", null)]);
assert.equal(selisih.saldo, 0);

// --- C6: sumber uang tanpa tujuan tabungan; Total aset tetap menghitungnya ---
const jenis = ["bank", "ewallet", "cash", "tujuan", "orang", "kredit"].map((kind) => ({ kind }));
assert.deepEqual(jenis.filter(kantongSumber).map((x) => x.kind), ["bank", "ewallet", "cash"]);
assert.deepEqual(jenis.filter(kantongUang).map((x) => x.kind), ["bank", "ewallet", "cash", "tujuan"]);

// --- C10: jatuh tempo kartu tiap bulan ---
assert.equal(jatuhTempoKartu(25, "2026-11-05"), "2026-11-25");
assert.equal(jatuhTempoKartu(5, "2026-11-05"), "2026-11-05"); // hari ini
assert.equal(jatuhTempoKartu(3, "2026-11-05"), "2026-12-03"); // sudah lewat → bulan depan
assert.equal(jatuhTempoKartu(31, "2026-11-05"), "2026-11-30"); // akhir bulan mundur
assert.equal(jatuhTempoKartu(31, "2027-02-27"), "2027-02-28");
assert.equal(jatuhTempoKartu(10, "2026-12-20"), "2027-01-10"); // ganti tahun
assert.equal(jatuhTempoKartu(30, "2027-01-31"), "2027-02-28"); // 30 Jan lewat → 28 Feb
assert.deepEqual(bacaJatuhTempoHari(""), { ok: true, nilai: null });
assert.deepEqual(bacaJatuhTempoHari(" 25 "), { ok: true, nilai: 25 });
for (const salah of ["0", "32", "1,5", "abc", "-1"]) assert.equal(bacaJatuhTempoHari(salah).ok, false, salah);

// --- C2: akibat menghapus orang/kartu ---
assert.deepEqual(dampakHapusPihak({ name: "Budi", kind: "orang", saldo: 300_000 }, 3), [
  "3 transaksi dengan Budi tetap tercatat, tanpa kantong Budi.",
  `Piutang ${fmtIDR(300_000)} ikut hilang dari Utang & Piutang.`,
]);
assert.deepEqual(dampakHapusPihak({ name: "Ibu", kind: "orang", saldo: -1_000_000 }, 1)[1], `Utang ${fmtIDR(1_000_000)} ikut hilang dari Utang & Piutang.`);
assert.deepEqual(dampakHapusPihak({ name: "CC", kind: "kredit", saldo: -500_000 }, 0, 2), [
  `Tagihan ${fmtIDR(500_000)} ikut hilang dari Utang & Piutang.`,
  "2 rencana cicilan kehilangan kantong pembayar bawaannya.",
]);
assert.deepEqual(dampakHapusPihak({ name: "CC", kind: "kredit", saldo: 100_000 }, 0), [`Kelebihan bayar ${fmtIDR(100_000)} ikut hilang dari Utang & Piutang.`]);
assert.deepEqual(dampakHapusPihak({ name: "Andi", kind: "orang", saldo: 0 }, 0), []);

// --- Ringkasan kartu Beranda ---
const rb = ringkasBeranda(
  [
    { kind: "orang", name: "Budi", saldo: 300_000, jatuh_tempo: "2026-11-05" },
    { kind: "orang", name: "Ibu", saldo: -1_000_000, jatuh_tempo: null },
    { kind: "kredit", name: "Kartu", saldo: -500_000 },
    { kind: "bank", name: "BCA", saldo: 9_000_000 },
  ],
  [
    { id: "hp", nama: "HP", tenor: 6, jatuh_tempo_awal: "2026-08-10", nominal: 500_000 }, // ke-3 telat 10 Okt, ke-4 10 Nov
    { id: "tv", nama: "TV", tenor: 3, jatuh_tempo_awal: "2026-10-28", nominal: 200_000 }, // ke-1 28 Okt
    { id: "kl", nama: "Kulkas", tenor: 2, jatuh_tempo_awal: "2026-06-01", nominal: 100_000 }, // lunas
  ],
  { hp: [1, 2], kl: [1, 2] },
  "2026-10-22",
);
assert.equal(rb.totalLend, 300_000);
assert.equal(rb.totalBorrow, 1_500_000);
assert.deepEqual(rb.cicilanBulanIni, { jumlah: 2, total: 700_000 }); // HP ke-3 (telat) + TV ke-1
assert.deepEqual(rb.terdekat, { nama: "HP", tanggal: "2026-10-10", telat: true });
assert.equal(rb.ada, true);
assert.equal(ringkasBeranda([{ kind: "bank", name: "BCA", saldo: 1 }], [], {}, "2026-10-22").ada, false);

// --- Mencocokkan sebutan cicilan ke rencananya ---
const rencana = [
  { id: "hp", nama: "HP Samsung", penyedia: "Shopee PayLater", tenor: 6, jatuh_tempo_awal: "2026-08-10", nominal: 500_000 },
  { id: "tv", nama: "TV", penyedia: "Shopee PayLater", tenor: 3, jatuh_tempo_awal: "2026-09-05", nominal: 200_000 },
  { id: "kl", nama: "Kulkas", penyedia: "Kredivo", tenor: 2, jatuh_tempo_awal: "2026-06-01", nominal: 100_000 },
];
const sudah = { hp: [1, 2], tv: [1, 2, 3], kl: [1] };
assert.deepEqual(pilihCicilan("Shopee PayLater", rencana, sudah, "2026-10-22"), { rencana: rencana[0], ke: 3 }); // TV sudah lunas
assert.deepEqual(pilihCicilan("hp samsung", rencana, sudah, "2026-10-22"), { rencana: rencana[0], ke: 3 });
assert.deepEqual(pilihCicilan("KREDIVO", rencana, sudah, "2026-10-22"), { rencana: rencana[2], ke: 2 });
assert.equal(pilihCicilan("Akulaku", rencana, sudah, "2026-10-22"), null);
assert.equal(pilihCicilan("", rencana, sudah, "2026-10-22"), null);
// Sebutan gabungan nama + penyedia, seperti format daftar di prompt (SPEC-tagihan-cicilan §3).
const uji = [{ id: "uji", nama: "Uji", penyedia: "Shopee PayLater", tenor: 3, jatuh_tempo_awal: "2026-11-05", nominal: 100_000 }];
assert.deepEqual(pilihCicilan("Uji — Shopee PayLater", uji, {}, "2026-11-01"), { rencana: uji[0], ke: 1 });
assert.deepEqual(pilihCicilan("uji shopee paylater", uji, { uji: [1] }, "2026-11-01"), { rencana: uji[0], ke: 2 });
assert.equal(pilihCicilan("spaylater", [{ ...uji[0], penyedia: "GoPayLater" }], {}, "2026-11-01"), null);

// --- Nama barang belanja paylater dari ketikan (SPEC-paylater) ---
assert.equal(barangKetikan("beli sepatu 300rb pakai spaylater 3x"), "Sepatu");
assert.equal(barangKetikan("checkout headset bluetooth 450rb kredivo 3x"), "Headset bluetooth");
assert.equal(barangKetikan("beli kulkas di electronic city rp 3jt akulaku 6x"), "Kulkas");
assert.equal(barangKetikan("order jaket via spaylater 250rb"), "Jaket");
assert.equal(barangKetikan("spaylater 300rb 3x"), null);
const pl = { paylater: { penyedia: "Shopee PayLater", tenor: 3, per_cicilan: null, jatuh_tempo: null }, merchant: null };
const teksSepatu = "beli sepatu 300rb pakai spaylater 3x";
assert.equal(rapikanPaylater({ ...pl, description: null }, teksSepatu).description, "Sepatu");
assert.equal(rapikanPaylater({ ...pl, description: teksSepatu }, teksSepatu).description, "Sepatu"); // model menyalin seluruh ketikan
assert.equal(rapikanPaylater({ ...pl, description: "Kado ulang tahun" }, teksSepatu).description, "Kado ulang tahun");
assert.equal(rapikanPaylater({ ...pl, merchant: "Tokopedia", description: null }, teksSepatu).description, null);
assert.equal(rapikanPaylater({ ...pl, paylater: null, description: null }, teksSepatu).description, null);

// --- Kartu kredit dari metode bayar (SPEC-perbaikan-temuan G4) ---
const kartuKu = [{ name: "Kartu kredit Mandiri", kind: "kredit" }, { name: "Kartu kredit", kind: "kredit" }, { name: "SeaBank", kind: "bank" }];
assert.equal(cocokkanKartu("CC Mandiri", kartuKu)?.name, "Kartu kredit Mandiri");
assert.equal(cocokkanKartu("Mandiri", kartuKu)?.name, "Kartu kredit Mandiri");
assert.equal(cocokkanKartu("kartu kredit", kartuKu), null);
assert.equal(cocokkanKartu("SeaBank", kartuKu), null);
assert.equal(cocokkanKartu(null, kartuKu), null);

// --- Pihak yang tampak kartu kredit (SPEC-tagihan-cicilan §1) ---
for (const ya of ["Kartu kredit Mandiri", "CC BCA", "credit card bni", "kartu-kredit", "Mandiri cc"]) assert.equal(tampakKartuKredit(ya), true, ya);
for (const tidak of ["Budi", "Ibu", "Acc kantor", "Bu Cece", "Kartu Budi", ""]) assert.equal(tampakKartuKredit(tidak), false, tidak);

// Paylater → rencana cicilan (SPEC-paylater).
const bensin = { amount: "15680.00", merchant: "BP Gunung Puteri", category: "transport", transaction_date: "2026-10-23" };
const sp = { penyedia: "SPayLater", per_cicilan: null, jatuh_tempo: null };
assert.deepEqual(rencanaPaylater(bensin, { ...sp, tenor: 3 }), {
  nama: "BP Gunung Puteri", penyedia: "SPayLater", category: "transport", nominal: 5227, tenor: 3, jatuh_tempo_awal: "2026-11-23",
});
const tertera = rencanaPaylater(bensin, { ...sp, tenor: 3, per_cicilan: 5800, jatuh_tempo: "2026-11-05" });
assert.equal(tertera.nominal, 5800);
assert.equal(tertera.jatuh_tempo_awal, "2026-11-05");
assert.equal(rencanaPaylater(bensin, { ...sp, tenor: 1, jatuh_tempo: "2026-01-01" }).jatuh_tempo_awal, "2026-11-23"); // tanggal ngawur
assert.equal(rencanaPaylater({ ...bensin, merchant: null }, { ...sp, tenor: 1 }).nama, "Belanja SPayLater");
assert.equal(rencanaPaylater({ ...bensin, merchant: null, description: "Beli sepatu" }, { ...sp, tenor: 3 }).nama, "Beli sepatu");
assert.equal(rencanaPaylater({ ...bensin, transaction_date: "2026-01-31" }, { ...sp, tenor: 1 }).jatuh_tempo_awal, "2026-02-28");

// Bayar beberapa cicilan sekaligus.
assert.deepEqual(bagiRata(10454, 2), [5227, 5227]);
assert.deepEqual(bagiRata(10000, 3), [3333, 3333, 3334]);
assert.deepEqual(bagiRata(5000, 1), [5000]);
const sudahDua = statusCicilan({ tenor: 3, jatuh_tempo_awal: "2026-11-23", nominal: 5227 }, [1, 2, 3], "2026-10-23");
assert.ok(sudahDua.lunas);

// --- Strategi pelunasan (SPEC-pelunasan)
const kantongUtang = [
  { id: "budi", name: "Budi", kind: "orang", saldo: -2000000, bunga_persen: null },
  { id: "ani", name: "Ani", kind: "orang", saldo: 300000, bunga_persen: null }, // piutang, tidak ikut
  { id: "cc", name: "Kartu BCA", kind: "kredit", saldo: -5000000, bunga_persen: "1.75" },
  { id: "cc2", name: "Kartu lunas", kind: "kredit", saldo: 0, bunga_persen: 2 },
];
const rencanaUtang = [
  { id: "hp", nama: "HP", penyedia: "Shopee PayLater", category: "shopping", nominal: 500000, tenor: 6, jatuh_tempo_awal: "2026-09-05", kantong_id: null, catatan: null, bunga_persen: 2.95 },
  { id: "tv", nama: "TV", penyedia: null, category: "shopping", nominal: 100000, tenor: 2, jatuh_tempo_awal: "2026-08-05", kantong_id: null, catatan: null },
];
// HP: 2 dari 6 sudah dibayar → sisa 4 × 500 rb = 2 jt; TV sudah lunas.
const utang = daftarUtang(kantongUtang, rencanaUtang, { hp: [1, 2], tv: [1, 2] }, "2026-10-20");
assert.deepEqual(
  utang.map((u) => [u.id, u.jenis, u.jumlah, u.bunga]),
  [["cc", "kredit", 5000000, 1.75], ["budi", "orang", 2000000, null], ["hp", "cicilan", 2000000, 2.95]],
  "piutang, kartu tanpa tagihan, dan cicilan lunas tidak ikut",
);
// Snowball: terkecil dulu; Budi & HP sama 2 jt → bunga lebih tinggi (HP) dulu.
assert.deepEqual(urutPelunasan(utang, "snowball").map((u) => [u.id, u.alasan]), [["hp", "sisa terkecil"], ["budi", null], ["cc", null]]);
// Avalanche: bunga tertinggi dulu; tanpa bunga di belakang.
assert.deepEqual(urutPelunasan(utang, "avalanche").map((u) => [u.id, u.alasan]), [["hp", "bunga 2,95%/bln"], ["cc", "bunga 1,75%/bln"], ["budi", "bunga belum diisi"]]);
// Avalanche: sama-sama tanpa bunga → terkecil dulu.
assert.deepEqual(
  urutPelunasan([{ id: "a", nama: "A", jenis: "orang", jumlah: 900, bunga: null }, { id: "b", nama: "B", jenis: "orang", jumlah: 100, bunga: null }], "avalanche").map((u) => u.id),
  ["b", "a"],
);
// Isian bunga.
assert.deepEqual(bacaBunga(""), { ok: true, nilai: null });
assert.deepEqual(bacaBunga("1,75"), { ok: true, nilai: 1.75 });
assert.deepEqual(bacaBunga("2.95"), { ok: true, nilai: 2.95 });
assert.deepEqual(bacaBunga("10"), { ok: true, nilai: 10 });
for (const salah of ["11", "1,755", "-1", "abc", "1,"]) assert.equal(bacaBunga(salah).ok, false, salah);

// --- Bayar tagihan gabungan (SPEC-paylater-gabungan) ---
{
  const rencana = (id: string, nama: string, nominal: number, tenor: number, awal: string, penyedia: string | null = "Shopee PayLater"): Cicilan => ({
    id, nama, penyedia, category: "shopping", nominal, tenor, jatuh_tempo_awal: awal, kantong_id: null, catatan: null,
  });
  const sepatu = rencana("r1", "Sepatu", 100_000, 3, "2026-11-10");
  const hp = rencana("r2", "HP", 250_000, 2, "2026-11-20");
  const gopay = rencana("r3", "Headset", 80_000, 2, "2026-11-12", "GoPayLater");
  const tanpa = rencana("r4", "Buku", 30_000, 2, "2026-11-12", null);
  const semua = [sepatu, hp, gopay, tanpa];
  const hariIni = "2026-12-06";

  // Cicilan belum dibayar lintas rencana, satu penyedia, urut jatuh tempo.
  const daftar = tagihanPenyedia(semua, { r1: [1] }, "SPayLater");
  assert.deepEqual(daftar.map((t) => `${t.nama}#${t.ke}`), ["HP#1", "Sepatu#2", "HP#2", "Sepatu#3"], "sebutan dibakukan; urut jatuh tempo lintas rencana");
  assert.deepEqual(daftar.map((t) => t.jatuhTempo), ["2026-11-20", "2026-12-10", "2026-12-20", "2027-01-10"], "jatuh tempo benar");
  assert.equal(tagihanPenyedia(semua, {}, "GoPayLater").length, 2, "penyedia lain terpisah");
  assert.equal(tagihanPenyedia(semua, {}, "Kredivo").length, 0);

  // Tombol hanya bila ≥ 2 rencana belum lunas dari penyedia yang sama.
  const tombol = penyediaBanyakRencana(semua, {}, hariIni);
  assert.deepEqual(tombol.map((x) => [x.penyedia, x.rencana]), [["Shopee PayLater", 2]], "GoPayLater hanya satu rencana; rencana tanpa penyedia tidak ikut");
  assert.equal(penyediaBanyakRencana(semua, { r2: [1, 2] }, hariIni).length, 0, "satu rencana lunas: tinggal satu");

  // Tercentang bawaan: menunggak atau ≤ 30 hari ke depan.
  const di = (hari: string) => bawaanTercentang(tagihanPenyedia(semua, {}, "Shopee PayLater"), hari).map((t) => `${t.nama}#${t.ke}`);
  assert.deepEqual(di("2026-12-06"), ["Sepatu#1", "HP#1", "Sepatu#2", "HP#2"], "menunggak + dalam 30 hari (cicilan ke-3 Sepatu 10 Jan = 35 hari: tidak)");
  assert.deepEqual(di("2026-11-01"), ["Sepatu#1", "HP#1"], "belum ada yang menunggak");

  // Kombinasi: jumlah persis, berurutan per rencana.
  const kandidat = tagihanPenyedia(semua, {}, "Shopee PayLater");
  const nama = (k: TagihanCicilan[][]) => k.map((c) => c.map((t) => `${t.nama}#${t.ke}`).sort().join("+"));
  assert.deepEqual(nama(kombinasiCicilan(kandidat, 350_000)), ["HP#1+Sepatu#1"], "satu kombinasi: 250rb + 100rb");
  assert.deepEqual(nama(kombinasiCicilan(kandidat, 200_000)), ["Sepatu#1+Sepatu#2"], "dua cicilan satu rencana: berurutan, tidak ke-1 + ke-3");
  assert.deepEqual(nama(kombinasiCicilan(kandidat, 100_000)), ["Sepatu#1"], "satu cicilan juga termasuk (pemanggil menyaring ≥ 2)");
  assert.deepEqual(kombinasiCicilan(kandidat, 123_456), [], "tidak ada kombinasi");
  // Ke-3 tanpa ke-2 tidak sah walau jumlahnya cocok: 100rb (ke-3) + 250rb = 350rb hanya sah via ke-1.
  assert.ok(!nama(kombinasiCicilan(kandidat, 350_000)).includes("HP#1+Sepatu#3"), "Sepatu ke-3 tanpa ke-1 & ke-2 ditolak");
  // Nominal sama di dua rencana: ambigu (dua kombinasi), pemanggil tidak menebak.
  const kembar = [rencana("a", "Kopi", 50_000, 2, "2026-11-10"), rencana("b", "Teh", 50_000, 2, "2026-11-10")];
  assert.equal(kombinasiCicilan(tagihanPenyedia(kembar, {}, "Shopee PayLater"), 50_000).length, 2, "dua rencana nominal sama: dua kombinasi");
  assert.equal(kombinasiCicilan(tagihanPenyedia(kembar, {}, "Shopee PayLater"), 100_000).filter((c) => c.length === 2).length >= 2, true, "ambigu ditandai banyaknya hasil");
  // Batas kandidat.
  const banyak = rencana("z", "Panjang", 10_000, 30, "2026-01-05");
  assert.ok(kombinasiCicilan(tagihanPenyedia([banyak], {}, "Shopee PayLater"), 10_000 * 13).length === 0, "hanya 12 kandidat terdekat: 13 cicilan tidak terjangkau");
  assert.equal(kombinasiCicilan(tagihanPenyedia([banyak], {}, "Shopee PayLater"), 10_000 * 12).length, 1, "12 cicilan pertama terjangkau");

  // Susun pembayaran.
  const pilih = kandidat.filter((t) => ["Sepatu#1", "HP#1"].includes(`${t.nama}#${t.ke}`));
  const pas = susunPembayaran(pilih, 350_000);
  assert.deepEqual(pas.ok && [pas.baris.map((b) => b.amount), pas.biaya], [[100_000, 250_000], 0], "total sama: nominal apa adanya (urut jatuh tempo)");
  const lebih = susunPembayaran(pilih, 352_500);
  assert.deepEqual(lebih.ok && [lebih.baris.map((b) => b.amount), lebih.biaya], [[100_000, 250_000], 2500], "selisih positif → Biaya admin");
  const kurang = susunPembayaran(pilih, 300_000);
  assert.ok(kurang.ok);
  if (kurang.ok) {
    assert.equal(kurang.baris.reduce((n, b) => n + b.amount, 0), 300_000, "jumlah tepat sama dengan total");
    assert.ok(kurang.baris[0].amount < 100_000 && kurang.baris[1].amount < 250_000, "dikecilkan sebanding");
    assert.equal(kurang.biaya, 0);
  }
  assert.equal(susunPembayaran([], 100).ok, false);
  assert.equal(susunPembayaran(pilih, 0).ok, false);
  assert.equal(susunPembayaran(pilih, Number.NaN).ok, false);
  assert.equal(susunPembayaran(pilih, 1).ok, false, "terlalu kecil: satu cicilan jadi 0");
}

// --- Baris RPC bayar tagihan gabungan (SPEC-paylater-gabungan G2) ---
{
  const U = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const KANTONG = U(900);
  const r = (n: number, nama: string, nominal: number, tenor: number, awal: string, penyedia: string | null = "Shopee PayLater", category = "shopping"): Cicilan => ({
    id: U(n), nama, penyedia, category, nominal, tenor, jatuh_tempo_awal: awal, kantong_id: null, catatan: null,
  });
  const rencana = [r(1, "Sepatu", 100_000, 3, "2026-11-10"), r(2, "HP", 250_000, 2, "2026-11-20", "SPayLater", "gadget"), r(3, "Headset", 80_000, 2, "2026-11-12", "GoPayLater"), r(4, "Buku", 30_000, 2, "2026-11-12", null)];
  const dasar = {
    rencana,
    dibayar: {} as Record<string, number[]>,
    pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }, { cicilan_id: U(2), cicilan_ke: 1 }],
    total: 350_000,
    kantongId: KANTONG,
    tanggal: "2026-12-06",
    waktu: "21:30",
    kategori: new Set(["shopping", "fees", "other"]),
    idBaru: () => U(777),
  };
  const ok = susunBarisPembayaran(dasar);
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.baris.length, 2, "tanpa selisih: tanpa baris biaya");
    assert.deepEqual(ok.baris.map((b) => [b.merchant, b.amount, b.cicilan_ke, b.pembayaran_id]), [["Sepatu", 100_000, 1, U(777)], ["HP", 250_000, 1, U(777)]], "satu penanda untuk semua");
    assert.equal(ok.baris[0].description, "Cicilan 1/3 · Shopee PayLater");
    assert.equal(ok.baris[1].category, "other", "kategori rencana yang sudah dihapus: Lainnya");
    assert.equal(ok.baris[0].category, "shopping");
    assert.deepEqual([ok.penyedia, ok.jumlahCicilan, ok.biaya], ["Shopee PayLater", 2, 0], "penyedia 'SPayLater' dibakukan, sama dengan 'Shopee PayLater'");
    assert.ok(ok.baris.every((b) => b.kantong_id === KANTONG && b.transaction_date === "2026-12-06" && b.waktu === "21:30"));
  }
  // Selisih positif → baris Biaya admin (bukan bagian cicilan).
  const biaya = susunBarisPembayaran({ ...dasar, total: 352_500 });
  assert.ok(biaya.ok);
  if (biaya.ok) {
    assert.equal(biaya.baris.length, 3);
    const b = biaya.baris[2];
    assert.deepEqual([b.amount, b.category, b.cicilan_id, b.cicilan_ke, b.merchant, b.description, b.pembayaran_id], [2500, "fees", null, null, "Shopee PayLater", "Biaya tagihan Shopee PayLater", U(777)]);
  }
  assert.equal((susunBarisPembayaran({ ...dasar, total: 352_500, kategori: new Set(["shopping"]) }) as { baris: { category: string }[] }).baris[2].category, "other", "tanpa kategori Biaya admin: Lainnya");
  // Total lebih kecil: dikecilkan sebanding, jumlah tepat.
  const kurang = susunBarisPembayaran({ ...dasar, total: 300_000 });
  assert.ok(kurang.ok && kurang.baris.reduce((n, b) => n + b.amount, 0) === 300_000 && kurang.biaya === 0);

  const tolak = (isi: Partial<typeof dasar> & Record<string, unknown>, pola: RegExp, nama: string) => {
    const h = susunBarisPembayaran({ ...dasar, ...isi } as never);
    assert.ok(!h.ok, `${nama}: harus ditolak`);
    if (!h.ok) assert.match(h.error, pola, nama);
  };
  tolak({ pilihan: [] }, /Pilih cicilan/, "kosong");
  tolak({ pilihan: "ngawur" }, /Pilih cicilan/, "bukan array");
  tolak({ pilihan: Array.from({ length: 25 }, (_, i) => ({ cicilan_id: U(1), cicilan_ke: i + 1 })) }, /Maksimal 24/, "terlalu banyak");
  tolak({ kantongId: "abc" }, /kantongnya/, "kantong bukan uuid");
  tolak({ kantongId: null }, /kantongnya/, "kantong kosong");
  tolak({ tanggal: "2026-13-40" }, /Tanggal/, "tanggal ngawur");
  tolak({ tanggal: 20261206 }, /Tanggal/, "tanggal bukan teks");
  tolak({ total: 0 }, /Nominal/, "total nol");
  tolak({ total: "abc" }, /Nominal/, "total bukan angka");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }, { cicilan_id: U(3), cicilan_ke: 1 }] }, /satu penyedia/, "penyedia berbeda");
  tolak({ pilihan: [{ cicilan_id: U(4), cicilan_ke: 1 }] }, /tidak punya penyedia/, "rencana tanpa penyedia");
  tolak({ pilihan: [{ cicilan_id: U(99), cicilan_ke: 1 }] }, /nggak ditemukan/, "rencana bukan milik user / tidak ada");
  tolak({ pilihan: [{ cicilan_id: "bukan-uuid", cicilan_ke: 1 }] }, /nggak ditemukan/, "id bukan uuid");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 4 }] }, /nggak ada di jadwalnya/, "ke di luar tenor");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 0 }] }, /nggak ada di jadwalnya/, "ke nol");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 1.5 }] }, /nggak ditemukan/, "ke pecahan");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }], dibayar: { [U(1)]: [1] } }, /sudah dibayar/, "sudah dibayar");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }, { cicilan_id: U(1), cicilan_ke: 1 }] }, /dua kali/, "terpilih dua kali");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 2 }] }, /berurutan/, "ke-2 tanpa ke-1");
  tolak({ pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }, { cicilan_id: U(1), cicilan_ke: 3 }] }, /berurutan/, "ke-1 + ke-3 (lompat)");
  // Sesudah ke-1 dibayar, ke-2 boleh (awalan dari yang belum dibayar).
  assert.ok(susunBarisPembayaran({ ...dasar, dibayar: { [U(1)]: [1] }, pilihan: [{ cicilan_id: U(1), cicilan_ke: 2 }], total: 100_000 }).ok);
  assert.ok(susunBarisPembayaran({ ...dasar, pilihan: [{ cicilan_id: U(1), cicilan_ke: 1 }, { cicilan_id: U(1), cicilan_ke: 2 }], total: 200_000 }).ok, "dua cicilan berurutan satu rencana");
}

console.log("✓ pinjaman: jatuh tempo, jadwal & status cicilan, arah pindah, ringkasan Lend & Borrow, kartu Beranda, paylater → cicilan, bayar beberapa sekaligus, strategi pelunasan Snowball/Avalanche, isian bunga, pihak kartu kredit, kelebihan bayar kartu, sumber uang tanpa tujuan, jatuh tempo kartu tiap bulan, akibat hapus orang/kartu");
