import { fmtIDR, geserHari } from "@/lib/format";
import { kantongDeposito, normal } from "@/lib/kantong";
import { bakukanPaylater, penyediaPaylater } from "@/lib/paylater-nama";

/**
 * Lend & Borrow dan cicilan (docs/specs/SPEC-lend-borrow.md). Fungsi murni — diuji di
 * scripts/uji-pinjaman.mts.
 *
 * - Pinjaman ke/dari orang = kantong berjenis "orang"; saldonya positif berarti
 *   Lend (dia utang ke aku), negatif berarti Borrow (aku utang ke dia).
 * - Kartu kredit = kantong berjenis "kredit"; saldo negatif = tagihan.
 * - Cicilan = rencana; tiap cicilan yang dibayar adalah transaksi pengeluaran
 *   dengan cicilan_id & cicilan_ke. Jadwalnya dihitung, tidak disimpan.
 */

/** Kantong berisi uang sungguhan — yang dihitung di Total aset. */
export const kantongUang = (k: { kind: string }) => k.kind !== "orang" && k.kind !== "kredit";

/**
 * Sumber uang di Pinjamkan, Bayar tagihan, Bayar cicilan, dan "Dari kantong"
 * Sisihkan: kantong uang tanpa tujuan tabungan — uang tujuan dipakai lewat
 * "Pakai" / "Dibayar dari tujuan" (SPEC-perbaikan-temuan C6). Total aset
 * tetap memakai `kantongUang`. Deposito juga tidak (SPEC-simpanan).
 */
export const kantongSumber = (k: { kind: string; macam_simpanan?: string | null }) => kantongUang(k) && k.kind !== "tujuan" && !kantongDeposito(k);

/**
 * Nama pihak dari AI yang jelas kartu kredit ("Kartu kredit Mandiri", "CC BCA"):
 * yang belum terdaftar ditanyakan, bukan dibuatkan kantong orang
 * (SPEC-tagihan-cicilan).
 */
export const tampakKartuKredit = (nama: string) => /\b(kartu[\s-]*kredit|credit[\s-]*card|cc)\b/i.test(nama);

/** Nama kartu tanpa "kartu kredit"/"credit card"/"cc": "Kartu kredit Mandiri" → "mandiri". */
const intiKartu = (nama: string) => normal(nama.replace(/\b(kartu[\s-]*kredit|credit[\s-]*card|cc)\b/gi, ""));

/**
 * Kartu kredit yang dimaksud teks metode bayar ("CC Mandiri", "Mandiri") bila
 * tidak ada kantong yang cocok persis: dicocokkan tanpa "kartu kredit"/"cc"
 * di kedua sisi (SPEC-perbaikan-temuan G4). Kartu bernama "Kartu kredit" saja
 * tidak pernah cocok lewat sini.
 */
export function cocokkanKartu<K extends { name: string; kind: string }>(teks: string | null, daftar: K[]): K | null {
  const inti = teks ? intiKartu(teks) : "";
  return inti ? (daftar.find((k) => k.kind === "kredit" && intiKartu(k.name) === inti) ?? null) : null;
}

/** Emoji bawaan kantong orang & kartu kredit. */
export const EMOJI_ORANG = "👤";
export const EMOJI_KREDIT = "💳";

/**
 * Kantong orang & kartu kredit dibuat dengan saldo awal 0 sejak tanggal
 * paling awal, supaya pinjaman bertanggal mundur tetap ikut terhitung.
 */
export const SALDO_PER_PINJAMAN = "2000-01-01";

export interface Cicilan {
  id: string;
  nama: string;
  penyedia: string | null;
  category: string;
  nominal: number | string;
  tenor: number;
  /** "YYYY-MM-DD" */
  jatuh_tempo_awal: string;
  kantong_id: string | null;
  catatan: string | null;
  /** Bunga per bulan (%), opsional: urutan Avalanche (SPEC-pelunasan). */
  bunga_persen?: number | string | null;
}

const dua = (n: number) => String(n).padStart(2, "0");

/**
 * Jatuh tempo cicilan ke-`ke`: tanggal yang sama tiap bulan; kalau bulan itu
 * lebih pendek, mundur ke hari terakhirnya (tgl 31 → 30 Apr, 28/29 Feb).
 */
