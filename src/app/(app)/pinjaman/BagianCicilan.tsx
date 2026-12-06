"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CalendarClock, CalendarDays, Check, ListChecks, NotebookPen, Package, Percent, Shapes, Store, Trash2, Wallet } from "lucide-react";
import { useCatat, useKategori } from "@/components/Catat";
import { tandaKategori } from "@/components/kategori";
import { BarisPilih, Field, GalatForm, InputNominal, Konfirmasi, Lembar, Pesan, Pilih, Segmen, Spinner, useGalat } from "@/components/oneui";
import s from "@/components/ui.module.css";
import { dbErrorMessage } from "@/lib/errors";
import { fmtIDR, fmtTanggal, fmtTanggalPendek, isianNominal, isoLokal } from "@/lib/format";
import { emojiKantong, type Kantong } from "@/lib/kantong";
import { labelKantong } from "@/lib/simpanan";
import { kategoriJenis, LAINNYA } from "@/lib/kategori";
import {
  bacaBunga,
  bagiRata,
  bawaanTercentang,
  jadwalCicilan,
  kantongSumber,
  keteranganCicilan,
  kunciTagihan,
  penyediaBanyakRencana,
  statusCicilan,
  susunPembayaran,
  tagihanPenyedia,
  type Angsuran,
  type Cicilan,
  type TagihanCicilan,
} from "@/lib/pinjaman";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { AturBunga, type SasaranBunga } from "./BagianStrategi";

type KantongSaldo = Kantong & { saldo: number };

const SARAN_PENYEDIA = ["Shopee PayLater", "GoPayLater", "Kredivo", "Akulaku", "Atome"];

/**
 * Cicilan (paylater & cicilan kartu kredit). Belanjanya tidak dihitung
 * pengeluaran; tiap cicilan yang dibayar menjadi pengeluaran biasa dengan
 * kategori rencananya (keputusan di docs/specs/SPEC-lend-borrow.md).
 */
