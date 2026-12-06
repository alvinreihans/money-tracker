# Spec: Ketepatan AI (temuan UAT produksi 6 Desember 2026)

Status: **diterapkan dan terverifikasi di produksi (UAT ulang 6 Des 2026); revisi K3 (kamus vs ingatan) diterapkan di kode, menunggu deploy dan UAT ulang** · 6 Desember 2026 · branch `fix/ketepatan-ai` · berasal dari [UAT-ai-produksi-2026-12-06](../uat/UAT-ai-produksi-2026-12-06.md) (bukan bagian rilis resmi, laporan itu belum di-commit) · memperbarui [SPEC-analitik-ai](SPEC-analitik-ai.md), [SPEC-asisten-agen](SPEC-asisten-agen.md), [SPEC-ingat-kategori](SPEC-ingat-kategori.md), [SPEC-catat-andal](SPEC-catat-andal.md), [SPEC-periksa-dulu](SPEC-periksa-dulu.md)

## Masalah

User merasa AI "masih sering salah mengenali jenis transaksi, kategori transaksi, dll". UAT di akun produksi (33 + 34 kalimat, 18 screenshot ShopeePay, 13 pertanyaan Tanya AI) menemukan kesalahannya mengelompok, bukan acak. Tiap butir di bawah memuat bukti dari UAT dan akar masalah yang sudah dicek di kode.

Yang **sudah baik** dan tidak boleh berubah: jenis transaksi (top up/tarik tunai/pindah antar kantong = `transfer` dengan kantong asal-tujuan tepat), transfer ke orang = pengeluaran, "kemarin", paylater `3x` jadi rencana cicilan, pertanyaan ambigu ditanyakan, angka bulanan Tanya AI (draft "Belum selesai" tidak dihitung), tidak ada perubahan data tanpa Terapkan.

## A. Tanya AI

| # | Masalah (bukti UAT) | Perilaku yang diharapkan | Spec |
|---|---|---|---|
| A1 | "Ubah semua transaksi merchant MIDI jadi Belanja harian" dijawab "Tidak ada transaksi dengan merchant MIDI", padahal ada 21 ("MIDI KOTA WISATA 2", dll.). Akar: `usul_ubah_kategori` mencocokkan dengan `merchantSama` (aturan **ingatan otomatis**), yang menolak awalan < 6 huruf; "MIDI" 4 huruf. | Permintaan eksplisit user memakai pencocokan **sebutan**: tiap kata yang disebut harus menjadi awalan salah satu kata nama merchant (tanpa beda huruf/tanda baca; sebutan minimal 3 huruf). "MIDI" cocok dengan "MIDI KOTA WISATA 2" dan "MIDI LIVINGSTON F", bukan dengan "AMIDI". `merchantSama` (ingatan otomatis) **tidak berubah**. Kartu usulan tetap menampilkan daftar transaksinya, jadi user melihat apa yang ikut. Bila yang cocok bukan satu nama merchant yang sama, baris catatan "Transaksi berikutnya … otomatis" **tidak** ditulis (tidak benar untuk sebutan sebagian). | analitik-ai, asisten-agen, ingat-kategori |
| A2 | `cari_transaksi` dengan argumen `merchant` (nama persis) menghasilkan 0 untuk "MIDI KOTA WISATA" bila nama di data sedikit beda. | Bila `merchant` menghasilkan 0 transaksi, pencarian diulang otomatis dengan `kata` (substring) pada kata yang sama; hasilnya memuat `merchant_diperluas: true` agar jawaban menyebutnya. Argumen `merchant` tetap persis bila ada hasil. | analitik-ai |
| A3 | "Ada berapa transaksi saya yang masih berkategori Lainnya?" dijawab "Tidak ada … bulan ini (Desember 2026)", padahal 569. Dengan "sepanjang waktu" jawabannya benar. Akar: `lengkapiArgumen` memakai bulan yang dilihat bila model tidak mengisi `dari`/`sampai`. **K1** | Tanpa `dari`/`sampai`, rentangnya ditentukan dari **teks pertanyaan** (`periodeDisebut`): ada kata periode ("bulan ini", "minggu lalu", "kemarin", nama bulan, tahun, "sejak …") → bulan yang dilihat seperti sekarang; tidak ada kata periode, atau ada kata "sepanjang waktu/seluruh/sejak awal/semua" → **semua waktu** (`2000-01-01` sampai hari ini). Hasil `cari_transaksi` dan `cari` memuat `rentang_dipakai` ({dari, sampai, semua_waktu}); prompt meminta jawaban menyebut rentangnya dan tidak pernah menulis "tidak ada" tanpa menyebut rentangnya. | analitik-ai |