export function jatuhTempoKe(awal: string, ke: number): string {
  const [tahun, bulan, hari] = awal.split("-").map(Number);
  const idx = tahun * 12 + (bulan - 1) + (ke - 1);
  const t = Math.floor(idx / 12);
  const b = (idx % 12) + 1;
  const hariTerakhir = new Date(Date.UTC(t, b, 0)).getUTCDate();
  return `${t}-${dua(b)}-${dua(Math.min(hari, hariTerakhir))}`;
}

export interface Angsuran {
  ke: number;
  jatuhTempo: string;
  dibayar: boolean;
}

/** Jadwal lengkap: tiap cicilan, jatuh temponya, dan sudah dibayar atau belum. */
export function jadwalCicilan(c: Pick<Cicilan, "tenor" | "jatuh_tempo_awal">, dibayarKe: number[]): Angsuran[] {
  const lunas = new Set(dibayarKe);
  return Array.from({ length: c.tenor }, (_, i) => ({
    ke: i + 1,
    jatuhTempo: jatuhTempoKe(c.jatuh_tempo_awal, i + 1),
    dibayar: lunas.has(i + 1),
  }));
}

export interface StatusCicilan {
  terbayar: number;
  sisa: number;
  lunas: boolean;
  /** Cicilan belum dibayar dengan nomor terkecil (yang dibayar berikutnya). */
  berikutnya: Angsuran | null;
  /** Ada cicilan yang lewat jatuh tempo tapi belum dibayar. */
  telat: boolean;
  /** Nominal yang belum dibayar. */
  sisaNominal: number;
}

export function statusCicilan(
  c: Pick<Cicilan, "tenor" | "jatuh_tempo_awal" | "nominal">,
  dibayarKe: number[],
  hariIni: string,
): StatusCicilan {
  const jadwal = jadwalCicilan(c, dibayarKe);
  const belum = jadwal.filter((a) => !a.dibayar);
  return {
    terbayar: jadwal.length - belum.length,
    sisa: belum.length,
    lunas: belum.length === 0,
    berikutnya: belum[0] ?? null,
    telat: belum.some((a) => a.jatuhTempo < hariIni),
    sisaNominal: belum.length * Number(c.nominal),
  };
}

export interface PosisiPinjaman<K> {
  kantong: K;
  /** Selalu positif: berapa yang dia utang (Lend) atau yang aku utang (Borrow). */
  jumlah: number;
}

/**
 * Ringkasan Lend & Borrow dari kantong orang & kredit beserta saldonya.
 * Lend: orang bersaldo positif. Borrow: orang bersaldo negatif dan kartu
 * kredit bertagihan. Lunas: orang bersaldo nol. Terbesar dulu. Kartu
 * bersaldo positif = kelebihan bayar: tampil di Utang, tidak menambah total.
 */
export function ringkasanPinjaman<K extends { kind: string; saldo: number }>(daftar: K[]) {
  const urut = (a: PosisiPinjaman<K>, b: PosisiPinjaman<K>) => b.jumlah - a.jumlah;
  const lend = daftar.filter((k) => k.kind === "orang" && k.saldo > 0).map((k) => ({ kantong: k, jumlah: k.saldo })).sort(urut);
  const borrow = daftar
    .filter((k) => (k.kind === "orang" || k.kind === "kredit") && k.saldo < 0)
    .map((k) => ({ kantong: k, jumlah: -k.saldo }))
    .sort(urut);
  return {
    lend,
    borrow,
    lunas: daftar.filter((k) => k.kind === "orang" && k.saldo === 0),
    kartu: daftar.filter((k) => k.kind === "kredit"),
    lebihBayar: daftar.filter((k) => k.kind === "kredit" && k.saldo > 0).map((k) => ({ kantong: k, jumlah: k.saldo })).sort(urut),
    totalLend: lend.reduce((t, x) => t + x.jumlah, 0),
    totalBorrow: borrow.reduce((t, x) => t + x.jumlah, 0),
  };
}

export type ArahPinjaman = "beri" | "terima_bayar" | "pinjam" | "bayar";

/**
 * Arah uang untuk satu catatan pinjaman, sebagai pindah kantong:
 *  - beri (Lend)           : kantong uang → orang
 *  - terima_bayar          : orang → kantong uang
 *  - pinjam (Borrow)       : orang/kartu → kantong uang
 *  - bayar (bayar utang)   : kantong uang → orang/kartu
 */
export function arahPindah(arah: ArahPinjaman, uang: string, pihak: string): { dari: string; ke: string } {
  return arah === "beri" || arah === "bayar" ? { dari: uang, ke: pihak } : { dari: pihak, ke: uang };
}

