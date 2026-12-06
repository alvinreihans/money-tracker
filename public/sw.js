/**
 * Service worker Money Tracker: "Bagikan" dari aplikasi lain (Web Share
 * Target, lihat share_target di app/manifest.ts), push notifikasi, dan
 * halaman offline (public/offline.html) saat aplikasi dibuka tanpa internet.
 *
 * Android mengirim berkas yang dibagikan sebagai POST /bagikan. Gambarnya
 * diunggah oleh service worker ini sendiri, di latar: tetap jalan walau
 * aplikasinya langsung ditutup dan HP dikunci (SPEC-catat-chat, Fase B).
 * Tiap gambar = satu transaksi; yang belum lengkap dikabari lewat push oleh
 * server. Fetch dari service worker ke origin sendiri membawa cookie login,
 * berbeda dengan POST dari Android tadi.
 *
 * Yang gagal diunggah (mis. sesi habis) disimpan sebentar di Cache Storage;
 * halaman /bagikan (sesi biasa) mengambil dan mengunggahnya lewat antrean.
 */
const CACHE = "bagikan";
const CACHE_OFFLINE = "offline-v1";
const HALAMAN_OFFLINE = "/offline.html";

self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE_OFFLINE)
      .then((c) => c.add(HALAMAN_OFFLINE))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function simpanUntukHalaman(berkas) {
  const cache = await caches.open(CACHE);
  for (const lama of await cache.keys()) await cache.delete(lama);
  await Promise.all(
    berkas.map((f, i) =>
      cache.put(`/bagikan/berkas/${i}`, new Response(f, { headers: { "content-type": f.type, "x-nama": encodeURIComponent(f.name || `struk-${i}`) } })),
    ),
  );
}

/**
 * Kabari jendela aplikasi yang terbuka bahwa transaksi mungkin berubah
 * (struk selesai diproses di latar, push "perlu dicek" masuk). AppShell lalu
 * menyegarkan datanya: titik di tombol + dan Riwayat ikut terbarui tanpa
 * muat ulang (SPEC-catat-tuntas).
 */
async function kabariJendela() {
  for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ jenis: "transaksi-berubah" });
}

/** Satu per satu, seperti antrean di halaman: OCR berat & Groq berbatas. */
async function unggahLatar(berkas) {
  const gagal = [];
  // Gambar yang sengaja tidak dicatat (bukan bukti transaksi / transaksi gagal; SPEC-ketepatan-ai B1): bukan "belum terkirim", jangan dicoba lagi.
  const ditolak = [];
  for (const f of berkas) {
    const fd = new FormData();
    fd.append("file", f);
    fd.append("latar", "1");
    try {
      const res = await fetch("/api/upload-receipt", { method: "POST", body: fd, credentials: "same-origin" });
      if (res.status === 422) {
        const j = await res.json().catch(() => null);
        if (j && j.ditolak) ditolak.push(typeof j.error === "string" ? j.error : "Gambar ini tidak dicatat.");
        else gagal.push(f);
      } else if (!res.ok) gagal.push(f);
    } catch {
      gagal.push(f);
    }
    // Tiap struk selesai — berhasil atau jadi "belum selesai" — langsung tampil.
    await kabariJendela();
  }
  if (ditolak.length && self.Notification && Notification.permission === "granted") {
    await self.registration.showNotification("Tidak dicatat", {
      body: ditolak.length === 1 ? ditolak[0] : `${ditolak.length} gambar tidak dicatat (bukan bukti transaksi atau transaksinya gagal).`,
      tag: "bagikan-ditolak",
      icon: "/logo.png",
      badge: "/badge.png",
      data: { url: "/" },
    });
  }
  if (!gagal.length) return;
  await simpanUntukHalaman(gagal);
  if (self.Notification && Notification.permission === "granted") {
    await self.registration.showNotification("Struk belum terkirim", {
      body: `${gagal.length} gambar belum terkirim. Ketuk untuk coba lagi.`,
      tag: "bagikan-gagal",
      icon: "/logo.png",
      badge: "/badge.png",
      data: { url: `/bagikan?berkas=${gagal.length}` },
    });
  }
}

// Membuka halaman tanpa internet: halaman offline kita, bukan dinosaurus
// browser. Hanya navigasi GET; POST /bagikan ditangani di bawah. Selain itu
// semuanya tetap langsung ke jaringan (tidak ada data yang di-cache).
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(HALAMAN_OFFLINE)) ?? Response.error()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.pathname !== "/bagikan") return;

  event.respondWith(
    (async () => {
      const data = await event.request.formData();
      const semua = data.getAll("struk").filter((f) => f instanceof File && f.size > 0);
      // PDF rekening koran perlu pratinjau (SPEC-impor-rekening): diserahkan ke
      // halaman lewat Cache Storage, tidak diunggah di latar.
      const pdf = semua.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""));
      const berkas = semua.filter((f) => !pdf.includes(f));
      if (pdf.length) await simpanUntukHalaman(pdf);
      // Unggahan berjalan di latar; aplikasinya boleh langsung ditutup.
      if (berkas.length) event.waitUntil(unggahLatar(berkas));

      const teks = ["title", "text", "url"].map((k) => data.get(k)).filter((v) => typeof v === "string" && v.trim()).join(" ");
      const tujuan = new URL("/bagikan", self.location.origin);
      if (berkas.length) tujuan.searchParams.set("latar", String(berkas.length));
      if (pdf.length) tujuan.searchParams.set("berkas", String(pdf.length));
      if (teks) tujuan.searchParams.set("teks", teks.slice(0, 500));
      return Response.redirect(tujuan.href, 303);
    })(),
  );
});

/**
 * Push notifikasi harian (docs/specs/SPEC-notifikasi.md). Isi dari server:
 * { judul, isi, url, tag } — lihat src/lib/notifikasi.ts.
 */
self.addEventListener("push", (event) => {
  const n = event.data ? event.data.json() : {};
  event.waitUntil(
    Promise.all([
      kabariJendela(),
      self.registration.showNotification(n.judul || "Money Tracker", {
        body: n.isi,
        tag: n.tag,
        icon: "/logo.png",
        // Ikon kecil di status bar Android: harus putih polos (hanya alfa yang
        // dipakai); tanpa ini Chrome memakai ikonnya sendiri.
        badge: "/badge.png",
        data: { url: n.url || "/" },
      }),
    ]),
  );
});

// Diketuk: pakai jendela aplikasi yang sudah terbuka kalau ada, kalau tidak buka baru.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const jendela = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const ada = jendela.find((c) => c.url.startsWith(self.location.origin));
      if (ada) {
        await ada.focus();
        try {
          await ada.navigate(url);
          return;
        } catch {
          // navigate() hanya untuk jendela yang dikendalikan service worker ini.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