## B. Pembaca gambar

| # | Masalah (bukti UAT) | Perilaku yang diharapkan | Spec |
|---|---|---|---|
| B1 | Halaman promo "Saldo Kaget" (bukan transaksi) dicatat sebagai pengeluaran Rp50.000. Pulsa "Transaksimu gagal … Dana Telah Dikembalikan" dicatat sebagai **pemasukan** refund Rp12.250. **K2** | Skema hasil baca gambar mendapat `status_bukti`: `"berhasil"` (bawaan), `"gagal"` (tertulis gagal/dibatalkan/kedaluwarsa/dana dikembalikan), atau `"bukan_transaksi"` (promo, banner, daftar riwayat, tanpa nominal yang dibayar/diterima). Selain `"berhasil"`, **tidak ada yang disimpan**: respons 422 `{ error, ditolak }` dengan pesan ("Transaksi di bukti ini gagal dan dananya dikembalikan, jadi tidak dicatat." / "Gambar ini bukan bukti transaksi, jadi tidak dicatat."). Jalur cadangan OCR + Groq memakai pola teks yang sama (`transaksi gagal`, `dana (telah) dikembalikan`, `dibatalkan`, `kedaluwarsa`, `berakhir pada`) sebagai pengaman kode. Di Catat pesannya tampil sebagai balasan aplikasi; di unggah banyak dihitung "gagal" di ringkasan; di Bagikan latar (service worker) tampil notifikasi "Tidak dicatat" dengan pesannya (bukan "belum terkirim", tidak dicoba ulang). Hasil baca yang dikirim balik klien (`hasil`) tidak memicu penolakan lagi. | catat-andal |
| B2 | Token PLN halaman pertama tanpa tanggal/jam: tercatat **hari ini 21:41** tanpa tanda. | Skema mendapat `tanggal_terbaca` (struk saja; bawaan true): true hanya bila tanggal **tertera** di gambar. Bila false, tetap dicatat dengan hari ini, tetapi draft ditandai: `petunjuk.tanggal_tebakan = true` → ikut `ragu` (tidak ikut "Simpan semua") dan kartu Periksa menulis "Tanggal & jam tidak tertera di bukti, dipakai hari ini. Cek dulu ya." (menggantikan teks ragu umum). Tidak ada jenis pertanyaan baru. | periksa-dulu |
| B3 | "Token PLN 100.000 100990" → 100.000 (angka produk mengalahkan total bayar); screenshot token PLN: 100.000 bukan total 100.990. | Prompt (teks & gambar): nominal pada **nama produk** ("Token PLN 100.000", "Telkomsel 10.000", "Paket 5 GB") bukan `amount` bila ada angka total pembayaran lain; `amount` = total yang dibayar, termasuk biaya admin yang tertera. Bila hanya angka produk yang terlihat (halaman terpotong), tetap dipakai dan `tanggal_terbaca`/ragu berlaku. | catat-andal |
| B4 | "Isi Saldo Bank Transfer - Bank BRI 7000000 shopeepay" → ShopeePay → BRI (terbalik). | Prompt `transfer`: e-wallet yang **diisi/di-top up** (kata "isi saldo", "top up", "topup" + nama e-wallet) adalah `payment_target`; bank sesudah "dari", "via", "Bank Transfer -", atau "Sumber" adalah `payment_method`. Contoh ditambahkan ke prompt. | catat-andal |

## C. Kategori