/**
 * Bayar tagihan kartu: berapa nominalnya melebihi tagihan di aplikasi
 * (saldo kartu negatif). 0 = tidak lebih. Kartu tanpa tagihan: seluruhnya.
 */
export const kelebihanBayar = (saldoKartu: number, nominal: number) => Math.max(0, nominal - Math.max(0, -saldoKartu));

/** Keterangan pengeluaran "Catat selisihnya sebagai biaya kartu" (SPEC-perbaikan-temuan C1). */
export const KET_SELISIH_KARTU = "Selisih tagihan kartu";

/**
 * Jatuh tempo tagihan kartu berikutnya (hari ini atau sesudahnya) dari
 * tanggal tiap bulan (`jatuh_tempo_hari`, 1–31); bulan yang lebih pendek
 * mundur ke hari terakhirnya.
 */
export function jatuhTempoKartu(hari: number, hariIni: string): string {
  const ini = jatuhTempoKe(`${hariIni.slice(0, 7)}-${dua(hari)}`, 1);
  return ini >= hariIni ? ini : jatuhTempoKe(`${hariIni.slice(0, 7)}-${dua(hari)}`, 2);
}

/** Isian "Jatuh tempo tiap tanggal": kosong = tanpa; 1–31. */
export function bacaJatuhTempoHari(teks: string): { ok: true; nilai: number | null } | { ok: false; error: string } {
  const t = teks.trim();
  if (!t) return { ok: true, nilai: null };
  if (!/^\d{1,2}$/.test(t) || Number(t) < 1 || Number(t) > 31) return { ok: false, error: "Tanggalnya 1–31." };
  return { ok: true, nilai: Number(t) };
}

/**
 * Akibat menghapus kantong orang/kartu (SPEC-perbaikan-temuan C2), untuk
 * konfirmasi: transaksinya tetap, saldonya hilang dari Utang & Piutang,
 * rencana cicilan kehilangan kantong pembayar bawaannya.
 */
export function dampakHapusPihak(k: { name: string; kind: string; saldo: number }, transaksi: number, rencana = 0): string[] {
  const hasil: string[] = [];
  if (transaksi > 0) hasil.push(`${transaksi} transaksi dengan ${k.name} tetap tercatat, tanpa kantong ${k.name}.`);
  if (k.saldo !== 0) {
    const apa = k.kind === "kredit" ? (k.saldo < 0 ? "Tagihan" : "Kelebihan bayar") : k.saldo > 0 ? "Piutang" : "Utang";
    hasil.push(`${apa} ${fmtIDR(Math.abs(k.saldo))} ikut hilang dari Utang & Piutang.`);
  }
  if (rencana > 0) hasil.push(`${rencana} rencana cicilan kehilangan kantong pembayar bawaannya.`);
  return hasil;
}

export interface RingkasBeranda {
  totalLend: number;
  totalBorrow: number;
  orangLend: number;
  orangBorrow: number;
  /** Cicilan yang jatuh tempo sampai akhir bulan ini (termasuk yang telat) dan belum dibayar. */
  cicilanBulanIni: { jumlah: number; total: number };
  /** Jatuh tempo terdekat yang belum beres: pinjaman orang atau cicilan. */
  terdekat: { nama: string; tanggal: string; telat: boolean } | null;
  /** Ada apa pun untuk ditampilkan. */
  ada: boolean;
}

/** Ringkasan untuk kartu "Lend & Borrow" di Beranda. */
export function ringkasBeranda(
  kantong: { kind: string; saldo: number; name: string; jatuh_tempo?: string | null }[],
  cicilan: Pick<Cicilan, "id" | "nama" | "tenor" | "jatuh_tempo_awal" | "nominal">[],
  dibayar: Record<string, number[]>,
  hariIni: string,
): RingkasBeranda {
  const r = ringkasanPinjaman(kantong);
  const akhirBulan = jatuhTempoKe(`${hariIni.slice(0, 7)}-31`, 1);
  const tenggat: { nama: string; tanggal: string }[] = [];
  let jumlah = 0;
  let total = 0;

  for (const c of cicilan) {
    const st = statusCicilan(c, dibayar[c.id] ?? [], hariIni);
    if (!st.berikutnya) continue;
    tenggat.push({ nama: c.nama, tanggal: st.berikutnya.jatuhTempo });
    for (const a of jadwalCicilan(c, dibayar[c.id] ?? [])) {
      if (!a.dibayar && a.jatuhTempo <= akhirBulan) {
        jumlah++;
        total += Number(c.nominal);
      }
    }
  }
  for (const x of [...r.lend, ...r.borrow]) {
    if (x.kantong.jatuh_tempo) tenggat.push({ nama: x.kantong.name, tanggal: x.kantong.jatuh_tempo });
  }

  const terdekat = tenggat.sort((a, b) => a.tanggal.localeCompare(b.tanggal))[0] ?? null;
  return {
    totalLend: r.totalLend,
    totalBorrow: r.totalBorrow,
    orangLend: r.lend.length,
    orangBorrow: r.borrow.length,
    cicilanBulanIni: { jumlah, total },
    terdekat: terdekat ? { ...terdekat, telat: terdekat.tanggal < hariIni } : null,
    ada: r.lend.length + r.borrow.length + tenggat.length > 0,
  };
}

