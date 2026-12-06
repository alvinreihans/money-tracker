import type { SupabaseClient } from "@supabase/supabase-js";
import { geserHari, isoLokal } from "@/lib/format";
import { LAINNYA } from "@/lib/kategori";

/**
 * Ingat kategori per merchant (SPEC-ingat-kategori): transaksi dari merchant
 * yang pernah dicatat menentukan kategori unggahan berikutnya, dan
 * membetulkan kategorinya bisa ikut membetulkan transaksi lama yang serupa.
 * Merchant tersimpan terenkripsi, jadi dicocokkan di sini setelah didekripsi
 * view — tidak ada daftar merchant polos yang disimpan.
 */

/** Nama merchant tanpa beda huruf besar-kecil, spasi, dan tanda baca. */
export const kunciMerchant = (nama: string | null | undefined) => (nama ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Nama terpotong ("WAITENJOY.CO…") tetap cocok, asal sisanya cukup panjang. */
const AWALAN_MIN = 6;
/** AI sering membuang kata seperti "Toko"/"Warung": "qwrtz" = "Toko Qwrtz", asal tidak terlalu pendek. */
const KATA_MIN = 5;

const kataMerchant = (nama: string | null | undefined) => (nama ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Salah baca OCR yang umum pada nama merchant: huruf O/I/l tertukar dengan angka 0/1 ("WAITENJOY.COM ROI"
 * tersimpan "RO1" atau "R01"). Dilipat ke satu bentuk hanya untuk membandingkan (SPEC-ketepatan-ai C3).
 */
export const lipatOcr = (kunci: string) => kunci.replace(/0/g, "o").replace(/[1l]/g, "i");

function cocokKunci(x: string, y: string, kataA: string[], kataB: string[]): boolean {
  if (x === y) return true;
  const [pendek, panjang] = x.length <= y.length ? [x, y] : [y, x];
  if (pendek.length >= AWALAN_MIN && panjang.startsWith(pendek)) return true;
  // Semua kata nama yang lebih pendek ada di nama yang lain.
  const [kp, kl] = x.length <= y.length ? [kataA, new Set(kataB)] : [kataB, new Set(kataA)];
  return pendek.length >= KATA_MIN && kp.every((k) => kl.has(k));
}

export function merchantSama(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = kunciMerchant(a);
  const y = kunciMerchant(b);
  if (!x || !y) return false;
  const kataA = kataMerchant(a);
  const kataB = kataMerchant(b);
  if (cocokKunci(x, y, kataA, kataB)) return true;
  // Pencocokan biasa gagal: coba lagi dengan nama yang dilipat untuk salah baca OCR (hanya bila ada yang berubah).
  const xo = lipatOcr(x);
  const yo = lipatOcr(y);
  if (xo === x && yo === y) return false;
  return cocokKunci(xo, yo, kataA.map(lipatOcr), kataB.map(lipatOcr));
}

/** Sebutan minimal 3 huruf: "mi" terlalu longgar untuk "semua merchant yang bernama …". */
const SEBUTAN_MIN = 3;

/**
 * Permintaan eksplisit user ("ubah semua merchant MIDI"; SPEC-ketepatan-ai A1):
 * tiap kata yang disebut harus menjadi awalan salah satu kata nama merchant,
 * tanpa beda huruf dan tanda baca. Lebih longgar daripada `merchantSama`
 * (yang untuk ingatan otomatis dan sengaja ketat): "MIDI" cocok dengan
 * "MIDI KOTA WISATA 2", tidak dengan "AMIDI".
 */
export function merchantMengandung(merchant: string | null | undefined, sebutan: string | null | undefined): boolean {
  const cari = kataMerchant(sebutan);
  if (cari.join("").length < SEBUTAN_MIN) return false;
  const kata = kataMerchant(merchant);
  return cari.every((c) => kata.some((k) => k.startsWith(c)));
}

export interface BarisIngat {
  merchant: string | null;
  category: string;
  kelompok?: string | null;
  type: string;
  /** Pembayaran cicilan: kategorinya ditentukan rencananya, bukan pilihan user. */
  cicilan_id?: string | null;
}

/**
 * Kategori dari transaksi terakhir merchant yang sama dengan jenis sama
 * (`baris` terurut dari yang terbaru). "Lainnya" tidak diingat: tidak memberi
 * informasi, jadi tebakan AI yang spesifik lebih baik. Pembayaran cicilan
 * juga bukan sumber ingatan, sama dengan cariSerupa.
 *
 * Yang terbaru menang, juga saat seri: itulah cara koreksi user ("waitenjoy
 * itu laundry") tidak terlupa. Aturan "seri = tidak diingat" sempat dicoba
 * (SPEC-ketepatan-ai C2) dan dibatalkan karena membuang koreksi satu-lawan-satu.
 */
export function ingatKategori(baris: BarisIngat[], merchant: string, type: string): { category: string; kelompok: string | null } | null {
  const d = ingatKategoriDetail(baris, merchant, type);
  return d ? { category: d.category, kelompok: d.kelompok } : null;
}

/**
 * Sama dengan `ingatKategori`, ditambah `persis`: nama merchant transaksi yang diingat sama persis
 * dengan `merchant` (tanpa beda huruf/spasi/tanda baca). False berarti cocoknya hanya lewat awalan
 * atau kata ("Shopee" untuk "ShopeeFood"). SPEC-ketepatan-ai K3b: ingatan yang tidak persis
 * dikalahkan kamus merchant.
 */
export function ingatKategoriDetail(baris: BarisIngat[], merchant: string, type: string): { category: string; kelompok: string | null; persis: boolean } | null {
  const t = baris.find((b) => b.type === type && !b.cicilan_id && b.category !== LAINNYA && merchantSama(b.merchant, merchant));
  return t ? { category: t.category, kelompok: t.kelompok ?? null, persis: lipatOcr(kunciMerchant(t.merchant)) === lipatOcr(kunciMerchant(merchant)) } : null;
}

// ponytail: 300 transaksi terakhir dalam setahun; naikkan atau pindahkan ke indeks bila merchant lama terlupa.
const BATAS_INGAT = 300;

/** Dipakai simpanTransaksi untuk hasil AI. */
export async function ambilIngatan(supabase: SupabaseClient, merchant: string, type: string) {
  const d = await ambilIngatanDetail(supabase, merchant, type);
  return d ? { category: d.category, kelompok: d.kelompok } : null;
}

/** `ambilIngatan` beserta penanda `persis` (lihat ingatKategoriDetail). */
export async function ambilIngatanDetail(supabase: SupabaseClient, merchant: string, type: string) {
  const { data } = await supabase
    .from("transactions")
    .select("merchant, category, kelompok, type, cicilan_id")
    .eq("type", type)
    .eq("status", "confirmed")
    .is("pecahan_dari", null)
    .is("induk_id", null)
    .is("cicilan_id", null)
    .gte("transaction_date", geserHari(isoLokal(new Date()), -365))
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(BATAS_INGAT);
  return ingatKategoriDetail((data ?? []) as BarisIngat[], merchant, type);
}

export interface BarisSerupa extends BarisIngat {
  id: string;
  amount: number | string;
  transaction_date: string;
  /** Untuk usulan Tanya AI (terapkan_usulan memeriksa updated_at). */
  status: string;
  kantong_id: string | null;
  kantong_tujuan_id: string | null;
  updated_at: string;
}

// ponytail: 2000 transaksi terbaru per jenis; cukup untuk membetulkan riwayat satu merchant.
const BATAS_SERUPA = 2000;

/**
 * Transaksi lain dari merchant yang sama (jenis sama), untuk ditawarkan ikut
 * dibetulkan. `sebutan`: nama disebut user sebagian ("MIDI"; SPEC-ketepatan-ai A1),
 * jadi nama yang diawali sebutan itu ikut. Bagian pecahan, ikutan, dan cicilan tidak ikut: kategorinya
 * sengaja berbeda atau ditentukan rencananya.
 */
export async function cariSerupa(
  supabase: SupabaseClient,
  merchant: string,
  type: string,
  opsi: { kecuali?: string | null; bukan?: string | null; sebutan?: boolean } = {},
): Promise<BarisSerupa[]> {
  const { data } = await supabase
    .from("transactions")
    .select("id, merchant, category, kelompok, type, amount, transaction_date, status, kantong_id, kantong_tujuan_id, updated_at")
    .eq("type", type)
    .eq("status", "confirmed")
    .is("pecahan_dari", null)
    .is("induk_id", null)
    .is("cicilan_id", null)
    .order("transaction_date", { ascending: false })
    .limit(BATAS_SERUPA);
  return ((data ?? []) as BarisSerupa[]).filter((b) => b.id !== opsi.kecuali && b.category !== opsi.bukan && (merchantSama(b.merchant, merchant) || (opsi.sebutan === true && merchantMengandung(b.merchant, merchant))));
}