export default function BagianCicilan({
  userId,
  hariIni,
  cicilan,
  dibayar,
  kantong,
  baru,
  onTutupBaru,
}: {
  userId: string;
  hariIni: string;
  cicilan: Cicilan[];
  dibayar: Record<string, number[]>;
  kantong: KantongSaldo[];
  /** Form rencana baru terbuka (dipicu pintasan "Cicilan" di atas). */
  baru: boolean;
  onTutupBaru: () => void;
}) {
  const router = useRouter();
  const [aksi, setAksi] = useState<Cicilan | null>(null);
  // Bayar: rencananya & berapa cicilan sekaligus yang dipilih di awal.
  const [bayar, setBayar] = useState<{ rencana: Cicilan; jumlah: number } | null>(null);
  // Bayar tagihan gabungan (SPEC-paylater-gabungan): nama penyedia yang sedang dibayar.
  const [gabung, setGabung] = useState<string | null>(null);
  const [jadwal, setJadwal] = useState<Cicilan | null>(null);
  const [hapus, setHapus] = useState<Cicilan | null>(null);
  const [bunga, setBunga] = useState<SasaranBunga | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pembayar: kantong uang dan kartu kredit (untuk cicilan kartu).
  // Tanpa tujuan tabungan: uang tujuan dipakai lewat "Pakai" (SPEC-perbaikan-temuan C6).
  const pembayar = kantong.filter((k) => kantongSumber(k) || k.kind === "kredit");

  async function hapusRencana() {
    if (!hapus) return;
    setLoading(true);
    const { error: err } = await createSupabaseBrowserClient().from("cicilan").delete().eq("id", hapus.id);
    setLoading(false);
    if (err) return setError(dbErrorMessage(err));
    setHapus(null);
    router.refresh();
  }

  const aktif = cicilan.filter((c) => !statusCicilan(c, dibayar[c.id] ?? [], hariIni).lunas);
  const lunas = cicilan.filter((c) => statusCicilan(c, dibayar[c.id] ?? [], hariIni).lunas);

  const baris = (c: Cicilan) => {
    const st = statusCicilan(c, dibayar[c.id] ?? [], hariIni);
    return (
      <button key={c.id} type="button" className={`${s.baris} ${s.tekan}`} onClick={() => setAksi(c)}>
        <span className={s.barisIkon} style={{ background: "color-mix(in srgb, #3e91ff 18%, transparent)", color: "#3e91ff" }} aria-hidden>
          <CalendarClock size={20} />
        </span>
        <span className={s.barisTeks}>
          <span className={s.barisJudul}>{c.nama}</span>
          <span className={`${s.redup} ${st.telat ? s.bahaya : ""}`}>
            {st.lunas
              ? `Lunas · ${c.tenor}× ${c.penyedia ?? ""}`.trim()
              : `${st.terbayar}/${c.tenor} · ${st.telat ? "telat sejak" : "berikutnya"} ${fmtTanggalPendek(st.berikutnya!.jatuhTempo)}`}
          </span>
        </span>
        <span className={s.nominal}>{fmtIDR(Number(c.nominal))}</span>
      </button>
    );
  };

  return (
    <>
      {aktif.length > 0 && (
        <>
          <h2 className={s.subheader}>
            Cicilan · sisa {fmtIDR(aktif.reduce((t, c) => t + statusCicilan(c, dibayar[c.id] ?? [], hariIni).sisaNominal, 0))}
          </h2>
          {penyediaBanyakRencana(cicilan, dibayar, hariIni).map((g) => (
            <div key={g.penyedia} className={s.blok}>
              <button type="button" className={`${s.baris} ${s.tekan}`} onClick={() => setGabung(g.penyedia)}>
                <span className={s.barisIkon} style={{ background: "color-mix(in srgb, #3e91ff 18%, transparent)", color: "#3e91ff" }} aria-hidden>
                  <Banknote size={20} />
                </span>
                <span className={s.barisTeks}>
                  <span className={s.barisJudul}>Bayar tagihan {g.penyedia}</span>
                  <span className={s.redup}>
                    {g.rencana} rencana · {g.jatuhTempo > 0 ? `${fmtIDR(g.jatuhTempo)} jatuh tempo ≤ 30 hari` : "pilih cicilannya"}
                  </span>
                </span>
              </button>
            </div>
          ))}
          <div className={s.blok}>{aktif.map(baris)}</div>
        </>
      )}
      {lunas.length > 0 && (
        <>
          <h2 className={s.subheader}>Cicilan lunas</h2>
          <div className={s.blok}>{lunas.map(baris)}</div>
        </>
      )}

      {bunga && <AturBunga sasaran={bunga} onClose={() => setBunga(null)} />}

      {aksi && (
        <Lembar judul={aksi.nama} daftar onClose={() => setAksi(null)}>
          {(() => {
            const st = statusCicilan(aksi, dibayar[aksi.id] ?? [], hariIni);
            const pilihan = [
              ...(st.berikutnya
                ? [{ label: `Bayar cicilan ke-${st.berikutnya.ke} · ${fmtIDR(Number(aksi.nominal))}`, ikon: Banknote, jalan: () => setBayar({ rencana: aksi, jumlah: 1 }) }]
                : []),
              // Seperti di aplikasi paylater: sisa cicilan boleh dilunasi sekaligus.
              ...(st.sisa > 1
                ? [{ label: `Lunasi ${st.sisa} cicilan sisa · ${fmtIDR(st.sisaNominal)}`, ikon: Check, jalan: () => setBayar({ rencana: aksi, jumlah: st.sisa }) }]
                : []),
              { label: "Lihat jadwal", ikon: ListChecks, jalan: () => setJadwal(aksi) },
              // SPEC-pelunasan: juga untuk rencana dari belanja paylater.
              ...(!st.lunas
                ? [{ label: "Atur bunga", ikon: Percent, jalan: () => setBunga({ tabel: "cicilan", id: aksi.id, nama: aksi.nama, bunga: aksi.bunga_persen == null ? null : Number(aksi.bunga_persen) }) }]
                : []),
              { label: "Hapus rencana", ikon: Trash2, jalan: () => setHapus(aksi) },
            ];
            return pilihan.map(({ label, ikon: Ikon, jalan }) => (
              <button
                key={label}
                type="button"
                className={s.baris}
                onClick={() => {
                  setAksi(null);
                  setError(null);
                  jalan();
                }}
              >
                <span className={s.barisIkon} aria-hidden>
                  <Ikon size={20} />
                </span>
                <span className={s.barisJudul}>{label}</span>
              </button>
            ));
          })()}
        </Lembar>
      )}

      {jadwal && (
        <Lembar judul={`Jadwal ${jadwal.nama}`} daftar onClose={() => setJadwal(null)}>
          {jadwalCicilan(jadwal, dibayar[jadwal.id] ?? []).map((a) => (
            <div key={a.ke} className={s.baris} style={{ minHeight: 52 }}>
              <span className={s.barisTeks}>
                <span>Cicilan ke-{a.ke}</span>
                <span className={!a.dibayar && a.jatuhTempo < hariIni ? s.bahaya : s.redup}>{fmtTanggal(a.jatuhTempo)}</span>
              </span>
              {a.dibayar ? (
                <span className={s.masuk} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <Check size={18} aria-hidden /> Dibayar
                </span>
              ) : (
                <span className={s.nominal}>{fmtIDR(Number(jadwal.nominal))}</span>
              )}
            </div>
          ))}
        </Lembar>
      )}

      {hapus && (
        <Konfirmasi
          tanya={`Hapus rencana cicilan “${hapus.nama}”?`}
          ya="Hapus"
          loading={loading}
          error={error}
          onBatal={() => setHapus(null)}
          onYa={() => void hapusRencana()}
        >
          Cicilan yang sudah dibayar tetap tercatat sebagai pengeluaran.
        </Konfirmasi>
      )}

      {bayar && (
        <FormBayar
          rencana={bayar.rencana}
          belum={jadwalCicilan(bayar.rencana, dibayar[bayar.rencana.id] ?? []).filter((a) => !a.dibayar)}
          jumlahAwal={bayar.jumlah}
          pembayar={pembayar}
          onClose={() => setBayar(null)}
        />
      )}

      {gabung && <FormBayarGabungan penyedia={gabung} rencana={cicilan} dibayar={dibayar} hariIni={hariIni} pembayar={pembayar} onClose={() => setGabung(null)} />}

      {baru && <FormRencana userId={userId} pembayar={pembayar} onClose={onTutupBaru} />}
    </>
  );
}