/**
 * Rencana cicilan yang dimaksud teks ("bayar cicilan spaylater" → AI menyebut
 * "Shopee PayLater"): cocok persis dengan nama barang atau penyedianya (tanpa
 * beda huruf/spasi). Dari yang cocok & belum lunas, yang jatuh tempo
 * berikutnya paling awal; beserta nomor cicilan yang dibayar. Null kalau tidak
 * ada yang cocok.
 */
export function pilihCicilan<R extends Pick<Cicilan, "id" | "nama" | "penyedia" | "tenor" | "jatuh_tempo_awal" | "nominal">>(
  sebutan: string,
  rencana: R[],
  dibayar: Record<string, number[]>,
  hariIni: string,
): { rencana: R; ke: number } | null {
  return kandidatCicilan(sebutan, rencana, dibayar, hariIni)[0] ?? null;
}

/**
 * Semua rencana cicilan berjalan yang cocok dengan sebutan, jatuh tempo terdekat dulu
 * (SPEC-kantong-sendiri D-2: beberapa → ditanya "Cicilan yang mana?").
 */
export function kandidatCicilan<R extends Pick<Cicilan, "id" | "nama" | "penyedia" | "tenor" | "jatuh_tempo_awal" | "nominal">>(
  sebutan: string,
  rencana: R[],
  dibayar: Record<string, number[]>,
  hariIni: string,
): { rencana: R; ke: number }[] {
  if (!normal(sebutan)) return [];
  // Dibakukan dua arah (SPEC-kantong-sendiri D-1): "SPayLater" = rencana berpenyedia "Shopee PayLater" dan sebaliknya.
  const cari = new Set([normal(sebutan), normal(bakukanPaylater(sebutan))]);
  return rencana
    // Gabungan nama + penyedia: model kadang menyalin format daftar di prompt ("Uji — Shopee PayLater").
    .filter((r) => [r.nama, r.penyedia, r.penyedia && bakukanPaylater(r.penyedia), r.penyedia && r.nama + r.penyedia].some((n) => n && cari.has(normal(n))))
    .map((r) => ({ r, berikutnya: statusCicilan(r, dibayar[r.id] ?? [], hariIni).berikutnya }))
    .filter((x) => x.berikutnya)
    .sort((a, b) => a.berikutnya!.jatuhTempo.localeCompare(b.berikutnya!.jatuhTempo))
    .map((x) => ({ rencana: x.r, ke: x.berikutnya!.ke }));
}

/**
 * Barang yang dibeli menurut ketikan ("beli sepatu 300rb pakai spaylater 3x"
 * → "Sepatu"): kata sesudah beli/checkout/order/pesan sampai nominal atau
 * di/ke/pakai/via. Null kalau polanya tidak ada (SPEC-paylater).
 */
export function barangKetikan(teks: string): string | null {
  const m = /\b(?:beli|checkout|order|pesan)\s+(.+?)(?=\s+(?:rp\.?\s*)?\d|\s+(?:di|ke|dari|pakai|pake|via)\b|$)/i.exec(teks);
  const barang = m?.[1].trim().split(/\s+/).slice(0, 4).join(" ");
  return barang ? (barang[0].toUpperCase() + barang.slice(1)).slice(0, 60) : null;
}

/**
 * Belanja paylater tanpa merchant: keterangan = barangnya, jadi nama rencana
 * cicilan. Model tidak selalu patuh pada prompt (mengosongkan, atau menyalin
 * seluruh ketikan), jadi diambil dari ketikan bila perlu.
 */
export function rapikanPaylater<E extends { paylater: InfoPaylater | null; merchant: string | null; description: string | null }>(e: E, teks: string): E {
  if (!e.paylater || e.merchant || (e.description && normal(e.description) !== normal(teks))) return e;
  return { ...e, description: barangKetikan(teks) };
}

