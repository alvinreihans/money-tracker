import { tanggalSah, UUID } from "@/lib/tanya";
import { jadwalCicilan, keteranganCicilan, kunciTagihan, penyediaRencana, susunPembayaran, type Cicilan, type TagihanCicilan } from "@/lib/pinjaman";

/**
 * Susun baris untuk RPC `simpan_pembayaran_gabungan` (SPEC-paylater-gabungan G2).
 * Fungsi murni: semua pemeriksaan yang bisa dilakukan tanpa database ada di sini,
 * database (RPC) memeriksa ulang kepemilikan dan cicilan yang sudah dibayar.
 */

export interface PilihanCicilan {
  cicilan_id: string;
  cicilan_ke: number;
}

export interface BarisPembayaran {
  amount: number;
  category: string;
  merchant: string;
  description: string;
  transaction_date: string;
  waktu: string | null;
  kantong_id: string;
  cicilan_id: string | null;
  cicilan_ke: number | null;
  pembayaran_id: string;
}

export interface MasukanPembayaran {
  rencana: Cicilan[];
  /** Nomor cicilan yang sudah dibayar per rencana (status confirmed). */
  dibayar: Record<string, number[]>;
  pilihan: unknown;
  total: unknown;
  kantongId: unknown;
  tanggal: unknown;
  waktu: string | null;
  /** Slug kategori pengeluaran milik user. */
  kategori: ReadonlySet<string>;
  /** Hanya untuk uji: pembuat penanda pembayaran. */
  idBaru?: () => string;
}

export type HasilSusun = { ok: true; baris: BarisPembayaran[]; pembayaranId: string; jumlahCicilan: number; biaya: number; penyedia: string } | { ok: false; error: string };

export const MAKS_PILIHAN = 24;

export function susunBarisPembayaran(m: MasukanPembayaran): HasilSusun {
  const gagal = (error: string): HasilSusun => ({ ok: false, error });
  if (!Array.isArray(m.pilihan) || m.pilihan.length === 0) return gagal("Pilih cicilan yang dibayar dulu.");
  if (m.pilihan.length > MAKS_PILIHAN) return gagal(`Maksimal ${MAKS_PILIHAN} cicilan sekali bayar.`);
  if (typeof m.kantongId !== "string" || !UUID.test(m.kantongId)) return gagal("Pilih kantongnya dulu.");
  if (!tanggalSah(m.tanggal)) return gagal("Tanggal bayarnya nggak valid.");
  const total = typeof m.total === "number" ? m.total : Number(m.total);
  if (!(total > 0) || !Number.isFinite(total)) return gagal("Nominalnya belum diisi.");

  const terpilih: TagihanCicilan[] = [];
  const dilihat = new Set<string>();
  let penyedia: string | null = null;
  for (const p of m.pilihan as Partial<PilihanCicilan>[]) {
    const id = typeof p?.cicilan_id === "string" && UUID.test(p.cicilan_id) ? p.cicilan_id : null;
    const ke = Number.isInteger(p?.cicilan_ke) ? (p!.cicilan_ke as number) : null;
    const r = id ? m.rencana.find((c) => c.id === id) : undefined;
    if (!r || ke == null) return gagal("Ada cicilan yang nggak ditemukan. Muat ulang halamannya.");
    if (ke < 1 || ke > r.tenor) return gagal(`Cicilan ke-${ke} ${r.nama} nggak ada di jadwalnya.`);
    if ((m.dibayar[r.id] ?? []).includes(ke)) return gagal(`Cicilan ke-${ke} ${r.nama} sudah dibayar.`);
    const sebut = penyediaRencana(r);
    if (!sebut) return gagal(`Rencana ${r.nama} tidak punya penyedia, jadi dibayar sendiri-sendiri.`);
    if (penyedia && penyedia.toLowerCase() !== sebut.toLowerCase()) return gagal("Satu pembayaran hanya untuk satu penyedia PayLater.");
    penyedia = sebut;
    const kunci = kunciTagihan({ rencanaId: r.id, ke });
    if (dilihat.has(kunci)) return gagal("Ada cicilan yang terpilih dua kali.");
    dilihat.add(kunci);
    const jadwal = jadwalCicilan(r, m.dibayar[r.id] ?? []).find((a) => a.ke === ke)!;
    terpilih.push({ rencanaId: r.id, nama: r.nama, ke, tenor: r.tenor, jatuhTempo: jadwal.jatuhTempo, nominal: Number(r.nominal) });
  }
  // Berurutan per rencana: ke-3 tidak boleh dibayar sebelum ke-2 (jadwal cicilan dihitung dari nomor yang dibayar).
  for (const r of m.rencana) {
    const kes = terpilih.filter((t) => t.rencanaId === r.id).map((t) => t.ke).sort((a, b) => a - b);
    const belum = jadwalCicilan(r, m.dibayar[r.id] ?? []).filter((a) => !a.dibayar).map((a) => a.ke);
    if (kes.some((ke, i) => ke !== belum[i])) return gagal(`Cicilan ${r.nama} harus dibayar berurutan, mulai dari yang paling awal.`);
  }

  const susun = susunPembayaran(terpilih, total);
  if (!susun.ok) return gagal(susun.error);

  const pembayaranId = (m.idBaru ?? (() => crypto.randomUUID()))();
  const kategoriDari = (slug: string) => (m.kategori.has(slug) ? slug : "other");
  const baris: BarisPembayaran[] = susun.baris.map((b) => {
    const r = m.rencana.find((c) => c.id === b.rencanaId)!;
    return {
      amount: b.amount,
      category: kategoriDari(r.category),
      merchant: r.nama,
      description: keteranganCicilan(r, b.ke),
      transaction_date: m.tanggal as string,
      waktu: m.waktu,
      kantong_id: m.kantongId as string,
      cicilan_id: r.id,
      cicilan_ke: b.ke,
      pembayaran_id: pembayaranId,
    };
  });
  if (susun.biaya > 0) {
    baris.push({
      amount: susun.biaya,
      category: kategoriDari("fees"),
      merchant: penyedia!,
      description: `Biaya tagihan ${penyedia}`,
      transaction_date: m.tanggal as string,
      waktu: m.waktu,
      kantong_id: m.kantongId as string,
      cicilan_id: null,
      cicilan_ke: null,
      pembayaran_id: pembayaranId,
    });
  }
  return { ok: true, baris, pembayaranId, jumlahCicilan: terpilih.length, biaya: susun.biaya, penyedia: penyedia! };
}
