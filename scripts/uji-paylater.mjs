/**
 * Uji RPC bayar tagihan PayLater gabungan (SPEC-paylater-gabungan, migrasi
 * 20261206000000): simpan_pembayaran_gabungan dan urungkan_pembayaran, serta
 * regresi view/trigger tulis `transactions` yang ditulis ulang di migrasi itu.
 *
 * Lewat API Supabase sungguhan dengan dua akun sementara yang dihapus di akhir,
 * seperti aplikasi memakainya. Tidak menyentuh data akun lain.
 *
 * Pemakaian: npm run uji:paylater   (butuh .env.local dengan SUPABASE_SERVICE_ROLE_KEY)
 */
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");

const U = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(U, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const klien = () => createClient(U, ANON, { auth: { persistSession: false } });
const hariIni = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

let gagal = 0;
const cek = (nama, ok, info = "") => {
  console.log(`${ok ? "✓" : "✗"} ${nama}${!ok && info ? ` — ${info}` : ""}`);
  if (!ok) gagal++;
};
const akun = [];
async function buatAkun(email) {
  const { data, error } = await admin.auth.admin.createUser({ email, password: "Uji12345#", email_confirm: true, user_metadata: { onboarding_selesai: new Date().toISOString() } });
  if (error) throw error;
  akun.push(data.user.id);
  const sb = klien();
  const { error: e2 } = await sb.auth.signInWithPassword({ email, password: "Uji12345#" });
  if (e2) throw e2;
  return { id: data.user.id, sb };
}
const satu = async (q) => {
  const { data, error } = await q.select().single();
  if (error) throw new Error(error.message);
  return data;
};
const baris = (c, ke, amount, pid, extra = {}) => ({
  amount, category: "shopping", merchant: c.nama, description: `Cicilan ${ke}/${c.tenor} · Shopee PayLater`,
  transaction_date: hariIni, waktu: "12:00", kantong_id: c.kantong, cicilan_id: c.id, cicilan_ke: ke, pembayaran_id: pid, ...extra,
});
const isi = async (sb, pid) => (await sb.from("transactions").select("*").eq("pembayaran_id", pid)).data ?? [];

try {
  const A = await buatAkun("uji-paylater-a-sementara@example.com");
  const B = await buatAkun("uji-paylater-b-sementara@example.com");
  const anon = klien();

  const kantongA = await satu(A.sb.from("user_accounts").insert({ user_id: A.id, name: "SeaBank A", kind: "bank", emoji: "🏦", saldo_awal: 1_000_000, saldo_sejak: "2026-01-01T00:00:00+07:00" }));
  const mk = async (nama, nominal, tenor) => {
    const r = await satu(A.sb.from("cicilan").insert({ user_id: A.id, nama, penyedia: "Shopee PayLater", category: "shopping", nominal, tenor, jatuh_tempo_awal: hariIni }));
    return { id: r.id, nama, tenor, kantong: kantongA.id };
  };
  const sepatu = await mk("Sepatu A", 100_000, 3);
  const hp = await mk("HP A", 250_000, 2);
  const saldoA = async () => (await A.sb.rpc("saldo_kantong")).data?.find((k) => k.id === kantongA.id)?.saldo;
  const saldo0 = await saldoA();
  cek("Persiapan: kantong dan dua rencana cicilan milik A", Boolean(kantongA.id && sepatu.id && hp.id) && Number(saldo0) === 1_000_000, String(saldo0));

  // --- Bayar gabungan: dua cicilan + biaya, satu penanda.
  const P1 = randomUUID();
  const { data: ok1, error: e1 } = await A.sb.rpc("simpan_pembayaran_gabungan", {
    p_baris: [baris(sepatu, 1, 100_000, P1), baris(hp, 1, 250_000, P1), { amount: 2500, category: "fees", merchant: "Shopee PayLater", description: "Biaya tagihan Shopee PayLater", transaction_date: hariIni, waktu: "12:00", kantong_id: kantongA.id, cicilan_id: null, cicilan_ke: null, pembayaran_id: P1 }],
  });
  cek("simpan_pembayaran_gabungan: tiga baris tersimpan, hasilnya memuat jumlah, pada, pembayaran_id", !e1 && ok1?.jumlah === 3 && ok1?.pembayaran_id === P1 && Boolean(ok1?.pada), JSON.stringify({ e1: e1?.message, ok1 }));
  const rows1 = await isi(A.sb, P1);
  cek("Barisnya ada di view dengan penanda sama, terenkripsi-terbaca (merchant & keterangan), status confirmed", rows1.length === 3 && rows1.every((r) => r.status === "confirmed" && r.type === "expense" && r.pembayaran_id === P1) && rows1.some((r) => r.merchant === "Sepatu A" && r.description === "Cicilan 1/3 · Shopee PayLater"), JSON.stringify(rows1.map((r) => [r.merchant, r.amount, r.status])));
  cek("Nominal & nomor cicilan benar", rows1.filter((r) => r.cicilan_id).map((r) => `${r.cicilan_ke}:${Number(r.amount)}`).sort().join() === "1:100000,1:250000" && Number(rows1.find((r) => !r.cicilan_id)?.amount) === 2500);
  cek("Saldo kantong turun sebesar total (352.500)", Number(await saldoA()) === 1_000_000 - 352_500, String(await saldoA()));

  // --- Penolakan: tidak ada yang berubah (atomik).
  const hitung = async () => (await A.sb.from("transactions").select("id", { count: "exact", head: true })).count;
  const n1 = await hitung();
  const P2 = randomUUID();
  const { error: eDobel } = await A.sb.rpc("simpan_pembayaran_gabungan", { p_baris: [baris(sepatu, 2, 100_000, P2), baris(hp, 1, 250_000, P2)] });
  cek("Cicilan yang sudah dibayar ditolak (23505)", eDobel?.code === "23505", JSON.stringify(eDobel));
  cek("Atomik: cicilan sah di baris pertama (Sepatu ke-2) ikut batal", (await isi(A.sb, P2)).length === 0 && (await hitung()) === n1);
  for (const [nama, p, kode] of [
    ["nominal 0", [baris(sepatu, 2, 0, P2)], "22023"],
    ["daftar kosong", [], "22023"],
    ["bukan array", { a: 1 }, "22023"],
    ["lebih dari 60 baris", Array.from({ length: 61 }, () => baris(sepatu, 2, 1, P2)), "22023"],
    ["penanda berbeda dalam satu pembayaran", [baris(sepatu, 2, 100_000, P2), baris(hp, 2, 250_000, randomUUID())], "22023"],
    ["tanpa penanda", [{ ...baris(sepatu, 2, 100_000, P2), pembayaran_id: null }], "22023"],
    ["cicilan_ke 0", [baris(sepatu, 0, 100_000, P2)], "23505"],
    ["rencana cicilan tidak ada", [baris({ ...sepatu, id: randomUUID() }, 2, 100_000, P2)], "P0002"],
  ]) {
    const { error } = await A.sb.rpc("simpan_pembayaran_gabungan", { p_baris: p });
    cek(`Ditolak: ${nama}`, error?.code === kode, JSON.stringify(error));
  }
  cek("Tidak ada baris yang bocor dari semua penolakan", (await hitung()) === n1);

  // --- Isolasi: B dan anon tidak bisa memakai data A.
  const PB = randomUUID();
  const { error: eB1 } = await B.sb.rpc("simpan_pembayaran_gabungan", { p_baris: [baris(sepatu, 2, 100_000, PB)] });
  cek("B tidak bisa membayar rencana cicilan A (P0002)", eB1?.code === "P0002", JSON.stringify(eB1));
  const { error: eB2 } = await B.sb.rpc("simpan_pembayaran_gabungan", { p_baris: [{ amount: 5000, category: "fees", merchant: "x", description: "x", transaction_date: hariIni, kantong_id: kantongA.id, cicilan_id: null, cicilan_ke: null, pembayaran_id: PB }] });
  cek("B tidak bisa mencatat ke kantong A lewat RPC (rujukan akun lain ditolak)", Boolean(eB2), JSON.stringify(eB2));
  const { error: eAnon } = await anon.rpc("simpan_pembayaran_gabungan", { p_baris: [baris(sepatu, 2, 100_000, PB)] });
  cek("Anon tidak bisa memanggil simpan_pembayaran_gabungan", Boolean(eAnon), JSON.stringify(eAnon));
  cek("B tidak melihat baris pembayaran A", (await isi(B.sb, P1)).length === 0);
  const { error: eBu } = await B.sb.rpc("urungkan_pembayaran", { p_id: P1, p_sejak: new Date().toISOString() });
  cek("B tidak bisa mengurungkan pembayaran A (P0002)", eBu?.code === "P0002", JSON.stringify(eBu));
  const { error: eAu } = await anon.rpc("urungkan_pembayaran", { p_id: P1, p_sejak: new Date().toISOString() });
  cek("Anon tidak bisa mengurungkan pembayaran A", Boolean(eAu), JSON.stringify(eAu));
  cek("Pembayaran A utuh sesudah percobaan B & anon", (await isi(A.sb, P1)).length === 3 && (await hitung()) === n1);

  // --- Urungkan: menolak bila ada baris yang diubah sesudahnya; berhasil bila tidak.
  const { error: eUbah } = await A.sb.from("transactions").update({ description: "diubah user" }).eq("pembayaran_id", P1).eq("cicilan_ke", 1).eq("merchant", "Sepatu A");
  await new Promise((r) => setTimeout(r, 1200));
  const { error: eTolak } = await A.sb.rpc("urungkan_pembayaran", { p_id: P1, p_sejak: ok1.pada });
  cek("urungkan_pembayaran: baris sudah diubah sesudah pembayaran → ditolak (22023), tidak ada yang terhapus", !eUbah && eTolak?.code === "22023" && (await isi(A.sb, P1)).length === 3, JSON.stringify({ eUbah, eTolak }));
  const { data: hapus1, error: eHapus } = await A.sb.rpc("urungkan_pembayaran", { p_id: P1, p_sejak: new Date().toISOString() });
  cek("urungkan_pembayaran dengan batas sesudah perubahan: semua baris terhapus", !eHapus && hapus1 === 3 && (await isi(A.sb, P1)).length === 0 && (await hitung()) === n1 - 3, JSON.stringify({ eHapus, hapus1 }));
  cek("Saldo kembali seperti semula", Number(await saldoA()) === 1_000_000, String(await saldoA()));
  const { error: eLagi } = await A.sb.rpc("urungkan_pembayaran", { p_id: P1, p_sejak: new Date().toISOString() });
  cek("Urungkan dua kali ditolak (P0002)", eLagi?.code === "P0002", JSON.stringify(eLagi));

  // --- Cicilan kembali bisa dibayar, lalu urungkan bersih tanpa perubahan.
  const P3 = randomUUID();
  const { data: ok3, error: e3 } = await A.sb.rpc("simpan_pembayaran_gabungan", { p_baris: [baris(sepatu, 1, 100_000, P3), baris(sepatu, 2, 100_000, P3)] });
  cek("Sesudah diurungkan, cicilan bisa dibayar lagi (dua cicilan satu rencana)", !e3 && ok3?.jumlah === 2, JSON.stringify({ e3, ok3 }));
  const { data: hapus3 } = await A.sb.rpc("urungkan_pembayaran", { p_id: P3, p_sejak: ok3.pada });
  cek("Urungkan tanpa perubahan memakai `pada` dari hasil simpan", hapus3 === 2 && (await isi(A.sb, P3)).length === 0, String(hapus3));

  // --- Regresi view & trigger tulis (ditulis ulang di migrasi): insert/ubah/hapus biasa.
  const biasa = await satu(A.sb.from("transactions").insert({ user_id: A.id, amount: 12_345, type: "expense", category: "food", merchant: "Warung Uji", description: "Catatan uji", transaction_date: hariIni, kantong_id: kantongA.id, status: "confirmed", source: "text" }));
  cek("Transaksi biasa: tersimpan, merchant & keterangan terbaca, pembayaran_id kosong", biasa.merchant === "Warung Uji" && biasa.description === "Catatan uji" && biasa.pembayaran_id === null, JSON.stringify(biasa));
  const { data: diubah } = await A.sb.from("transactions").update({ description: "Catatan baru", amount: 20_000 }).eq("id", biasa.id).select().single();
  cek("Transaksi biasa: ubah keterangan & nominal", diubah?.description === "Catatan baru" && Number(diubah?.amount) === 20_000 && diubah?.merchant === "Warung Uji");
  const { error: eDel } = await A.sb.from("transactions").delete().eq("id", biasa.id);
  cek("Transaksi biasa: hapus", !eDel && (await A.sb.from("transactions").select("id").eq("id", biasa.id)).data?.length === 0);
  const { error: eRuj } = await B.sb.from("transactions").insert({ user_id: B.id, amount: 1, type: "expense", category: "food", transaction_date: hariIni, kantong_id: kantongA.id, status: "confirmed", source: "text" });
  cek("Rujukan ke kantong akun lain tetap ditolak oleh trigger tulis yang baru", Boolean(eRuj), JSON.stringify(eRuj));
} catch (e) {
  gagal++;
  console.log("✗ GAGAL:", e.message);
} finally {
  for (const id of akun) await admin.auth.admin.deleteUser(id);
  console.log(`\n${gagal ? `${gagal} cek gagal` : "✓ paylater gabungan: simpan atomik, penolakan, isolasi antar akun, urungkan, regresi view & trigger tulis"} · akun uji dihapus`);
  process.exit(gagal ? 1 : 0);
}