/** Petunjuk bahwa ketikan memang bicara soal paylater/cicilan (nama penyedia, "paylater", "cicil", "angsur", "tenor", "3x"). */
const petunjukPaylater = (teks: string) => Boolean(penyediaPaylater(teks)) || /pay\s*later|cicil|angsur|tenor|\b\d{1,2}\s?x\b/i.test(teks);

/**
 * Pengaman halusinasi (SPEC-ketepatan-ai B5): model kadang mengarang paylater/cicilan atau menulis nama paylater
 * sebagai merchant padahal ketikannya tidak menyebutnya sama sekali ("JUS ANTARA ESB - QRIS 16500 shopeepay" →
 * merchant "Shopee PayLater" + pertanyaan cicilan). Hanya untuk teks ketikan: tanpa petunjuk paylater di ketikan,
 * `paylater` dan `cicilan` dibuang, dan `merchant`/`payment_method` yang berupa nama paylater dikosongkan.
 */
export function saringHalusinasiPaylater<E extends { paylater: InfoPaylater | null; cicilan: string | null; merchant: string | null; payment_method: string | null }>(e: E, teks: string): E {
  if (petunjukPaylater(teks)) return e;
  const namaPaylater = (x: string | null) => Boolean(penyediaPaylater(x));
  if (!e.paylater && !e.cicilan && !namaPaylater(e.merchant) && !namaPaylater(e.payment_method)) return e;
  return {
    ...e,
    paylater: null,
    cicilan: null,
    merchant: namaPaylater(e.merchant) ? null : e.merchant,
    payment_method: namaPaylater(e.payment_method) ? null : e.payment_method,
  };
}

const KATA_BAYAR = /\b(bayar|bayarin|membayar|lunasi|melunasi|pelunasan|tagihan)\b/i;
/** Yang disebut sesudah "dari/pakai/pake/via/lewat/dengan": sumber uang. */
const SESUDAH_SUMBER = /\b(?:dari|pakai|pake|via|lewat|dengan|dgn)\s+([^,.;]+)/gi;

/**
 * Bayar tagihan paylater (SPEC-ketepatan-ai B6): model kadang mengisi `payment_method` dengan nama paylater itu
 * sendiri ("bayar spaylater 150rb dari seabank" → "Shopee PayLater") dan melewatkan `cicilan`, sehingga uangnya
 * seolah keluar dari kantong PayLater dan pertanyaan cicilan tidak muncul. Hanya untuk ketikan yang jelas MEMBAYAR
 * tagihan paylater (kata bayar/lunasi/tagihan + nama penyedia, tanpa hasil `paylater` belanja): `cicilan` diisi nama
 * penyedia bila kosong, dan `payment_method` berupa nama paylater diganti kantong yang disebut sesudah "dari/pakai/…"
 * (bila ada di daftar kantong user) atau dikosongkan supaya aplikasi bertanya. Ketikan yang memakai paylater sebagai
 * sumber ("bayar listrik 100rb pakai spaylater") adalah belanja, tidak disentuh.
 */
export function perbaikiBayarPaylater<E extends { paylater: InfoPaylater | null; cicilan: string | null; payment_method: string | null }>(e: E, teks: string, kantong: string[] = []): E {
  const penyedia = penyediaPaylater(teks);
  // `paylater` yang hanya berisi nama penyedia (tanpa tenor, cicilan, jatuh tempo) bukan rencana cicilan: itu pelunasan
  // yang salah isi (gpt-oss-120b menjawab begitu untuk "bayar spaylater 150rb dari seabank").
  const hanyaNama = Boolean(e.paylater && e.paylater.tenor == null && e.paylater.per_cicilan == null && e.paylater.jatuh_tempo == null);
  if (!penyedia || (e.paylater && !hanyaNama) || !KATA_BAYAR.test(teks)) return e;
  const sumber = [...teks.matchAll(SESUDAH_SUMBER)].map((m) => m[1].trim());
  if (sumber.some((s) => penyediaPaylater(s.slice(0, 30)))) return e;
  const cicilan = e.cicilan ?? penyedia;
  let payment_method = e.payment_method;
  if (!payment_method || penyediaPaylater(payment_method)) {
    const ketemu = kantong
      .filter((n) => normal(n) && !penyediaPaylater(n) && sumber.some((s) => normal(s).includes(normal(n))))
      .sort((a, b) => b.length - a.length)[0];
    payment_method = ketemu ?? null;
  }
  return cicilan === e.cicilan && payment_method === e.payment_method && !hanyaNama ? e : { ...e, cicilan, payment_method, paylater: hanyaNama ? null : e.paylater };
}

