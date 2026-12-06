/**
 * Kamus awalan merchant (SPEC-ketepatan-ai C1): nama yang jelas kategorinya
 * di Indonesia, supaya singkatan seperti "QRIS IDM TCJ7 BOSTON SQU" (Indomaret)
 * tidak ditebak "Makan". Diterapkan sesudah AI dan ingatan kategori, hanya
 * untuk pengeluaran, dan hanya bila kategorinya ADA di akun user. Fungsi
 * murni, diuji di scripts/uji-ketepatan.mts.
 */

interface Aturan {
  /** Dicocokkan dengan teks huruf besar tanpa tanda baca (kata utuh). */
  pola: RegExp;
  slug: string;
}

// Urutan penting: yang lebih spesifik dulu (ShopeeFood sebelum Shopee).
const ATURAN: Aturan[] = [
  { pola: /\b(SHOPEE ?FOOD|GO ?FOOD|GRAB ?FOOD)\b/, slug: "food" },
  { pola: /\b(SPBU|PERTAMINA|BP|SHELL)\b/, slug: "transport" },
  { pola: /\b(IDM|INDOMARET|INDOMRT|MIDI|ALFAMIDI|ALFAMART|AFM)\b/, slug: "groceries" },
  { pola: /\b(TOKEN PLN|PLN|INDIHOME|BYU|TELKOMSEL|XL AXIATA|PAKET DATA|PULSA)\b/, slug: "bills" },
  { pola: /\b(SPP|UKT|BIMBEL|KURSUS|UANG SEKOLAH|UANG KULIAH|UANG PANGKAL)\b/, slug: "education" },
  // Marketplace. "Shopee PayLater"/"SPayLater"/"ShopeePay" bukan belanja marketplace.
  { pola: /\b(SHOPEE|TOKOPEDIA|LAZADA|BUKALAPAK|BLIBLI)\b/, slug: "shopping" },
];

const BUKAN_MARKETPLACE = /PAY ?LATER|SPAYLATER|\bSHOPEE ?PAY\b/;

const bersihkan = (teks: string) =>
  teks
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Slug dari aturan kamus yang cocok untuk `teks`, tanpa memeriksa akun user; null bila tidak ada. */
export function slugDariKamus(teks: string | null | undefined): string | null {
  if (!teks) return null;
  const t = bersihkan(teks);
  if (!t) return null;
  for (const a of ATURAN) {
    if (!a.pola.test(t)) continue;
    if (a.slug === "shopping" && BUKAN_MARKETPLACE.test(t)) continue;
    // Aturan pertama yang cocok yang menentukan (urutan = kekhususan).
    return a.slug;
  }
  return null;
}

/**
 * Slug kategori pengeluaran dari kamus untuk `teks` (merchant + keterangan),
 * atau null bila tidak ada aturan yang cocok / kategorinya tidak ada di akun.
 */
export function kategoriDariKamus(teks: string | null | undefined, kategori: { type: string; slug: string }[]): string | null {
  const slug = slugDariKamus(teks);
  return slug && kategori.some((k) => k.type === "expense" && k.slug === slug) ? slug : null;
}