/**
 * Bayar cicilan: pengeluaran biasa (kategori rencana) yang menempel ke
 * rencananya. Boleh beberapa sekaligus (1, 2, … semua sisa) — tercatat satu
 * pengeluaran per cicilan, nominalnya dibagi rata (SPEC-paylater).
 */
function FormBayar({
  rencana,
  belum,
  jumlahAwal,
  pembayar,
  onClose,
}: {
  rencana: Cicilan;
  /** Cicilan yang belum dibayar, urut nomor. */
  belum: Angsuran[];
  jumlahAwal: number;
  pembayar: KantongSaldo[];
  onClose: () => void;
}) {
  const router = useRouter();
  const kategori = useKategori();
  const [jumlah, setJumlah] = useState(Math.min(jumlahAwal, belum.length));
  const dipilih = belum.slice(0, jumlah);
  const ke = dipilih[0];
  const pilihanJumlah = [...new Set([1, 2, 3, belum.length])].filter((n) => n <= belum.length).sort((a, b) => a - b);
  const [nominal, setNominal] = useState(isianNominal(jumlah * Number(rencana.nominal)));
  const [kantongId, setKantongId] = useState(rencana.kantong_id ?? pembayar.find((k) => k.bawaan)?.id ?? "");
  const [tanggal, setTanggal] = useState(isoLokal(new Date()));
  const [loading, setLoading] = useState(false);
  const { galat, gagal, bersihkan } = useGalat({ kantong: kantongId });

  async function simpan(e?: FormEvent) {
    e?.preventDefault();
    if (!kantongId) return gagal("Pilih kantongnya dulu.", "kantong");
    setLoading(true);
    bersihkan();
    // Kategori rencana bisa sudah dihapus: jatuh ke Lainnya.
    const category = kategoriJenis(kategori, "expense").some((k) => k.slug === rencana.category) ? rencana.category : LAINNYA;
    const bagian = bagiRata(Number(nominal), dipilih.length);
    // Satu per cicilan, berurutan: yang gagal berhenti di situ, yang sudah
    // tersimpan tetap (cicilan itu memang sudah dibayar).
    for (const [i, a] of dipilih.entries()) {
      const res = await fetch("/api/catat-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: bagian[i],
          type: "expense",
          category,
          transaction_date: tanggal,
          merchant: rencana.nama,
          description: keteranganCicilan(rencana, a.ke),
          kantong_id: kantongId,
          cicilan_id: rencana.id,
          cicilan_ke: a.ke,
        }),
      }).catch(() => null);
      const hasil = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      if (!res?.ok) {
        setLoading(false);
        if (i > 0) router.refresh();
        return gagal(`${i > 0 ? `Cicilan ke-${a.ke} gagal disimpan (yang sebelumnya sudah). ` : ""}${hasil?.error ?? "Gagal nyimpen."}`);
      }
    }
    onClose();
    router.refresh();
  }

  return (
    <Lembar
      judul={jumlah > 1 ? `Bayar cicilan ke-${ke.ke}–${dipilih[jumlah - 1].ke}` : `Bayar cicilan ke-${ke.ke}`}
      sub={jumlah > 1 ? `${rencana.nama} · ${jumlah} cicilan sekaligus` : `${rencana.nama} · jatuh tempo ${fmtTanggal(ke.jatuhTempo)}`}
      posisi="penuh"
      isian={[jumlah, nominal, kantongId, tanggal]}
      onClose={() => !loading && onClose()}
      pil={[
        { label: "Batal", batal: true, disabled: loading },
        { label: loading ? <Spinner /> : "Bayar", onClick: () => void simpan(), disabled: loading },
      ]}
    >
      <form onSubmit={simpan} className={s.form}>
        {belum.length > 1 && (
          <Segmen
            label="Berapa cicilan"
            pilihan={pilihanJumlah.map((n) => ({ id: String(n), label: n === belum.length && n > 1 ? `Semua (${n})` : `${n} cicilan` }))}
            nilai={String(jumlah)}
            onChange={(id) => {
              setJumlah(Number(id));
              setNominal(isianNominal(Number(id) * Number(rencana.nominal)));
            }}
          />
        )}
        <GalatForm value={galat}>
          <div className={`${s.blok} ${s.blokForm}`}>
            <Field label="Nominal (Rp)" ikon={Banknote} keterangan={jumlah > 1 ? "Ubah kalau pelunasannya lebih murah atau lebih mahal." : undefined}>
              <InputNominal required value={nominal} onChange={setNominal} placeholder="Nominal (Rp)" />
            </Field>
            <Pilih
              label="Bayar pakai"
              ikon={Wallet}
              kolom="kantong"
              nilai={kantongId}
              kosong="Pilih kantong"
              pilihan={pembayar.map((k) => ({ id: k.id, label: labelKantong(k, pembayar), emoji: emojiKantong(k) }))}
              onChange={setKantongId}
            />
            <Field label="Tanggal bayar" ikon={CalendarDays}>
              <input type="date" required value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
            </Field>
          </div>
        </GalatForm>
        <p className={s.redup} style={{ margin: "0 20px" }}>
          {jumlah > 1
            ? `Dicatat sebagai ${jumlah} pengeluaran ${rencana.nama}, satu per cicilan.`
            : `Dicatat sebagai pengeluaran ${rencana.nama} bulan ini.`}
        </p>
        {galat && !galat.kolom && <Pesan jenis="bahaya">{galat.pesan}</Pesan>}
        <button type="submit" hidden />
      </form>
    </Lembar>
  );
}