/** Keterangan transaksi pembayaran cicilan: "Cicilan 2/3 · Shopee PayLater". */
export const keteranganCicilan = (r: Pick<Cicilan, "tenor" | "penyedia">, ke: number) =>
  `Cicilan ${ke}/${r.tenor}${r.penyedia ? ` · ${r.penyedia}` : ""}`;

/** Isian paylater yang terbaca dari struk/ketikan (SPEC-paylater). */
export interface InfoPaylater {
  penyedia: string;
  tenor: number | null;
  per_cicilan: number | null;
  /** "YYYY-MM-DD" */
  jatuh_tempo: string | null;
}

/**
 * Rencana cicilan dari belanja paylater. Per cicilan: yang tertera, atau
 * total dibagi rata (dibulatkan ke atas). Jatuh tempo pertama: yang tertera,
 * atau tanggal yang sama bulan depan.
 */
export function rencanaPaylater(
  belanja: { amount: number | string; merchant: string | null; description?: string | null; category: string; transaction_date: string },
  info: InfoPaylater & { tenor: number },
): Pick<Cicilan, "nama" | "penyedia" | "category" | "nominal" | "tenor" | "jatuh_tempo_awal"> {
  return {
    // Tanpa merchant ("beli sepatu 300rb kredivo"): ringkasan dari AI, baru nama penyedia.
    nama: (belanja.merchant || belanja.description || `Belanja ${info.penyedia}`).slice(0, 60),
    penyedia: info.penyedia,
    category: belanja.category,
    nominal: info.per_cicilan && info.per_cicilan > 0 ? info.per_cicilan : Math.ceil(Number(belanja.amount) / info.tenor),
    tenor: info.tenor,
    jatuh_tempo_awal: info.jatuh_tempo && info.jatuh_tempo >= belanja.transaction_date ? info.jatuh_tempo : jatuhTempoKe(belanja.transaction_date, 2),
  };
}

/** Bayar beberapa cicilan sekaligus: total dibagi rata, sisa pembulatan di cicilan terakhir. */
export function bagiRata(total: number, jumlah: number): number[] {
  const per = Math.floor(total / jumlah);
  return Array.from({ length: jumlah }, (_, i) => (i === jumlah - 1 ? total - per * (jumlah - 1) : per));
}

// ---------------------------------------------------------------------------
// Bayar tagihan gabungan (SPEC-paylater-gabungan): beberapa cicilan lintas rencana
// dari penyedia yang sama dalam satu pembayaran. Fungsi murni.
// ---------------------------------------------------------------------------

/** Satu cicilan yang belum dibayar, dari rencana mana pun milik satu penyedia. */
export interface TagihanCicilan {
  rencanaId: string;
  nama: string;
  ke: number;
  tenor: number;
  jatuhTempo: string;
  nominal: number;
}

export const kunciTagihan = (t: Pick<TagihanCicilan, "rencanaId" | "ke">) => `${t.rencanaId}:${t.ke}`;

/** Penyedia rencana yang dibakukan ("SPayLater" → "Shopee PayLater"); null bila rencana tanpa penyedia. */
export const penyediaRencana = (c: Pick<Cicilan, "penyedia">): string | null => (c.penyedia?.trim() ? bakukanPaylater(c.penyedia) : null);

/** Batas hari ke depan untuk cicilan yang ikut tercentang bawaan (K5) dan dicari kombinasinya di impor (G4). */
export const HARI_TAGIHAN = 30;
export const HARI_KOMBINASI = 45;
/** Kandidat kombinasi dibatasi supaya pencarian tetap kecil (2^12 himpunan bagian). */
export const MAKS_KANDIDAT_KOMBINASI = 12;

/**
 * Cicilan belum dibayar dari semua rencana `penyedia` (sebutan apa pun dibakukan dulu),
 * lintas rencana, urut jatuh tempo lalu nama lalu nomor cicilan.
 */
