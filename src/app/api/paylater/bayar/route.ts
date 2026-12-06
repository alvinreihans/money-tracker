import { NextRequest, NextResponse } from "next/server";
import { ambilUser, createSupabaseServerClient } from "@/lib/supabase/server";
import { ambilKategori } from "@/lib/kategori-server";
import { dbErrorMessage } from "@/lib/errors";
import { kantongSumber, type Cicilan } from "@/lib/pinjaman";
import { susunBarisPembayaran } from "@/lib/paylater-gabungan";
import { UUID } from "@/lib/tanya";
import { jamTransaksi } from "@/lib/waktu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Kode galat RPC yang pesannya memang ditulis untuk pengguna (migrasi 20261206000000). */
const KODE_PESAN = new Set(["22023", "P0002", "23505"]);

/**
 * Bayar tagihan PayLater gabungan (SPEC-paylater-gabungan G1–G2): beberapa cicilan
 * lintas rencana dari satu penyedia, satu kantong, satu tanggal. Disimpan atomik
 * lewat RPC `simpan_pembayaran_gabungan`. Body: { kantong_id, tanggal, total,
 * pilihan: [{ cicilan_id, cicilan_ke }] }.
 */
export async function POST(req: NextRequest) {
  const user = await ambilUser();
  if (!user) return NextResponse.json({ error: "Sesi kamu udah abis. Masuk lagi ya." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { kantong_id?: unknown; tanggal?: unknown; total?: unknown; pilihan?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isiannya nggak kebaca." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const ids = [
    ...new Set(
      (Array.isArray(body.pilihan) ? body.pilihan : [])
        .map((p) => (p as { cicilan_id?: unknown })?.cicilan_id)
        .filter((x): x is string => typeof x === "string" && UUID.test(x)),
    ),
  ];
  if (!ids.length) return NextResponse.json({ error: "Pilih cicilan yang dibayar dulu." }, { status: 400 });

  const [{ data: rencana }, { data: bayar }, { data: kantong }, kategori] = await Promise.all([
    supabase.from("cicilan").select("*").in("id", ids),
    supabase.from("transactions").select("cicilan_id, cicilan_ke").in("cicilan_id", ids).eq("status", "confirmed"),
    typeof body.kantong_id === "string" && UUID.test(body.kantong_id)
      ? supabase.from("user_accounts").select("id, kind, macam_simpanan").eq("id", body.kantong_id).maybeSingle()
      : Promise.resolve({ data: null }),
    ambilKategori(supabase),
  ]);
  const k = kantong as { kind: string; macam_simpanan: string | null } | null;
  if (!k || !(kantongSumber(k) || k.kind === "kredit")) return NextResponse.json({ error: "Kantong itu nggak bisa dipakai buat bayar. Pilih yang lain." }, { status: 400 });

  const dibayar: Record<string, number[]> = {};
  for (const b of (bayar ?? []) as { cicilan_id: string; cicilan_ke: number | null }[]) if (b.cicilan_ke) (dibayar[b.cicilan_id] ??= []).push(b.cicilan_ke);

  const tanggal = typeof body.tanggal === "string" ? body.tanggal : "";
  const susun = susunBarisPembayaran({
    rencana: (rencana ?? []) as Cicilan[],
    dibayar,
    pilihan: body.pilihan,
    total: body.total,
    kantongId: body.kantong_id,
    tanggal,
    // Tanpa jam (seperti bayar cicilan lewat catat manual): hari ini = sekarang.
    waktu: tanggal ? jamTransaksi({ time: null, hint: null }, tanggal).waktu : null,
    kategori: new Set(kategori.filter((c) => c.type === "expense").map((c) => c.slug)),
  });
  if (!susun.ok) return NextResponse.json({ error: susun.error }, { status: 400 });

  const { data, error } = await supabase.rpc("simpan_pembayaran_gabungan", { p_baris: susun.baris });
  if (error) {
    const pesan = KODE_PESAN.has(error.code ?? "") && error.message ? error.message : dbErrorMessage(error);
    return NextResponse.json({ error: pesan }, { status: error.code === "23505" ? 409 : 400 });
  }
  const hasil = (data ?? {}) as { jumlah?: number; pada?: string; pembayaran_id?: string };
  return NextResponse.json({ pembayaran_id: hasil.pembayaran_id ?? susun.pembayaranId, jumlah: hasil.jumlah ?? susun.baris.length, pada: hasil.pada, cicilan: susun.jumlahCicilan, biaya: susun.biaya, penyedia: susun.penyedia }, { status: 201 });
}