| # | Masalah (bukti UAT) | Perilaku yang diharapkan | Spec |
|---|---|---|---|
| C1 | "QRIS IDM TCJ7 BOSTON SQU" dan "QRIS IDM TZ3D CIANGSANA" → Makan (harapan Belanja harian; "MIDI"/"AFM" benar). "ShopeeFood 2000" → Tagihan (di teks dan gambar). "bayar spp anak" → Tagihan (harapan Pendidikan). "shopee beli case hp" → Tagihan (lihat C2). **K3** | Kamus awalan merchant berurutan (`src/lib/kamus-merchant.ts`), diterapkan **sesudah** AI dan ingatan: IDM/INDOMARET/MIDI/AFM/ALFAMART/ALFAMIDI → `groceries`; SHOPEEFOOD/GOFOOD/GRABFOOD → `food`; SPBU/PERTAMINA/"BP " → `transport`; TOKEN PLN/PLN/INDIHOME/BYU/TELKOMSEL/XL AXIATA → `bills`; SPP/UKT/BIMBEL/KURSUS/UANG SEKOLAH/UANG KULIAH → `education`; SHOPEE (bukan "SHOPEEFOOD"/"SHOPEEPAY")/TOKOPEDIA/LAZADA/BUKALAPAK/BLIBLI → `shopping`. Hanya untuk `expense`, hanya bila kategori itu **ada** di akun user, dan hanya menggantikan kategori AI (**revisi 6 Des, K3b:** ingatan yang cocok dengan nama merchant **yang sama persis** tetap menang atas kamus; ingatan yang hanya cocok lewat **awalan nama** tidak, kamus yang dipakai). Kamus bukan pengganti AI: merchant di luar kamus tidak berubah. | ingat-kategori, catat-andal |
| C2 | Merchant "Shopee…" punya riwayat Belanja 1 dan Tagihan 1 (sisanya Lainnya, yang tidak diingat); "yang terbaru menang" memilih Tagihan dan menimpa kata "beli case hp" (dugaan dari hitungan riwayat, belum diverifikasi apakah Tagihan itu koreksi user). **K4** | **Dibatalkan, tidak diubah.** Aturan "seri = tidak diingat" sempat diterapkan dan gagal di `uji:ingat`: fixture Waitenjoy (1 Laundry, 1 Makan) adalah koreksi user yang disengaja di SPEC-ingat-kategori ("waitenjoy itu laundry"), dan aturan seri akan melupakannya. "Yang terbaru menang" tetap, juga saat seri. Kasus Shopee ditangani C1 sejauh tidak ada ingatan (merchant baru), dan lanjutannya dicatat di Belum diterapkan. | ingat-kategori |

## Keputusan (usulan, 6 Des 2026)

| K | Butir | Usulan | Alternatif |
|---|---|---|---|
| K1 | A3 rentang bawaan | Tanpa kata periode → semua waktu, dan rentangnya disebut di jawaban | Tetap bulan yang dilihat tapi wajib menulis "(bulan ini)" dan menawarkan semua waktu |
| K2 | B1 gambar bukan transaksi / gagal | Ditolak (422), tidak disimpan | Disimpan sebagai draft "Belum selesai" bertanda "gagal?" |
| K3 | C1 kamus merchant | Menggantikan kategori AI untuk merchant yang dikenal. **Revisi K3b (UAT ulang 6 Des):** ingatan menang atas kamus hanya bila namanya sama persis; ingatan yang cocok lewat awalan nama dikalahkan kamus | Hanya mengisi bila AI menjawab Lainnya; atau ingatan selalu menang (UAT: salah untuk "ShopeeFood") |
| K4 | C2 ingatan seri | **Dibatalkan**: tetap "yang terbaru menang" (uji `ingat` menunjukkan aturan seri membuang koreksi satu-lawan-satu) | Seri = tidak diingat, hanya aman bila koreksi user bisa dibedakan dari tebakan AI (butuh penanda baru) |

## Revisi K3b: kamus vs ingatan (UAT ulang produksi, 6 Des 2026)

Bukti: setelah deploy, "ShopeeFood 2000" masih jadi **Tagihan** padahal kamus memetakannya ke Makan. Penyebabnya (dibuktikan dengan kode asli): `merchantSama("Shopee", "ShopeeFood")` bernilai `true` karena aturan awalan ingatan (nama pendek ≥ 6 huruf yang menjadi awalan nama panjang), dan riwayat merchant "Shopee" berisi Tagihan sebagai transaksi terbaru, jadi ingatan menang dan kamus tidak pernah dijalankan.

