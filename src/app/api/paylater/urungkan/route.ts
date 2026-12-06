import { NextRequest, NextResponse } from "next/server";
import { ambilUser, createSupabaseServerClient } from "@/lib/supabase/server";
import { dbErrorMessage } from "@/lib/errors";
import { UUID } from "@/lib/tanya";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Urungkan satu pembayaran PayLater gabungan (SPEC-paylater-gabungan G3): semua
 * barisnya dihapus lewat RPC `urungkan_pembayaran`, hanya bila belum diubah
 * sesudah `pada`. Body: { pembayaran_id, pada }.
 */
export async function POST(req: NextRequest) {
  const user = await ambilUser();
  if (!user) return NextResponse.json({ error: "Sesi kamu udah abis. Masuk lagi ya." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { pembayaran_id?: unknown; pada?: unknown } | null;
  const id = typeof body?.pembayaran_id === "string" && UUID.test(body.pembayaran_id) ? body.pembayaran_id : null;
  const pada = typeof body?.pada === "string" && !Number.isNaN(Date.parse(body.pada)) ? body.pada : null;
  if (!id || !pada) return NextResponse.json({ error: "Nggak ada yang bisa diurungkan." }, { status: 400 });

  const { data, error } = await (await createSupabaseServerClient()).rpc("urungkan_pembayaran", { p_id: id, p_sejak: pada });
  if (error) {
    if (error.code === "P0002") return NextResponse.json({ error: "Pembayarannya sudah tidak ada." }, { status: 404 });
    // 22023 = "sudah berubah" (bukan 40001: kode itu dicoba ulang oleh lapisan database sampai habis waktu).
    if (error.code === "22023") return NextResponse.json({ error: "Transaksinya sudah berubah, jadi nggak bisa diurungkan lagi." }, { status: 409 });
    return NextResponse.json({ error: dbErrorMessage(error) }, { status: 400 });
  }
  return NextResponse.json({ dihapus: Number(data ?? 0) });
}