/**
 * Bayar tagihan PayLater gabungan (SPEC-paylater-gabungan G1–G3): cicilan belum dibayar
 * lintas rencana dari satu penyedia, dicentang, dibayar sekali dari satu kantong. Disimpan
 * atomik oleh server; snackbar sesudahnya punya Urungkan yang membatalkan semuanya.
 */
function FormBayarGabungan({
  penyedia,
  rencana,
  dibayar,
  hariIni,
  pembayar,
  onClose,
}: {
  penyedia: string;
  rencana: Cicilan[];
  dibayar: Record<string, number[]>;
  hariIni: string;
  pembayar: KantongSaldo[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { kabari } = useCatat();
  const daftar = tagihanPenyedia(rencana, dibayar, penyedia);
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(bawaanTercentang(daftar, hariIni).map(kunciTagihan)));
  const terpilih = daftar.filter((t) => pilih.has(kunciTagihan(t)));
  const jumlah = terpilih.reduce((n, t) => n + t.nominal, 0);
  // Total mengikuti centang sampai user mengetiknya sendiri.
  const [totalDiubah, setTotalDiubah] = useState<string | null>(null);
  const total = totalDiubah ?? isianNominal(jumlah);
  const [kantongId, setKantongId] = useState(rencana.find((c) => c.kantong_id)?.kantong_id ?? pembayar.find((k) => k.bawaan)?.id ?? "");
  const [tanggal, setTanggal] = useState(isoLokal(new Date()));
  const [loading, setLoading] = useState(false);
  const { galat, gagal, bersihkan } = useGalat({ kantong: kantongId });
  const nominal = Number(total);
  const selisih = Number.isFinite(nominal) ? nominal - jumlah : 0;

  // Berurutan per rencana: mencentang ke-3 ikut mencentang ke-2 dan ke-1; melepas ke-1 ikut melepas yang sesudahnya.
  function ubah(t: TagihanCicilan) {
    const sama = daftar.filter((x) => x.rencanaId === t.rencanaId).sort((a, b) => a.ke - b.ke);
    const baru = new Set(pilih);
    if (pilih.has(kunciTagihan(t))) {
      for (const x of sama) if (x.ke >= t.ke) baru.delete(kunciTagihan(x));
    } else {
      for (const x of sama) if (x.ke <= t.ke) baru.add(kunciTagihan(x));
    }
    setPilih(baru);
    setTotalDiubah(null);
  }

  async function urungkan(id: string, pada: string) {
    const res = await fetch("/api/paylater/urungkan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pembayaran_id: id, pada }) }).catch(() => null);
    const hasil = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    kabari(res?.ok ? "Pembayaran dibatalkan" : (hasil?.error ?? "Gagal membatalkan."));
    router.refresh();
  }

  async function simpan(e?: FormEvent) {
    e?.preventDefault();
    if (!kantongId) return gagal("Pilih kantongnya dulu.", "kantong");
    const susun = susunPembayaran(terpilih, nominal);
    if (!susun.ok) return gagal(susun.error);
    setLoading(true);
    bersihkan();
    const res = await fetch("/api/paylater/bayar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kantong_id: kantongId,
        tanggal,
        total: nominal,
        pilihan: terpilih.map((t) => ({ cicilan_id: t.rencanaId, cicilan_ke: t.ke })),
      }),
    }).catch(() => null);
    const hasil = (await res?.json().catch(() => ({}))) as { error?: string; pembayaran_id?: string; pada?: string; cicilan?: number } | undefined;
    setLoading(false);
    if (!res?.ok || !hasil?.pembayaran_id || !hasil.pada) return gagal(hasil?.error ?? "Gagal nyimpen. Coba lagi ya.");
    const id = hasil.pembayaran_id;
    const pada = hasil.pada;
    onClose();
    router.refresh();
    kabari(`${hasil.cicilan ?? terpilih.length} cicilan ${penyedia} dibayar`, { label: "Urungkan", jalankan: () => void urungkan(id, pada) });
  }

  return (
    <Lembar
      judul={`Bayar tagihan ${penyedia}`}
      sub={`${daftar.length} cicilan belum dibayar`}
      posisi="penuh"
      isian={[total, kantongId, tanggal, [...pilih].join(",")]}
      onClose={() => !loading && onClose()}
      pil={[
        { label: "Batal", batal: true, disabled: loading },
        { label: loading ? <Spinner /> : "Bayar", onClick: () => void simpan(), disabled: loading || terpilih.length === 0 },
      ]}
    >
      <form onSubmit={simpan} className={s.form}>
        <div className={s.blok} role="group" aria-label="Cicilan yang dibayar">
          {daftar.map((t) => {
            const telat = t.jatuhTempo < hariIni;
            return (
              <BarisPilih key={kunciTagihan(t)} dipilih={pilih.has(kunciTagihan(t))} peran="checkbox" onClick={() => ubah(t)}>
                <span className={s.barisTeks}>
                  <span className={s.barisJudul}>
                    {t.nama} · {t.ke}/{t.tenor}
                  </span>
                  <span className={telat ? s.bahaya : s.redup}>
                    {telat ? "telat sejak" : "jatuh tempo"} {fmtTanggalPendek(t.jatuhTempo)} · {fmtIDR(t.nominal)}
                  </span>
                </span>
              </BarisPilih>
            );
          })}
        </div>
        <GalatForm value={galat}>
          <div className={`${s.blok} ${s.blokForm}`}>
            <Field
              label="Total dibayar (Rp)"
              ikon={Banknote}
              keterangan={
                selisih > 0.005
                  ? `Lebih ${fmtIDR(selisih)} dari cicilan: dicatat sebagai Biaya admin.`
                  : selisih < -0.005
                    ? `Kurang ${fmtIDR(-selisih)} dari cicilan: nominal tiap cicilan dikecilkan sebanding.`
                    : `Jumlah ${terpilih.length} cicilan yang dicentang.`
              }
            >
              <InputNominal required value={total} onChange={setTotalDiubah} placeholder="Total dibayar (Rp)" />
            </Field>
            <Pilih
              label="Bayar pakai"
              ikon={Wallet}
              kolom="kantong"
              nilai={kantongId}
              kosong="Pilih kantong"
              pilihan={pembayar.map((k) => ({ id: k.id, label: labelKantong(k, pembayar), emoji: emojiKantong(k) }))}
              onChange={setKantongId}
            />
            <Field label="Tanggal bayar" ikon={CalendarDays}>
              <input type="date" required value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
            </Field>
          </div>
        </GalatForm>
        <p className={s.redup} style={{ margin: "0 20px" }}>
          Dicatat sebagai satu pengeluaran per cicilan{selisih > 0.005 ? ", ditambah satu biaya" : ""}, dan bisa diurungkan sekaligus.
        </p>
        {galat && !galat.kolom && <Pesan jenis="bahaya">{galat.pesan}</Pesan>}
        <button type="submit" hidden />
      </form>
    </Lembar>
  );
}