export function tagihanPenyedia(rencana: Cicilan[], dibayar: Record<string, number[]>, penyedia: string): TagihanCicilan[] {
  const kunci = normal(bakukanPaylater(penyedia));
  const hasil: TagihanCicilan[] = [];
  for (const c of rencana) {
    const p = penyediaRencana(c);
    if (!p || normal(p) !== kunci) continue;
    for (const a of jadwalCicilan(c, dibayar[c.id] ?? [])) {
      if (!a.dibayar) hasil.push({ rencanaId: c.id, nama: c.nama, ke: a.ke, tenor: c.tenor, jatuhTempo: a.jatuhTempo, nominal: Number(c.nominal) });
    }
  }
  return hasil.sort((x, y) => x.jatuhTempo.localeCompare(y.jatuhTempo) || x.nama.localeCompare(y.nama) || x.ke - y.ke);
}

/** Penyedia yang punya dua rencana atau lebih yang belum lunas: tombol "Bayar tagihan" (G1). */
export function penyediaBanyakRencana(rencana: Cicilan[], dibayar: Record<string, number[]>, hariIni: string): { penyedia: string; rencana: number; jatuhTempo: number }[] {
  const per = new Map<string, { penyedia: string; ids: Set<string> }>();
  for (const c of rencana) {
    const p = penyediaRencana(c);
    if (!p || statusCicilan(c, dibayar[c.id] ?? [], hariIni).lunas) continue;
    const g = per.get(normal(p)) ?? { penyedia: p, ids: new Set<string>() };
    g.ids.add(c.id);
    per.set(normal(p), g);
  }
  return [...per.values()]
    .filter((g) => g.ids.size >= 2)
    .map((g) => {
      const daftar = tagihanPenyedia(rencana, dibayar, g.penyedia);
      return { penyedia: g.penyedia, rencana: g.ids.size, jatuhTempo: bawaanTercentang(daftar, hariIni).reduce((n, t) => n + t.nominal, 0) };
    });
}

/** Yang tercentang bawaan (K5): menunggak, atau jatuh tempo dalam HARI_TAGIHAN hari. */
export function bawaanTercentang(daftar: TagihanCicilan[], hariIni: string): TagihanCicilan[] {
  const batas = geserHari(hariIni, HARI_TAGIHAN);
  return daftar.filter((t) => t.jatuhTempo <= batas);
}

/**
 * Kombinasi cicilan belum dibayar yang jumlahnya persis `total` (G4). Tiap rencana
 * dibayar berurutan: cicilan ke-3 tidak boleh dipilih tanpa ke-2, jadi pilihan per
 * rencana harus awalan dari daftar belum dibayarnya. Kandidat: `maks` terdekat jatuh
 * temponya. Deterministik; hasil kosong = tidak ada, lebih dari satu = ambigu.
 */
export function kombinasiCicilan(kandidat: TagihanCicilan[], total: number, maks = MAKS_KANDIDAT_KOMBINASI): TagihanCicilan[][] {
  const urut = [...kandidat].sort((x, y) => x.jatuhTempo.localeCompare(y.jatuhTempo) || x.rencanaId.localeCompare(y.rencanaId) || x.ke - y.ke).slice(0, maks);
  const awalan = new Map<string, number[]>();
  for (const t of urut) awalan.set(t.rencanaId, [...(awalan.get(t.rencanaId) ?? []), t.ke].sort((a, b) => a - b));
  const hasil: TagihanCicilan[][] = [];
  for (let mask = 1; mask < 1 << urut.length; mask++) {
    const pilih = urut.filter((_, i) => mask & (1 << i));
    if (Math.abs(pilih.reduce((n, t) => n + t.nominal, 0) - total) >= 0.005) continue;
    const perRencana = new Map<string, number[]>();
    for (const t of pilih) perRencana.set(t.rencanaId, [...(perRencana.get(t.rencanaId) ?? []), t.ke].sort((a, b) => a - b));
    const berurutan = [...perRencana].every(([id, kes]) => kes.every((ke, i) => ke === awalan.get(id)![i]));
    if (berurutan) hasil.push(pilih);
  }
  return hasil;
}

const bulat2 = (n: number) => Math.round(n * 100) / 100;

export type PembayaranGabungan =
  | { ok: true; baris: { rencanaId: string; ke: number; amount: number }[]; biaya: number }
  | { ok: false; error: string };

/**
 * Susun pembayaran gabungan dari cicilan yang dipilih dan total yang dibayar (K1).
 * Total lebih besar dari jumlah cicilan: selisihnya satu pengeluaran Biaya admin (`biaya`).
 * Total lebih kecil: nominal tiap cicilan dikecilkan sebanding, sisa pembulatan di cicilan terakhir.
 */