Perilaku baru (hanya jalur catat/unggah di `simpanTransaksi`):
- `ingatKategoriDetail` mengembalikan juga `persis` (nama merchant sama persis menurut `kunciMerchant`, tanpa beda huruf/spasi/tanda baca).
- Ingatan **persis** tetap menang atas kamus (koreksi user untuk merchant itu, atau riwayat yang memang sama).
- Ingatan yang cocok **hanya lewat awalan/kata** tidak dipakai bila kamus punya aturan untuk merchant itu; kamus yang dipakai. Tanpa aturan kamus, ingatan awalan tetap bekerja seperti sebelumnya ("WAITENJOY.CO" = "WAITENJOY.COM").
- Tidak berubah: Lengkapi dan impor rekening koran memakai ingatan seperti sebelumnya.
- Tidak diselesaikan oleh revisi ini: riwayat yang **salah dan persis sama** ("QRIS IDM …" berkategori Makan 6 kali karena tebakan AI lama yang tak pernah dibetulkan). Itu dibetulkan user lewat Tanya AI ("Ubah semua transaksi merchant QRIS IDM jadi Belanja harian", kartu usulan Terapkan); sesudahnya ingatan belajar yang benar.

## Pengujian

- **Unit** (`npm run uji:ketepatan`, `scripts/uji-ketepatan.mts`, tanpa AI/DB): `merchantMengandung` (MIDI cocok "MIDI KOTA WISATA 2"/"midi livingston f", tidak cocok "AMIDI", sebutan < 3 huruf ditolak, kata ganda, tanda baca); `periodeDisebut` dan `lengkapiArgumen` (bulan ini → bulan dilihat; tanpa periode → semua waktu; "sepanjang waktu" → semua waktu; `dari` yang diisi model dihormati); `kategoriDariKamus` (tiap aturan, kategori tidak ada di akun → null, bukan expense → null, "ShopeeFood"/"ShopeePay" tidak jatuh ke SHOPEE); `ingatKategori`: yang terbaru menang juga saat seri 1-1 (koreksi tidak terlupa); `ingatKategoriDetail` (`persis` benar untuk nama sama persis, salah untuk awalan/kata); `normalize` membaca `status_bukti`/`tanggal_terbaca`; `bukanTransaksi` (pola teks gagal/kedaluwarsa); `bacaPetunjuk` membawa `tanggal_tebakan`; `alasanTidakIkut` → `ragu` untuk tanggal tebakan.
- Regresi: semua `uji:*` yang ada (`ingat`, `kategori`, `tanya`, `agen`, `usulan`, `draft`, `lengkapi`); `uji:draft` memuat uji integrasi `simpanTransaksi` untuk kamus (C1, termasuk ingatan > kamus dan OCR mentah tidak dibaca) dan tanggal tebakan (B2) tetap lulus.
- **AI sungguhan** (butuh kunci; tidak bisa dijalankan di mesin tanpa `.env.local`): kasus UAT dimasukkan ke `ukur:teks` (isi saldo BRI → ShopeePay, token PLN) dan diverifikasi ulang lewat UAT produksi yang sama (skrip UAT dijalankan lagi sesudah deploy) pada kasus: MIDI via Tanya AI, "Lainnya sepanjang waktu", Saldo Kaget, Pulsa GAGAL, token PLN tanpa tanggal.

## Belum diterapkan

- **Ingatan seri (C2):** aman diubah hanya bila ada penanda "dikoreksi user" pada transaksi (kolom/migrasi baru) sehingga koreksi bisa dibedakan dari tebakan AI; sampai itu ada, "yang terbaru menang" dipertahankan. Akibatnya "shopee beli case hp" masih bisa mengikuti ingatan Tagihan bila itu transaksi terbaru.
- **T-9 latensi Tanya AI** (±22 detik dan jatuh ke model ringan pada semua pertanyaan beralat): belum diselidiki penyebabnya (kuota/RPD model berat atau 429 berulang); butuh log produksi.
- **Tumpukan "Lainnya"** (48 % transaksi akun uji; 88 % pengeluaran Oktober) dari impor rekening koran yang menunggu Lengkapi: perlu keputusan produk (Lengkapi massal, antrean yang lebih menonjol, atau kategori otomatis saat impor).
- "JUS ANTARA ESB - QRIS 16500" → Tagihan dan menanyakan cicilan: penyebab pemicu paylater belum ditemukan (AI), belum ada aturan kode yang aman.
- **Bayar tagihan PayLater lintas rencana** (beberapa cicilan menumpuk dibayar sekali): spec tersendiri (perlu pencocokan satu baris rekening koran ke beberapa pembayaran).