/** Rencana cicilan baru. Belanjanya sendiri tidak dicatat sebagai pengeluaran. */
function FormRencana({ userId, pembayar, onClose }: { userId: string; pembayar: KantongSaldo[]; onClose: () => void }) {
  const router = useRouter();
  const kategori = useKategori();
  const keluar = kategoriJenis(kategori, "expense");
  const [isian, setIsian] = useState({
    nama: "",
    penyedia: "",
    category: keluar.find((k) => k.slug === "shopping")?.slug ?? LAINNYA,
    nominal: "",
    tenor: "",
    jatuh_tempo_awal: isoLokal(new Date()),
    kantong_id: pembayar.find((k) => k.bawaan)?.id ?? "",
    catatan: "",
    bunga: "",
  });
  const [loading, setLoading] = useState(false);
  const { galat, gagal, bersihkan } = useGalat(isian);
  const ubah = (p: Partial<typeof isian>) => setIsian((v) => ({ ...v, ...p }));
  const tenor = Number(isian.tenor);
  const kartu = pembayar.filter((k) => k.kind === "kredit").map((k) => k.name);

  async function simpan(e?: FormEvent) {
    e?.preventDefault();
    bersihkan();
    const nama = isian.nama.trim();
    if (!nama) return gagal("Nama barangnya diisi dulu.", "nama");
    if (!(Number(isian.nominal) > 0)) return gagal("Nominal per bulannya harus lebih dari nol.", "nominal");
    if (!(Number.isInteger(tenor) && tenor >= 1 && tenor <= 120)) return gagal("Tenornya 1–120 bulan.", "tenor");
    const b = bacaBunga(isian.bunga);
    if (!b.ok) return gagal(b.error, "bunga");
    setLoading(true);
    const { error: err } = await createSupabaseBrowserClient()
      .from("cicilan")
      .insert({
        user_id: userId,
        nama,
        penyedia: isian.penyedia.trim() || null,
        category: isian.category,
        nominal: Number(isian.nominal),
        tenor,
        jatuh_tempo_awal: isian.jatuh_tempo_awal,
        kantong_id: isian.kantong_id || null,
        catatan: isian.catatan.trim() || null,
        bunga_persen: b.nilai,
      });
    setLoading(false);
    if (err) return gagal(dbErrorMessage(err));
    onClose();
    router.refresh();
  }

  return (
    <Lembar
      judul="Cicilan baru"
      posisi="penuh"
      isian={isian}
      onClose={() => !loading && onClose()}
      pil={[
        { label: "Batal", batal: true, disabled: loading },
        { label: loading ? <Spinner /> : "Simpan", onClick: () => void simpan(), disabled: loading },
      ]}
    >
      <form onSubmit={simpan} className={s.form}>
        <GalatForm value={galat}>
          <div className={`${s.blok} ${s.blokForm}`}>
            <Field label="Nama barang" ikon={Package} kolom="nama">
              <input required maxLength={60} value={isian.nama} onChange={(e) => ubah({ nama: e.target.value })} placeholder="Nama barang" />
            </Field>
            <Field label="Penyedia" ikon={Store}>
              <input maxLength={60} value={isian.penyedia} onChange={(e) => ubah({ penyedia: e.target.value })} placeholder="Penyedia" />
            </Field>
            <div className={s.chipsBungkus} style={{ padding: "0 20px 8px 60px" }}>
              {[...SARAN_PENYEDIA, ...kartu].map((p) => (
                <button key={p} type="button" className={`${s.chip} ${s.tekan}`} aria-pressed={isian.penyedia === p} onClick={() => ubah({ penyedia: p })}>
                  {p}
                </button>
              ))}
            </div>
            <Pilih
              label="Kategori"
              ikon={Shapes}
              nilai={isian.category}
              pilihan={keluar.map((k) => ({ id: k.slug, label: k.name, ...tandaKategori(k) }))}
              onChange={(category) => ubah({ category })}
            />
          </div>

          <div className={`${s.blok} ${s.blokForm}`}>
            <Field label="Cicilan per bulan (Rp)" ikon={Banknote} kolom="nominal" keterangan="Yang ditagihkan tiap bulan, sudah termasuk bunga/biaya.">
              <InputNominal required value={isian.nominal} onChange={(nominal) => ubah({ nominal })} placeholder="Cicilan per bulan (Rp)" />
            </Field>
            <Field label="Tenor (bulan)" ikon={ListChecks} kolom="tenor" keterangan={tenor > 0 && Number(isian.nominal) > 0 ? `Total ${fmtIDR(tenor * Number(isian.nominal))}` : undefined}>
              <input
                inputMode="numeric"
                value={isian.tenor}
                onChange={(e) => ubah({ tenor: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                placeholder="Tenor (bulan)"
              />
            </Field>
            <Field label="Bunga per bulan (%)" ikon={Percent} kolom="bunga" keterangan="Opsional, untuk urutan Avalanche. Kosongkan kalau sudah termasuk di nominal.">
              <input inputMode="decimal" value={isian.bunga} onChange={(e) => ubah({ bunga: e.target.value.replace(/[^\d.,]/g, "").slice(0, 5) })} placeholder="Bunga per bulan (%)" />
            </Field>
            <Field label="Jatuh tempo pertama" ikon={CalendarClock} keterangan="Bulan berikutnya di tanggal yang sama.">
              <input type="date" required value={isian.jatuh_tempo_awal} onChange={(e) => ubah({ jatuh_tempo_awal: e.target.value })} />
            </Field>
            <Pilih
              label="Biasanya dibayar pakai"
              ikon={Wallet}
              nilai={isian.kantong_id}
              kosong="Pilih kantong"
              pilihan={pembayar.map((k) => ({ id: k.id, label: labelKantong(k, pembayar), emoji: emojiKantong(k) }))}
              onChange={(kantong_id) => ubah({ kantong_id })}
            />
            <Field label="Catatan" ikon={NotebookPen}>
              <textarea rows={1} value={isian.catatan} onChange={(e) => ubah({ catatan: e.target.value })} placeholder="Catatan" />
            </Field>
          </div>
        </GalatForm>

        <p className={s.redup} style={{ margin: "0 20px" }}>
          Belanjanya tidak dicatat sekarang. Tiap cicilan yang dibayar masuk sebagai pengeluaran di bulan itu.
        </p>
        {galat && !galat.kolom && <Pesan jenis="bahaya">{galat.pesan}</Pesan>}
        <button type="submit" hidden />
      </form>
    </Lembar>
  );
}