export function susunPembayaran(pilihan: TagihanCicilan[], total: number): PembayaranGabungan {
  if (!pilihan.length) return { ok: false, error: "Pilih cicilan yang dibayar dulu." };
  if (!(total > 0) || !Number.isFinite(total)) return { ok: false, error: "Nominalnya belum diisi." };
  const jumlah = pilihan.reduce((n, t) => n + t.nominal, 0);
  const selisih = bulat2(total - jumlah);
  if (selisih >= -0.005) {
    return { ok: true, baris: pilihan.map((t) => ({ rencanaId: t.rencanaId, ke: t.ke, amount: t.nominal })), biaya: selisih > 0.005 ? selisih : 0 };
  }
  const amount = pilihan.map((t) => Math.floor((t.nominal * total) / jumlah));
  amount[amount.length - 1] = bulat2(total - amount.slice(0, -1).reduce((n, a) => n + a, 0));
  if (amount.some((a) => !(a > 0))) return { ok: false, error: "Nominalnya terlalu kecil untuk cicilan yang dipilih." };
  return { ok: true, baris: pilihan.map((t, i) => ({ rencanaId: t.rencanaId, ke: t.ke, amount: amount[i] })), biaya: 0 };
}

// ---------------------------------------------------------------------------
// Strategi pelunasan (SPEC-pelunasan): Snowball / Avalanche
// ---------------------------------------------------------------------------

export type StrategiUtang = "snowball" | "avalanche";

export interface Utang {
  /** id kantong (orang/kartu) atau id rencana cicilan. */
  id: string;
  nama: string;
  jenis: "orang" | "kredit" | "cicilan";
  /** Yang masih harus dibayar. */
  jumlah: number;
  /** Bunga per bulan (%); null = belum diisi. */
  bunga: number | null;
}

const angkaAtauNull = (n: unknown) => (n === null || n === undefined || n === "" ? null : Number(n));

/**
 * Semua yang masih harus dibayar: orang bersaldo negatif, kartu kredit
 * bertagihan, dan sisa cicilan yang belum lunas. Piutang tidak ikut.
 */
export function daftarUtang(
  kantong: { id: string; name: string; kind: string; saldo: number; bunga_persen?: number | string | null }[],
  cicilan: Cicilan[],
  dibayar: Record<string, number[]>,
  hariIni: string,
): Utang[] {
  const dariKantong = ringkasanPinjaman(kantong).borrow.map(({ kantong: k, jumlah }) => ({
    id: k.id,
    nama: k.name,
    jenis: k.kind === "kredit" ? ("kredit" as const) : ("orang" as const),
    jumlah,
    bunga: angkaAtauNull(k.bunga_persen),
  }));
  const dariCicilan = cicilan.flatMap((c) => {
    const st = statusCicilan(c, dibayar[c.id] ?? [], hariIni);
    return st.lunas ? [] : [{ id: c.id, nama: c.nama, jenis: "cicilan" as const, jumlah: st.sisaNominal, bunga: angkaAtauNull(c.bunga_persen) }];
  });
  return [...dariKantong, ...dariCicilan];
}

/**
 * Urutan pelunasan. Snowball: saldo terkecil dulu (cepat ada yang lunas),
 * seri → bunga tertinggi. Avalanche: bunga tertinggi dulu (paling hemat
 * bunga), seri atau sama-sama tanpa bunga → saldo terkecil; bunga yang belum
 * diisi dihitung 0%.
 */
export function urutPelunasan(utang: Utang[], strategi: StrategiUtang): (Utang & { alasan: string | null })[] {
  const b = (u: Utang) => u.bunga ?? 0;
  const urut = [...utang].sort((x, y) => (strategi === "snowball" ? x.jumlah - y.jumlah || b(y) - b(x) : b(y) - b(x) || x.jumlah - y.jumlah));
  return urut.map((u, i) => ({
    ...u,
    alasan:
      strategi === "avalanche"
        ? u.bunga == null
          ? "bunga belum diisi"
          : `bunga ${u.bunga.toLocaleString("id-ID")}%/bln`
        : i === 0
          ? "sisa terkecil"
          : null,
  }));
}

/** Isian "Bunga per bulan (%)": kosong = tanpa bunga; 0–10, dua desimal, koma boleh. */
export function bacaBunga(teks: string): { ok: true; nilai: number | null } | { ok: false; error: string } {
  const t = teks.trim().replace(",", ".");
  if (!t) return { ok: true, nilai: null };
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t) || Number(t) > 10) return { ok: false, error: "Bunga per bulan 0–10%, mis. 1,75." };
  return { ok: true, nilai: Number(t) };
}
