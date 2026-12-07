# Changelog

Semua perubahan yang terasa oleh pemakai dicatat di sini. Formatnya mengikuti
[Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), dan penomoran
versinya mengikuti [Semantic Versioning](https://semver.org/lang/id/):
**mayor** naik kalau ada fitur yang dihapus atau berubah tidak kompatibel,
**minor** untuk fitur baru, **patch** untuk perbaikan.

Versi yang tampil di aplikasi (halaman Profil dan halaman masuk) dibaca dari
`version` di `package.json`. Saat merilis, naikkan angka itu dan tambahkan
bagiannya di sini.

## Rencana

Belum dikerjakan; dicatat supaya tidak lupa. Urutan fase ada di
docs/specs/SPEC-catat-tuntas.md (fase 1 & 2 selesai di 2.4.0, fase 3 di 2.5.0, fase 4 di 2.8.0).

- **Caching data di server** (lanjutan), kalau setelah diukur di produksi
  halaman masih terasa lambat atau kuota Supabase/Vercel menipis: mis. data
  yang jarang berubah (kategori, kantong) disimpan sementara di server.

## [Unreleased]

### Ditambah
- **Bayar tagihan PayLater sekaligus** (SPEC-paylater-gabungan, tahap 1). Kalau satu penyedia (mis. Shopee PayLater) punya dua rencana cicilan atau lebih, Utang & Piutang menampilkan **Bayar tagihan Shopee PayLater**: centang cicilan lintas rencana (yang menunggak dan jatuh tempo ≤ 30 hari tercentang), isi total, pilih kantong, bayar sekali. Selisih di atas jumlah cicilan dicatat sebagai Biaya admin. Semuanya tersimpan atomik dan bisa **diurungkan sekaligus**. Cicilan tiap rencana tetap dibayar berurutan.
- **Impor rekening koran mengenali tagihan gabungan.** Satu baris bayar SPayLater yang jumlahnya sama dengan beberapa cicilan (lintas rencana) kini menautkan semua cicilan itu bila kombinasinya tunggal, bukan lagi jatuh ke "pindah kantong" dengan cicilan yang tetap tampil belum dibayar. Impor ulang tidak menggandakan.
- Perlu menjalankan migrasi `20261206000000_paylater_gabungan.sql` dan `20261206000001_urungkan_pembayaran_kode.sql` (`npm run db:migrate`) sebelum fitur ini dipakai di produksi. Skrip uji baru `npm run uji:paylater` menguji RPC-nya di database sungguhan dengan akun sementara.

### Diperbaiki
- "Bayar spaylater 150rb dari seabank" tidak lagi kadang tercatat bersumber dari kantong PayLater: jawaban AI yang hanya berisi nama penyedia PayLater (tanpa tenor) kini diperlakukan sebagai pelunasan, dengan sumber uang dari kantong yang disebut (SPEC-ketepatan-ai B6b).
- Kolom `saldo_sementara` di kantong tidak bisa lagi dinyalakan ulang lewat update oleh pemilik akun (hak UPDATE yang seharusnya tidak ada dicabut lewat migrasi `20261207000000_cabut_update_saldo_sementara.sql`; perlu `npm run db:migrate`).
- `tanggalSah` tidak lagi melempar galat untuk tanggal yang mustahil seperti "2026-13-40" (kini dianggap tidak sah).
- **AI lebih tepat** (SPEC-ketepatan-ai, dari UAT produksi 6 Des 2026).
  - **Tanya AI bisa menemukan merchant yang disebut sebagian.** "Ubah semua merchant MIDI jadi Belanja harian" kini menemukan "MIDI KOTA WISATA 2" dan sejenisnya (sebutan minimal 3 huruf, diawali kata nama merchant). Kartu usulan menyebut nama merchant yang ikut. Pencarian dengan nama persis yang kosong diulang otomatis sebagai kata.
  - **Tanya AI tidak lagi diam-diam hanya melihat bulan ini.** "Ada berapa transaksi Lainnya?" kini dicari di semua waktu bila pertanyaannya tidak menyebut periode, dan jawabannya menyebut rentangnya.
  - **Gambar yang bukan transaksi atau transaksi gagal tidak dicatat lagi.** Halaman promo seperti "Saldo Kaget" dan bukti "Transaksimu gagal, dana dikembalikan" ditolak dengan pesan yang jelas (di Bagikan latar: notifikasi "Tidak dicatat").
  - **Tanggal yang tidak tertera di bukti ditandai.** Draft dengan tanggal hari ini (karena bukti tidak memuat tanggal) tidak ikut "Simpan semua", dan kartu Periksa menyebutnya.
  - **Kategori merchant yang jelas lebih tepat:** kamus awalan untuk Indomaret/Alfamart (termasuk "QRIS IDM …"), ShopeeFood/GoFood/GrabFood, SPBU, tagihan (PLN, byU, Telkomsel, IndiHome), SPP/UKT, dan marketplace. Ingatan kategori user tetap lebih diutamakan.
  - Ingatan kategori mengenali nama merchant yang salah baca OCR: "WAITENJOY.COM RO1" / "R01" di riwayat dianggap sama dengan "ROI" (huruf O/I/l tertukar dengan angka 0/1), jadi kategori yang sudah kamu pakai tidak terlupa.
  - "Bayar spaylater 150rb dari seabank" tidak lagi dicatat seolah dibayar dari kantong Shopee PayLater: sumber uangnya kini kantong yang kamu sebut (SeaBank), dan aplikasi menanyakan cicilan yang mana. Tanpa sumber yang disebut, ditanya "pakai kantong apa?".
  - Pengaman halusinasi paylater untuk ketikan: bila ketikan tidak menyebut paylater/cicilan, hasil AI yang mengarang paylater, cicilan, atau merchant "Shopee PayLater" dibuang.
  - Kamus merchant tidak lagi dikalahkan ingatan yang hanya cocok lewat awalan nama: "ShopeeFood" tidak lagi mengikuti ingatan "Shopee" (Tagihan). Ingatan dengan nama yang sama persis tetap menang (koreksimu tidak terlupa).
  - Prompt pembaca: nominal pada nama produk ("Token PLN 100.000") tidak mengalahkan total bayar, dan arah "Isi Saldo Bank Transfer - Bank BRI … ShopeePay" tidak lagi terbalik.

## [2.16.0] — 2026-11-09

### Ditambah
- **Tanya AI bisa menyelidiki** (SPEC-asisten-agen, tahap A). Asisten kini bisa mencari sendiri sampai ketemu penyebabnya: semua transaksi termasuk draft dan yang perlu dilengkapi, kantong, simpanan, deposito, cicilan, utang & piutang, tujuan tabungan, dan riwayat impor rekening koran; rincian satu transaksi (biaya/cashback, pasangan pindah kantong, baris bank asalnya, "Cara dicatat").
- **"Kok saldo BRI beda sama bank?"** Asisten membandingkan saldo aplikasi dengan saldo di rekening koran terakhir (atau saldo bank yang kamu sebut), lalu menunjukkan calon penyebabnya: transaksi dobel, pindah kantong yang tercatat sebagai pengeluaran + pemasukan, top up yang tampaknya ke rekening sendiri, transaksi sesudah rekening koran, dan draft yang belum disimpan.
- **"Ada yang perlu dirapikan?"** Asisten mendaftar yang perlu dibereskan, termasuk top up e-wallet yang kantongnya belum ada (mis. top up DANA yang tercatat sebagai pengeluaran).
- Langkah yang sedang dikerjakan tampil selama asisten bekerja ("Mencari top up DANA…", "Memeriksa saldo BRI…"). Pertanyaan yang terlalu panjang dijawab dengan yang sudah ditemukan, dengan tombol **Lanjutkan**.
- **Tanya AI bisa merapikan, lewat kartu** (SPEC-asisten-agen, tahap B). Minta "jadikan semua Grab bulan ini kategori Transportasi", "rapikan top up DANA-ku", "hapus Indomaret yang dobel", "selesaikan draft Warung", atau "tadi makan bakso 25rb pakai GoPay, catat ya": asisten menyiapkan **kartu usulan** berisi apa yang berubah (sebelum → sesudah), jumlah & total transaksinya, dan saldo kantong sebelum → sesudah. Tidak ada yang berubah sampai kamu menekan **Terapkan**; satu kartu diterapkan utuh atau tidak sama sekali (paling banyak 200 transaksi).
- **Urungkan** di kartu yang sudah diterapkan mengembalikan semuanya persis, kapan saja, selama transaksinya belum kamu ubah lagi. Kantong yang dibuat kartu itu ikut dihapus bila tidak dipakai lagi.
- Top up e-wallet yang kantongnya belum ada bisa dibereskan dengan satu kartu: buat kantong DANA (saldo awalnya dihitung supaya tidak minus) sekaligus jadikan top up-nya pindah kantong. Sisi lain yang sudah tercatat di kantong tujuan digabung jadi satu pindah kantong.
- **Riwayat percakapan Tanya AI**, seperti ChatGPT: percakapan tersimpan (terenkripsi) dengan judul dari pertanyaan pertama, bisa dibuka lagi, dilanjutkan, dan dihapus; tombol **Percakapan baru**. Di HP, tombol riwayat & percakapan baru ada di kanan atas lembar Tanya AI; di layar lebar (≥ 1280 px) daftarnya di samping obrolan. Keadaan kartu usulan (diterapkan/diurungkan) ikut tersimpan.
- Pertanyaan berat (mencari penyebab, merapikan, rentang panjang) otomatis dijawab model AI yang lebih besar, tanpa tombol. Bila kuota harian model besar habis, jawabannya dari model ringan dengan catatan kecil "Dijawab model ringan, kuota model besar hari ini habis."; bila model besar sedang sibuk atau lambat, "Dijawab model ringan, model besar sedang sibuk."

### Diubah
- **"X itu kategori Y" di Tanya AI memakai kartu usulan yang sama** dengan kartu lain: baris sebelum → sesudah, **Terapkan**, lalu **Urungkan** kapan saja (bukan hanya selama kartunya terbuka) selama transaksinya belum diubah lagi. Kategori baru yang dibuat kartu itu ikut dihapus saat diurungkan bila tidak dipakai lagi. Kartu ubah kategori lama di riwayat percakapan tampil tanpa tombol.
- Tanya AI kini paham cara kerja aplikasinya (kantong, pindah kantong, rekening koran, draft, perlu dilengkapi) dan mengingat sampai 20 pesan obrolan. Pertanyaan boleh sampai 1.000 karakter.
- "Cara dicatat" menyebut transaksi yang dicatat atau disimpan lewat kartu Tanya AI.

### Diperbaiki
- Tanya AI tidak lagi menandai nominal seperti "Rp 358.000 menjadi Rp 333.000" sebagai angka yang belum pasti (huruf "m" di awal kata sesudahnya terbaca sebagai "miliar").

## [2.15.0] — 2026-11-09

### Ditambah
- **Periksa dulu sebelum tersimpan** (SPEC-periksa-dulu). Hasil Catat dari ketikan, gambar, dan bukti transfer tidak lagi langsung tersimpan: begitu semua isiannya lengkap, muncul kartu **"Periksa dulu"** berisi jenis, nominal, merchant, kategori, kantong (atau dari → ke), tanggal & jam, keterangan, biaya admin/cashback, dan thumbnail gambarnya. **Simpan** baru menghitungnya ke saldo, laporan, dan budget; **Ubah** membuka form dengan isian terbaca; **Buang** menghapusnya dengan **Urungkan**. Ketikan tetap cepat: tombol Simpan langsung terfokus, jadi Enter langsung menyimpan, dan ketikan berikutnya saat kartu terbuka dibaca sebagai koreksi.
- Kartu periksa yang ditinggal (lembar Catat ditutup) menunggu di **Belum selesai** dengan label **"Tinggal dicek"**, dan ikut dihitung pengingat. Di detail transaksinya ada tombol **Simpan** dan **Ubah**.
- **Simpan semua (n)** di "Hasil unggah" sesudah mengunggah beberapa gambar: menyimpan sekaligus kartu yang lengkap; yang masih ditanya, mungkin dobel, atau hasil bacanya kurang yakin tetap dicek sendiri. Sesudahnya "5 tersimpan · 2 perlu dicek" dengan **Urungkan**.
- **Rincian di pratinjau rekening koran**: **Lihat rincian (n baris)** per rekening, yang perlu perhatian di atas (pindah kantong, kantong baru, kategori dari bulan lalu, diubah jadi pindah kantong, deposito jatuh tempo, mungkin sudah tercatat) dan baris biasa dilipat per tanggal. Tiap baris bisa tidak dicentang supaya tidak diimpor; saldo menurut aplikasi langsung dihitung ulang dan peringatannya muncul bila jadi beda dengan bank. Pasangan pindah kantong dua sisi dicentang bersama. Baris yang tidak dicentang tidak diingat, jadi impor ulang berkas yang sama menawarkannya lagi.
- **"Cara dicatat" di detail transaksi**: bagian terlipat berisi asal catatan, teks ketikan atau hasil baca AI, tanya-jawab & koreksi berurutan, waktu Simpan, dan thumbnail gambarnya. Gambar pelengkap dari Lengkapi ikut ditambahkan; transaksi rekening koran menampilkan bank & baris bank asalnya (PDF-nya tidak disimpan). Terenkripsi dan ikut terhapus bersama transaksinya.

### Diubah
- Snackbar unggah banyak kini menyebut gambar yang membuat transaksi baru sebagai "perlu dicek", mis. "3 struk: 1 melengkapi transaksi, 2 perlu dicek"; **Lihat** membuka daftar kartunya.
- Foto & obrolan catatan yang disimpan tidak lagi dihapus, tapi pindah ke "Cara dicatat".
- "Saldo GoPay sekarang berapa?" untuk kantong yang dibuat di obrolan ditanya sesudah catatannya disimpan.
- "Isi manual" di obrolan Catat membuka form di tempat, tanpa pindah ke halaman detail.

## [2.14.0] — 2026-11-08

### Ditambah
- **Impor rekening koran: kantong baru untuk e-wallet sendiri** (SPEC-kantong-sendiri A-2). Top up atau transfer ke e-wallet/bank atas nama sendiri yang kantongnya belum ada kini ditawarkan di pratinjau, mis. "Kantong baru DANA (3 top up dari BRI)" (tercentang). Barisnya dicatat sebagai pindah kantong BRI → DANA, bukan pengeluaran; kalau tidak dicentang, tetap pengeluaran seperti sebelumnya.
- **"Saldo DANA sekarang berapa?"** sekali sesudah impor untuk kantong yang baru dibuat dari rekening koran (mulai Rp 0 sejak transaksi pertamanya). Boleh dilewati. Untuk kantong utang paylater: "Utang Shopee PayLater sekarang berapa?".
- **Bayar tagihan SPayLater/SPinjam di rekening koran** (D-3): ditautkan ke cicilan rencana penyedia itu yang jatuh tempo sekitar tanggalnya (± 7 hari) dengan nominal sama ("Cicilan 2/3 · Shopee PayLater"). Tanpa rencana yang cocok, jadi pindah kantong ke kantong utang penyedianya (jenis kartu/utang), yang ditawarkan dibuat bila belum ada; SPinjam punya kantong utangnya sendiri.
- **"Jadikan pindah kantong?"** untuk transaksi lama (A-3). Begitu kantong uang dibuat (dari Profil, obrolan Catat, impor rekening koran, atau layar awal), pengeluaran/pemasukan dari rekening koran yang tampaknya pindah ke/dari kantong itu ditawarkan dalam satu kartu: "2 transaksi lama sepertinya pindah ke DANA. Jadikan pindah kantong?" dengan daftar ringkasnya, **Jadikan pindah** / **Biarkan**. Sisi lawan yang sudah tercatat digabung, dan snackbar **Urungkan** mengembalikan semuanya.
- **Kantong yang belum ada bisa dibuat langsung dari obrolan Catat** (A-1). Pertanyaan "Pakai kantong apa?", "Uangnya dari kantong mana?", dan "Pindah ke kantong mana?" menawarkan **+ Buat kantong GoPay** bila nama yang terbaca belum jadi kantong. Mengetik kantong yang belum ada tidak lagi ditanya ulang terus, tapi dibalas "Kantong “GoPay” belum ada. Buat sekarang?" (**Buat kantong GoPay** / **Pilih yang ada**). Jenisnya ditebak dari nama (e-wallet, bank, tunai, paylater), kantongnya langsung ada di pilihan kantong obrolan & form tanpa muat ulang, dan sesudah catatannya selesai ditanya sekali "Saldo GoPay sekarang berapa?" (boleh dilewati; kartu/paylater: "Utang … sekarang berapa?").
- **Screenshot sisi lawan pindah kantong tidak dicatat dua kali** (B-7): screenshot uang masuk di DANA yang cocok dengan top up dari rekening koran BRI (nominal sama, ±1 hari) menampilkan kartu **Jadikan pindah BRI → DANA**; pengeluaran itu yang diubah, bisa diurungkan. Begitu juga kebalikannya.
- **Kantong utang paylater** (D-4): belanja SPayLater tanpa tenor jadi pengeluaran dari kantong utang "Shopee PayLater" (seperti kartu kredit), tanpa ditanya berapa kali cicilannya; tenornya disebut → rencana cicilan seperti biasa. Bayar tagihan paylater tanpa rencana cicilan jadi pindah kantong ke kantong utang itu; beberapa rencana yang cocok → ditanya "Bayar cicilan Shopee PayLater yang mana?". Kantong utang paylater tampil bersama kartu kredit di Utang & Piutang ("Tagihan paylater").

### Diubah
- **Impor rekening koran mengingat kategori bulan lalu** (C-1): gaji, tagihan BRIVA, dan transfer berulang lain yang pernah kamu beri kategori langsung berkategori sama, tanpa tanda "Perlu dilengkapi". Pratinjau menyebutnya: "5 transaksi baru · 2 berkategori dari bulan lalu".
- **Nama pemilik dari rekening koran diingat** (B-1) sebagai nama kamu di rekening, jadi transfer ke rekening sendiri lebih cepat dikenali. Nama yang tersamar tidak disimpan.
- **Rekening koran pertama dari bank yang kantongnya sudah ada** (mis. kantong "BRI" dari layar awal) langsung masuk ke kantong itu dan nomor rekeningnya diingat, tanpa ditanya "kantong yang mana?", asalkan hanya ada satu kantong bank bernama sama tanpa nomor (E-3).
- Sebutan paylater dibakukan di mana-mana (D-1): "SPayLater", "ShopeePay Later", dan "Shopee PayLater" dianggap sama, termasuk saat mencocokkan rencana cicilan.
- **Transfer ke rekening sendiri dikenali dari gambar** (B-2, B-3): nomor rekening tujuan ("JAGO ••4321") dicocokkan dengan 4 digit akhir kantong, dan kiriman dari kantongmu ke namamu sendiri langsung jadi pindah kantong tanpa ditanya keluar/masuk. Kantong tujuannya belum ada → **+ Buat kantong Jago**, dan nomornya diingat supaya rekening koran Jago nanti langsung terpetakan. Pilihan **Pindah antar rekeningku** kini selalu ada di pertanyaan "kirim atau terima?".
- **"Receive Money from Bank Jago/GoPay"** (B-4) dibaca sebagai calon pindah kantong, bukan pemasukan Pemberian: kantong pengirimnya ada → langsung pindah; belum ada → "Uang dari Jago ini dari rekeningmu sendiri?" (**Ya, pindah dari Jago** / **Bukan, pemasukan**). Cashback, refund, dan bunga dari e-wallet itu sendiri tetap pemasukan.
- **Top up lewat agen** (Alfamart, Indomaret, kasir; B-5) = pindah Tunai → e-wallet. Nama tokonya masuk keterangan ("Top up lewat Alfamart"), bukan merchant.
- Pindah kantong yang kantong asalnya belum jelas ditanya **"Uangnya dari kantong mana?"** (B-6), bukan "Pakai kantong apa?".
- **Layar awal** (E-0–E-2): bila belum punya kantong dan tidak memilih apa pun, langkah "Berapa saldonya sekarang?" dilewati (maju & mundur, titik langkah menyesuaikan). Kolom saldo selalu menampilkan nama kantongnya dengan awalan "Rp", juga saat kosong. E-wallet yang dipilih tersimpan berjenis e-wallet (sebelumnya bank).
- Kantong baru di Profil ditebak jenisnya dari nama (DANA → e-wallet, Tunai → tunai).
- **Top up e-wallet yang kantongnya sudah ada = pindah kantong** (temuan UAT U3): top up GoPay/DANA/ShopeePay di rekening koran (mis. "GoPay Top up" lewat Jago Pay) dicatat sebagai pindah kantong ke kantong e-wallet itu, walau tanpa nama atau nomor kamu. Pembayaran ke toko lewat e-wallet tetap pengeluaran.

### Diperbaiki
- **Saldo kantong bank yang dibuat dari tawaran impor tidak lagi meleset** (temuan UAT U1): kantong yang dibuat di tempat (mis. "Kantong baru SeaBank" dari transfer di rekening koran Jago, saldo Rp 0) mengambil saldo awal dari rekening koran pertamanya sendiri, jadi tidak muncul "Saldo akhir tidak sama" dan tidak perlu "Samakan". Pratinjau menyebutnya: "Saldo awal SeaBank diambil dari rekening koran ini". Saldo yang sudah kamu isi sendiri tidak ditimpa.
- **Judul GoPay dari Jago Pay tanpa sisa kode** (temuan UAT U2): potongan kode referensi yang terpotong baris ("…ID-1") ikut dibuang, judulnya "GoPay".
- **"Jadikan pindah" tidak lagi menghilangkan cashback/biaya** yang menempel ke transaksi yang digabung atau diubah: ikutannya dilepas (tetap tercatat di kantongnya) dan Urungkan menempelkannya lagi.
- **Judul transaksi Jago bukan lagi kode referensi** (C-2): pembayaran Jago Pay ke GoPay berjudul layanannya, mis. "GoPay · GO-RIDE", dengan kategori Transportasi (GO-FOOD → Makan, GO-MART → Belanja); kode seperti "#RB-…" atau "0220…A1B2" pindah ke keterangan.

## [2.13.0] — 2026-11-07

### Ditambah
- **Deposito jatuh tempo dicocokkan dengan rekening koran** (SPEC-deposito-jatuh-tempo). Bila rekening koran yang diimpor memuat bunga (dan pajak) atau pencairan deposito di sekitar tanggal jatuh temponya (± 3 hari), periode itu ditutup dengan angka bank: bunga bersih dicatat sekali, deposito diperpanjang atau cair menurut setelannya, dan kartu "Deposito jatuh tempo" di Beranda hilang. Pratinjau menyebutnya, mis. "Deposito Promo jatuh tempo 10 Okt 2026: bunga bersih Rp 32.877 (perkiraan Rp 32.877) · diperpanjang sampai 10 Nov 2026"; bila beda dengan perkiraan, tampil sebagai peringatan.
- **Urungkan penutupan dari rekening koran** di detail deposito (Riwayat periode): bunganya dihapus dan periodenya kembali menunggu dicek.
- **"Jadikan deposito?"** untuk kantong Jago bernama Deposito saat impor: isi bunga, tenor, dan perpanjangannya (tanggal mulai & pokok dari baris Penempatan Dana); jatuh tempo di rekening koran yang sama langsung dicocokkan. Kalau tidak dicentang, kantongnya tetap tabungan seperti sebelumnya.

### Diubah
- **Deposito yang sudah dicek di aplikasi** lalu rekening korannya diimpor: baris bunga & pencairannya ditautkan ke hasil cek itu, tidak dicatat lagi. Bila bunga yang diisi beda dengan bank, nominalnya ikut bank (catatan "disesuaikan dengan rekening koran", peringatan "Bunga deposito diubah sesuai bank" di pratinjau), dan tanggalnya ikut tanggal di bank, supaya saldo akhir bulannya sama dengan bank.
- **Membuat deposito "Sudah termasuk"** yang penempatannya sudah terimpor sebagai pengeluaran "Fund Placement" (tanggal & nominal sama): pengeluaran itu diganti pindah kantong ke deposito, dengan snackbar "… diganti" yang bisa diurungkan. Impor rekening koran berikutnya juga tidak lagi membuat pindah kantong kedua.

### Diperbaiki
- **Impor rekening koran: peringatan "Saldo akhir tidak sama" palsu.** Rekening koran bulan berikutnya yang diimpor sendiri tidak lagi memperingatkan (dan menawarkan "Samakan saldo awal") bila sesudah impor saldonya memang sama dengan bank; transaksi bulan-bulan sebelumnya kini ikut terhitung di pratinjau.
- **Impor rekening koran: transfer antar rekening sendiri tidak lagi dobel** bila rekening koran keduanya diimpor belakangan. Transfer yang dulu tercatat sebagai pengeluaran/pemasukan biasa (karena kantong rekening lawannya belum ada) diubah jadi pindah kantong, dan pratinjau menyebutnya ("2 transaksi di Jago diubah jadi pindah kantong"). Transfer ke/dari orang lain tidak ikut diubah.
- Jatuh tempo deposito tidak lagi tercatat dua kali (evaluasi di aplikasi + impor rekening koran): bunga & pajak deposito tidak ikut digabung ke bunga bulanan ("Bunga Okt 2026"), dan pencairan deposito SeaBank yang sudah dievaluasi tidak dicatat lagi sebagai pemasukan atau pindah kantong kedua.

## [2.12.0] — 2026-11-07

### Ditambah
- **Impor rekening koran PDF SeaBank, Jago, dan BRI** (SPEC-impor-rekening). Lampirkan PDF-nya di Catat (boleh beberapa sekaligus), seret ke aplikasi, atau Bagikan dari aplikasi bank. Bank & rekeningnya dikenali dari isi PDF; rekening yang belum dikenal ditanya sekali "Rekening SeaBank …1234 ini kantong yang mana?" (atau **Buat kantong SeaBank**), lalu 4 digit akhirnya diingat. Dibaca di server tanpa AI; PDF tidak disimpan. Bank lain: "Rekening koran dari bank ini belum bisa dibaca."
- **Pratinjau sebelum menyimpan**, satu kartu per rekening: periode & jumlah baris, transaksi baru, yang sudah tercatat (ditautkan, tidak dibuat lagi), pindah kantong, bunga, yang perlu dilengkapi, dan saldo akhir menurut bank vs menurut aplikasi — dengan tawaran **"Samakan saldo awal BRI supaya akhir September = Rp 730.500"**. Saldo awal + semua baris harus sama dengan saldo akhir; kalau tidak, impornya ditolak dan tidak ada yang tersimpan.
- **Impor ulang tidak menggandakan**: tiap baris bank menyimpan pengenalnya, jadi file yang sama atau periode yang tumpang tindih (riwayat Jago vs laporan bulanan) hanya tercatat sekali; transaksi yang sudah dicatat sendiri (nominal & kantong sama, ±1 hari) dipertahankan dan ditautkan.
- **Pindah antar rekening sendiri** dikenali (nomor rekening lawan, atau nama sendiri ke e-wallet seperti "Top Up Shopee") dan dicatat sekali sebagai pindah kantong, juga bila rekening koran pasangannya baru diimpor belakangan; biaya BI-Fast menempel sebagai biaya admin transfernya.
- **Bunga harian digabung** jadi satu pemasukan per bulan per rekening ("Bunga Sep 2026 (30 hari) · kotor Rp 480, pajak Rp 40").
- **Kantong-kantong Jago jadi simpanan** di dalam kantong Jago (pindah antar kantong Jago = pindah antar simpanan), dan **deposito di rekening koran SeaBank** ditawarkan dibuat ("Buat deposito Promo 3 bulan, 6%, Rp 5 jt?").
- **Tanda "Perlu dilengkapi"** untuk baris rekening koran yang belum jelas kategori/merchant-nya (pembayaran e-wallet/QRIS, transfer ke/dari orang): tetap tercatat dan ikut saldo sebagai Lainnya, bertanda di daftar & detail, dan bisa disaring di Riwayat (chip **Perlu dilengkapi**). Tanda hilang begitu transaksinya diedit.
- **Lengkapi transaksi dari screenshot & struk** (SPEC-lengkapi). Screenshot ShopeePay atau struk yang cocok dengan transaksi yang sudah tercatat (nominal "Kamu Membayar"/total struk − voucher, tanggal, kantong sumber dananya) tidak dicatat lagi: kartu **"Lengkapi transaksi ini?"** menunjukkan transaksinya ("ShopeePay · −Rp 32.500 · 3 Sep · SeaBank") dan yang akan berubah — merchant, jam, kategori (menggantikan Lainnya), keterangan/rincian barang, Order SN atau nomor bon — dengan **Lengkapi** / **Catat sebagai baru** / **Batal**. Nominal, tanggal, dan kantongnya tidak pernah diubah; tanda Perlu dilengkapi hilang; bisa diurungkan. Screenshot lalu struk (atau sebaliknya) masing-masing mengisi bagiannya.
- **Cashback ShopeePay** dari screenshot dicatat sebagai cashback transaksinya di kantong **ShopeePay** (tempat cashback dikreditkan); bila kantongnya belum ada, ditawarkan dibuat.
- **Unggah banyak gambar sekaligus** (galeri, seret-lepas, maks. 50): diproses berurutan di latar, lalu satu ringkasan "38 struk: 34 melengkapi transaksi, 2 dicatat baru, 2 perlu dicek". Yang pasangannya pasti langsung dilengkapi (bisa diurungkan dari ringkasan); beberapa baris SeaBank sebayar di hari yang sama dipasangkan menurut urutan jam gambarnya; yang ragu menunggu di Belum selesai dengan pilihan **Lengkapi: …** per transaksi.
- **Gambar yang sama dikirim dua kali** dikenali (isi gambar, Order SN, nomor bon — struk digital bahkan dari nama berkasnya, tanpa AI): "Struk ini sudah dipakai untuk melengkapi …", tidak dicatat lagi.

### Diubah
- **"Sepertinya ini sudah tercatat. Catat lagi?"** mendapat pilihan ketiga **Lengkapi yang sudah ada**: isi gambar baru dipindah ke transaksi lama, tanpa transaksi baru.
- **Struk dengan voucher/poin**: yang tercatat kini yang benar-benar dibayar (Total Belanja − voucher), sama dengan potongan di rekening.
- **Impor rekening koran**: penempatan deposito yang depositonya sudah dibuat manual dengan "Sudah termasuk" kini ditautkan ke pindah kantong pembuatannya (dulu jadi pindah kantong kedua dan saldo SeaBank berkurang dua kali); baris tanpa jam (SeaBank) tampil sesuai urutan rekening koran.
- **Tombol kembali HP/browser menutup lembar yang terbuka lebih dulu** (form, pilihan, konfirmasi, lembar Catat), bukan meninggalkan halamannya. Kalau isiannya sudah diubah, "Buang perubahan?" muncul dulu dan **Batal** membiarkan lembarnya tetap terbuka. Lembar yang ditutup lewat tombol, Esc, atau ketuk di luar tidak meninggalkan langkah kembali yang sia-sia.
- **Hasil evaluasi deposito bisa diurungkan** dari pesannya (Sesuai, Isi yang diterima, Cairkan sekarang): bunga/pencairannya dihapus dan periodenya kembali menunggu dicek. Hasil yang berselisih dengan perhitungan kini tampil sebagai peringatan, bukan sukses.
- **Kartu "Lengkapi transaksi ini?"**: **Lengkapi** jadi tombol utama selebar kartu, **Batal** dan **Catat sebagai baru** sebaris di bawahnya; judulnya biru (belum ada yang tersimpan), dan "Melengkapi…" tampil selama diproses.
- **Pratinjau impor rekening koran**: saldo akhir yang tidak sama dengan bank tampil sebagai peringatan dengan tawaran "Samakan saldo awal…" tepat di bawahnya; pilihan "Mungkin sudah tercatat" kini daftar pilihan yang terbaca utuh (jam di depan), bukan menu tarik-turun yang terpotong; nominal minus ditulis "−Rp".
- **Form simpanan/deposito**: pilihan Tabungan/Deposito, "Sudah termasuk…?", chip tenor, dan Hari/Bulan sejajar dengan isian lain; pratinjau bunga tampil tepat di bawah tenor; pajak bunga dilipat di **Lanjutan**; sesudah menyimpan muncul kabar "Deposito “…” dibuat di BCA."
- **Profil → Kantong**: baris induk yang isinya tampil di bawahnya cukup menulis "Saldo sendiri Rp 500.000 · 1 simpanan"; nama simpanan boleh dua baris.
- **Lencana "Perlu dilengkapi"** berikon dan berwarna peringatan, tetap terlihat di baris yang sedang dipilih; catatan "Perlu dilengkapi" di detail transaksi menyebut bisa dilengkapi dengan mengunggah struk atau screenshot.

### Diperbaiki
- **Kotak centang "Ganti kategori ke …" dan pilihan transaksi di kartu Lengkapi** terlalu kecil (24px) dan berdempet; kini setinggi baris pilihan biasa (48px).
- **Tombol yang difokus di form panjang tidak lagi tertutup** bilah Batal/Simpan di layar HP.
- **Isi bunga yang diterima dikosongkan lalu disimpan** tidak lagi tercatat Rp 0 diam-diam: muncul "Isi nominalnya, boleh Rp 0."
- **Kontras & area sentuh**: tombol aksi snackbar ("Riwayat", "Lihat") kini 4,9:1 dan 48px; tombol "Catat transaksi" di sidebar 4,7:1; tombol segmen dan pilihan jawab di obrolan ("Lengkapi yang sudah ada", "Ya, catat lagi", "Bukan, buang", "Cek sekarang", "Urungkan", "Lihat") punya area sentuh ≥ 44px.
- **Lembar "Hasil unggah"**: tombol Urungkan tidak lagi memakan separuh baris sehingga keterangan perubahannya terjepit.
- **Riwayat di HP**: chip filter yang aktif (mis. "Perlu dilengkapi · 4") digeser ke dalam pandangan, tidak tersembunyi di ujung baris chip.

## [2.11.0] — 2026-11-06

### Ditambah
- **Simpanan: deposito & pocket di dalam rekening** (SPEC-simpanan). Profil → Kantong → Tambah → **Simpanan**: pilih tempatnya (mis. SeaBank), Tabungan/pocket atau Deposito, dan saldonya. "Sudah termasuk di saldo SeaBank?" (bawaan ya) mencatatnya sebagai pindah dari SeaBank, jadi saldo gabungannya tetap sama dengan aplikasi bank. SeaBank tampil **Rp 2.500.000** dengan rincian "Rp 500.000 + Deposito Rp 2.000.000", dan simpanannya menjorok di bawahnya.
- **Deposito dengan bunga, pajak, dan jatuh tempo.** Isi bunga per tahun, tenor (14 hari, 1/3/6/12 bulan, atau angka sendiri dalam hari/bulan), tanggal mulai, pajak (bawaan 20%, 0% sampai pokok Rp 7,5 jt), dan apa yang terjadi saat jatuh tempo: sekali saja, diperpanjang tanpa bunga, atau diperpanjang dengan bunga. Pratinjaunya langsung: "Jatuh tempo 6 Des 2026 (30 hari) · bunga ± Rp 7.397 · pajak Rp 0 · bersih Rp 7.397".
- **Kartu "Deposito jatuh tempo" di Beranda** dan push di hari jatuh temponya. Ketuk **Sesuai**, atau **Isi yang diterima** kalau bank memberi lain; baru setelah itu bunganya dicatat (Bunga/Investasi, bukan penghasilan), pokoknya kembali atau diperpanjang, dan selisihnya ditampilkan: "Bank memberi Rp 7.350, beda −Rp 47 dari perhitungan." Deposito yang sudah cair hilang dari daftar; riwayat periodenya tetap ada di detail deposito.
- **Cairkan sekarang** untuk deposito yang diambil sebelum jatuh tempo (isian bunga, bawaan Rp 0): saldonya kembali ke rekeningnya.
- **Tujuan tabungan "Disimpan di"** kantong lain (opsional). Dana darurat yang uangnya tetap di BCA kini ikut saldo gabungan BCA, jadi BCA tampil sama dengan m-banking; halaman Tujuan menulis "di BCA". Mengubahnya tidak memindahkan uang.

### Diubah
- **Pilihan kantong** (Catat, Ubah transaksi, Pinjamkan, Bayar cicilan) menulis pocket bersama tempatnya: "Pocket Liburan · di SeaBank". Deposito tidak pernah jadi pilihan — tidak sebagai sumber bayar, tempat pemasukan, maupun tujuan pindah kantong; ketikan "pakai deposito" ditanyakan kantongnya.
- **Total aset di Beranda** menggabungkan simpanan dan tujuan yang disimpan di sebuah kantong ke baris kantong itu, dengan rinciannya. Totalnya tidak berubah.
- **Menghapus simpanan** mengembalikan saldonya ke kantong tempatnya dulu ("Rp 300.000 kembali ke SeaBank, lalu simpanan ini dihapus."). Kantong yang masih berisi simpanan tidak bisa dihapus; tujuan yang disimpan di sana jadi terpisah.
- **Tanya AI** tahu isi tiap kantong: simpanan dan tujuan di dalamnya, saldo gabungannya, serta bunga, jatuh tempo, dan perkiraan bunga bersih deposito. "Berapa saldo SeaBank?" dijawab dengan saldo gabungannya lebih dulu (sama dengan aplikasi bank), lalu rinciannya; tanggal ditulis "6 Desember 2026".
- **Baris "Disisihkan ke tujuan"** di Profil → Kantong menyebut tempat tujuan yang disimpan di kantong lain ("1 tujuan · disimpan di BCA") dan tidak lagi menampilkan Rp 0 bila semua tujuan disimpan di kantong lain.
- **Pesan galat form selalu terlihat penuh**, tidak tertutup bilah Batal/Simpan di layar HP; lembar yang dibuka dengan sentuhan tidak lagi memperlihatkan garis fokus di tombol pertamanya.

## [2.10.0] — 2026-11-06

### Ditambah
- **Kantong orang, kartu kredit, dan tujuan tabungan bisa dihapus** (SPEC-perbaikan-temuan). Konfirmasinya menyebut dampaknya: transaksi yang tetap tercatat tanpa kantong itu, dan saldo yang ikut hilang dari Utang & Piutang atau Total aset. Saldo kantong lain tidak berubah.
- **Kartu kredit bisa diubah dan punya "Jatuh tempo tiap tanggal"** (1–31). Pengingat tagihan kini benar-benar terkirim tiap bulan (3 hari dan sehari sebelumnya), hanya bila ada tagihan.

### Diperbaiki
- **Bayar tagihan kartu kredit yang belum terdaftar tidak lagi jadi piutang palsu** (SPEC-tagihan-cicilan). "bayar tagihan cc Mandiri 200rb dari bca" padahal kartu Mandiri belum ada sebelumnya membuat kantong orang "Kartu kredit Mandiri" dan menambah Piutang Rp 200.000. Kini tidak ada kantong yang dibuat diam-diam: catatannya masuk "Belum selesai" dan bertanya "Kartu kredit Mandiri belum terdaftar. Bayar ke kartu yang mana?", dengan pilihan kartu kreditmu yang sudah ada, **+ Tambah Kartu kredit Mandiri** (kartunya dibuat dan tagihannya langsung lunas oleh pembayaran ini), atau **Hapus catatan**. Pinjaman ke orang baru ("minjemin budi 200rb") tetap membuat kantong orang seperti biasa.
- **Nomor cicilan tidak lagi loncat karena catatan yang belum selesai.** Bayar cicilan yang masih menunggu jawaban "Pakai kantong apa?" sempat dihitung sudah dibayar: pembayaran berikutnya tercatat "Cicilan 3/3" padahal baru cicilan ke-2, dan rencananya tampil Lunas. Kini hanya pembayaran yang sudah tercatat yang dihitung (di Utang & Piutang, Beranda, Tanya AI, dan saat mencatat), dan nomor catatan yang belum selesai baru ditetapkan begitu catatannya selesai. Kalau rencananya keburu lunas, uangnya tetap tercatat sebagai pengeluaran dengan keterangan "Rencana cicilan “…” sudah lunas".
- **Rencana cicilan dari ketikan paylater memakai nama barangnya**: "beli sepatu 300rb pakai spaylater 3x" jadi rencana "Sepatu", bukan "Belanja Shopee PayLater".
- **Jam tidak lagi ditanyakan untuk kantong yang saldonya berlaku sejak 00.00**, karena semua jam di hari itu memang ikut terhitung.
- **"bayar cicilan spaylater sepatu" tertaut ke rencananya** walau nama barang dan penyedianya disebut sekaligus. Sebelumnya tersimpan sebagai pengeluaran Lainnya dengan keterangan "Rencana cicilan … belum dicatat".
- **Bayar tagihan kartu kredit lebih dari tagihan di aplikasi** kini memperingatkan "Lebih Rp X dari tagihan di aplikasi" dan menawarkan **Catat selisihnya sebagai biaya kartu** (biasanya bunga, iuran, atau belanja kartu yang belum dicatat) atau **Simpan saja**. Kartu yang kelebihan bayar tampil "Kelebihan bayar Rp X", bukan Rp 0.
- **Transaksi yang dipecah tampil benar di Riwayat yang disaring**: kartunya hanya berisi bagian yang cocok ("Bagian dari Rp 15.000 · Rp 10.000"), dan total hari/bulan sama dengan kartu yang tampil. "N transaksi" dan "Muat lagi" menghitung per transaksi, bukan per bagian; Beranda selalu menampilkan 5 transaksi terakhir, dengan total "Hari ini" yang sebenarnya.
- **Pecah dan gabung transaksi tersimpan sekaligus.** Kalau gagal di tengah, tidak ada yang berubah, jadi jumlah bagian dan saldo tidak bisa bergeser.
- **Tautan dari Analitik ke Riwayat menunjukkan angka yang sama.** Merchant disaring persis (chip "Merchant: X"), bukan pencarian kata, dan pembelian yang dibayar dari tujuan tabungan disembunyikan (chip "Tanpa dari tujuan tabungan", bisa dilepas).
- **Analitik & metode budgeting:** proyeksi dibandingkan dengan jatah pengeluaran metode yang aktif, bukan budget per kategori; status "Hampir habis · sisa Rp X" mulai di 80% di kartu budget maupun metode, dengan ikon (bukan warna saja); bulan lampau memakai saran penghasilan bulan itu sendiri; Zero-Based tanpa penghasilan menampilkan "Atur penghasilan dulu".
- **Tanya AI:** jawaban dari ringkasan bulan ikut tombol "Buka Analitik", dan pertanyaan isi satu tujuan tabungan (mis. dana darurat) dijawab dengan saldo tujuan itu saja, bukan jumlah semua tujuan.
- **Tujuan tabungan tidak lagi muncul sebagai sumber uang** di Pinjamkan, Bayar tagihan, Bayar cicilan, dan Sisihkan (uangnya dipakai lewat "Pakai"). Total aset tetap menghitungnya.
- **Nama kantong tidak boleh kembar beda huruf** ("bca" dan "BCA"), dan pesannya menyebut di mana nama itu dipakai ("… untuk Teman di Utang & Piutang").
- **Isian tanggal:** tenggat tujuan baru paling cepat hari ini; jatuh tempo pinjaman tidak boleh sebelum tanggal pinjam; kartu kredit baru berlaku sejak jam sekarang, jadi belanja kartu sebelumnya di hari itu tidak terhitung dua kali.
- **Catat:** ketikan yang tidak terbaca Groq (mis. nominal 0) dicoba sekali lagi lewat Gemini sebelum jadi catatan belum selesai; "↩ Batalkan perubahan" tidak muncul lagi untuk transaksi yang sudah dibatalkan; tanggal "Dihapus otomatis" memakai WIB; hitung mundur menulis "Menutup dalam 8 detik"; pembayaran cicilan tidak lagi dipakai untuk mengingat kategori merchant.
- **Halaman masuk tepat di tengah di tablet dan desktop.** Halaman masuk, reset password, mulai, dan 404 sebelumnya bergeser ke kanan (40 px di tablet, 120 px di desktop) karena menyisakan ruang untuk navigasi samping yang tidak ada di halaman itu.
- **Kartu kredit menampilkan jatuh temponya walau tanpa tagihan** ("Tidak ada tagihan · jatuh tempo 30 Nov"), supaya terlihat isiannya tersimpan.
- **Tanya AI menghitung satu merchant secara persis.** "Berapa belanja di Kopi Kenangan?" tidak lagi ikut menghitung merchant yang namanya mirip, dan tombol "Lihat di Riwayat"-nya memakai saringan merchant yang sama.
- **Transaksi tanpa merchant tidak lagi bertuliskan "Tanpa nama"** di Beranda, Riwayat, dan detail; judulnya nama kategori ("Makan"), atau "Pindah kantong".
- **"pakai cc mandiri" langsung tercatat dari kartu "Kartu kredit Mandiri"**, tanpa ditanya kantongnya.
- **"Dari kantong" di Pinjamkan dan Bayar tagihan bawaannya kantong yang saldonya terbesar**, bukan Tunai yang bisa Rp 0.
- **Tombol "Lihat di Riwayat" dari Tanya AI untuk pertanyaan pengeluaran membuka tab Keluar.**
- **Profil tetap terbaca saat panel Tanya AI terbuka di tablet/laptop** (turun ke satu panel seperti Riwayat), dan keterangan jatuh tempo/cicilan di Utang & Piutang tidak lagi terpotong di HP.
- **Lain-lain:** Riwayat turun ke satu panel saat panel Tanya AI terbuka di layar yang tidak cukup lebar, dan kartu bagian pecahan yang dibuka ditandai terpilih; subjudul Budget di Profil mengikuti metode yang aktif; di tablet dan desktop chip filter membungkus ke baris berikutnya alih-alih terpotong, dan ring fokus tombol × tidak lagi menimpa judul; ekspor CSV menulis kategori pindah kantong "Pindah kantong".

### Diubah
- **Dokumen spec pindah ke `docs/specs/`**, dengan indeks di `docs/specs/README.md`. Semua spec disinkronkan dengan kode 2.9.0 (1 Nov 2026); sejak itu spec yang jadi acuan, dan perubahan perilaku ditulis di spec dulu.
- **Skenario UAT** (uji penerimaan per perjalanan pengguna) disimpan di `docs/uat/`, beserta hasilnya; yang pertama untuk perbaikan ini.
- **Script balikan enkripsi dihapus** (`supabase/rollback/`): sudah tidak cocok dengan skema. Pemulihan memakai backup Supabase.

## [2.9.0] — 2026-10-31

### Diubah
- **AI Catat mengenali nama kantong & tujuan tabunganmu** (SPEC-ai-kantong). "sisihkan 200rb dari bca ke Liburan" atau "nabung 500rb ke dana darurat pakai gopay" langsung tercatat sebagai pindah kantong yang benar, tanpa ditanya "Pindah ke kantong mana?". Pada 18 kalimat uji, ketepatannya naik dari 31/36 menjadi 35/36; kalimat pindah kantong 12/12.

### Diperbaiki
- **Mencatat beberapa transaksi beruntun lewat teks tidak lagi berakhir jadi "nggak berhasil dibaca".** AI utama (Groq, paket gratis) hanya kuat ±1 catatan per menit per model; bila sedang penuh, teks kini dibaca Gemini. Aturan khusus struk juga tidak lagi dikirim untuk teks ketikan, jadi tiap catatan memakai ±28% lebih sedikit kuota.

## [2.8.1] — 2026-10-31

### Keamanan
- **Transaksi tidak bisa lagi merujuk data akun lain.** Sebelumnya, siapa pun yang tahu id transaksi atau kantong milik orang lain (mis. dari tautan `/transactions/<id>`) bisa memasangnya di transaksinya sendiri sebagai bagian pecahan, ikutan, atau kantong, lalu membaca merchant dan nama kantong pemiliknya. Kini database menolak rujukan ke transaksi, kantong, atau rencana cicilan milik akun lain. Tidak ada data lama yang terkena (sudah diperiksa).

## [2.8.0] — 2026-10-31

### Ditambah
- **AI menawarkan pecah struk campuran** (SPEC-tawar-pecah). Struk Indomaret berisi beras, sabun, dan cokelat kini ditawari dipecah: "Belanja harian Rp 70.000 · Makan Rp 17.500". Tawarannya muncul di kartu hasil Catat dan di atas halaman detail, sampai dipecah atau ditutup.
  - **Pecah** membuka lembar "Pecah transaksi" yang sudah terisi; tidak ada yang berubah sebelum Simpan.
  - Diskon, PPN, dan biaya layanan dibagi aplikasi secara proporsional, jadi jumlah bagiannya selalu pas dengan yang dibayar.
  - Hanya untuk struk dengan barang beda kategori. Teks ketikan tidak ditawari. Tawaran hilang sendiri kalau nominal transaksinya diubah.
  - Nama barang di usulan disimpan terenkripsi, seperti keterangan transaksi.
- **Dua kelompok baru: Pengembangan diri dan Tak terduga** (SPEC-kelompok-baru), untuk metode 6 Jars dan Kakeibo. Bisa dipilih di Edit transaksi, Pecah transaksi, Profil → Kategori, dan filter Riwayat.
  - Kategori bawaan baru **Pendidikan** (kelompok Pengembangan diri). Akun yang sudah punya kategori bernama Pendidikan tidak mendapat duplikat.
  - AI memberi kelompok Pengembangan diri untuk kursus, buku, dan seminar, dan Tak terduga hanya bila disebut mendadak/darurat/rusak.
  - Di metode 50/30/20, 80/20, 70/20/10, dan Kustom keduanya dihitung Kebutuhan, jadi angkanya tidak berubah. Kustom tetap empat isian persen.
- **Empat metode budgeting baru** (SPEC-metode-lanjutan), di Profil → Budget, Analitik, Beranda, dan Tanya AI. Tabungannya dihitung dari uang yang **benar-benar disisihkan** (pindah ke tujuan tabungan dan beli emas/reksadana), bukan sisa di rekening.
  - **Zero-Based:** target per kategori ditambah target tabungan; "Belum dialokasikan" menunjukkan penghasilan yang belum diberi tugas sampai Rp 0.
  - **Pay Yourself First:** atur persen tabungan (bawaan 20%), sisanya bebas. Setelah gajian, Beranda menampilkan **"Belum disisihkan"** dengan tombol **Sisihkan** sampai tabungannya tercapai.
  - **6 Jars:** kebutuhan 55%, hiburan, pendidikan, tabungan jangka panjang, kebebasan finansial masing-masing 10%, berbagi 5%.
  - **Kakeibo:** empat pos tanpa jatah (bertahan hidup, pilihan, budaya, ekstra), target tabungan, dan "Bisa dibelanjakan". Mulai tanggal 25 dan di bulan yang sudah lewat, Analitik punya tombol **Refleksi** yang meminta Tanya AI merangkum bulan itu dalam empat poin.
- **Strategi pelunasan utang: Snowball atau Avalanche** (SPEC-pelunasan) di Utang & Piutang, berjalan bersama metode budget apa pun. Muncul kalau ada dua utang atau lebih (pinjaman orang, kartu kredit, sisa cicilan).
  - **Snowball:** sisa terkecil dulu. **Avalanche:** bunga tertinggi dulu. Yang pertama ditandai **Fokus**; "Uang ekstra per bulan" menunjukkan ke mana uang tambahan sebaiknya pergi.
  - Bunga per bulan (opsional) bisa diisi saat menambah kartu kredit atau cicilan, dan lewat aksi baru **Atur bunga** untuk orang, kartu, dan cicilan (termasuk cicilan dari belanja paylater).
  - Tanya AI bisa menjawab "utang mana dulu?" sesuai strategi pilihan.

### Diubah
- **"Disisihkan ke tujuan" kini setoran bersih:** uang yang ditarik lagi dari tujuan tabungan ke kantong biasa dikurangkan, dan pindah antar tujuan tidak dihitung.
- Nama kelompok yang panjang di kartu budget turun baris, tidak terpotong.
- **Pembelian dari tujuan tabungan tidak lagi dihitung sebagai pengeluaran bulan itu** (SPEC-analitik-tujuan). HP Rp 10 jt yang dibayar dari "Tabungan HP" tidak membuat proyeksi melonjak, tidak jadi "Paling boros" atau "Belanja naik Rp 10 jt", dan tidak ikut di kategori, merchant teratas, tren 6 bulan, maupun budget per kategori.
  - **Analitik** menampilkannya di baris sendiri, **"Dari tujuan tabungan"**, di bawah Keluar. Mengetuknya membuka Riwayat pembelian itu.
  - **Beranda** (pengeluaran bulan ini) dan **Tanya AI** memakai angka yang sama. Tanya AI tetap tahu pembelian itu dan menyebutnya terpisah sebagai "dibayar dari tabungan".
  - Riwayat tidak berubah: tetap menampilkan semua transaksi.

## [2.7.0] — 2026-10-27

### Diubah
- **Database dinormalisasi** (SPEC-normalisasi). Tidak ada yang berubah di tampilan; yang berubah cara data disimpan:
  - kategori transaksi, budget, dan rencana cicilan dijaga database: tidak bisa lagi menunjuk kategori yang tidak ada;
  - transaksi tidak lagi menyimpan salinan nama kantong. **Mengganti nama kantong** kini langsung terlihat di semua transaksi lamanya;
  - kolom sisa impor rekening koran dibuang; kolom yang sering dipakai untuk mencari mendapat indeks; waktu terakhir diubah (`updated_at`) dicatat.

### Diperbaiki
- **Kantong yang punya transaksi pindah kantong bisa dihapus lagi.** Sebelumnya gagal dengan "permission denied". Nama kantongnya tetap tertulis di transaksi lama.

## [2.6.0] — 2026-10-27

### Ditambahkan
- **Kategori diingat per merchant.** Transaksi dari merchant yang pernah dicatat langsung memakai kategori transaksi terakhirnya, tidak ditebak ulang AI. Contoh: "WAITENJOY" yang sudah dibetulkan jadi Laundry tidak kembali jadi Makan di unggahan berikutnya; transfer ke "Dnid Ridx Dana" (warteg tanpa akun merchant) tetap Makan.
  - Nama yang dibaca sedikit berbeda tetap dikenali: huruf besar-kecil, tanda baca, nama terpotong, atau kata depan yang hilang ("qwrtz" = "Toko Qwrtz").
  - "Lainnya" tidak ikut diingat, karena tebakan AI yang spesifik lebih berguna.
- **Betulkan sekaligus:** setelah mengubah kategori sebuah transaksi (Edit transaksi atau koreksi di obrolan Catat, mis. "bukan, itu laundry"), aplikasi menawarkan "Ubah juga 4 transaksi WAITENJOY lain jadi Laundry?". Tidak ada yang berubah tanpa persetujuan; bisa diurungkan.
- **Minta lewat Tanya AI:** "waitenjoy itu laundry, tolong betulkan". Tanya AI menjelaskan transaksi mana yang akan berubah dan menampilkan kartu konfirmasi **Ubah** / **Batal**; kategori yang belum ada (mis. Laundry) ikut dibuat. Tanya AI tidak pernah mengubah data sebelum tombol Ubah ditekan, dan hasilnya bisa diurungkan.

### Diperbaiki
- **Tombol kembali mengingat asal halaman.** Utang & Piutang yang dibuka dari Profil kembali ke Profil (dulu selalu ke Beranda); Budget dari "Atur metode" kembali ke Analitik; Tujuan tabungan dari Kantong kembali ke Kantong. Halaman yang dibuka langsung (notifikasi, pintasan, muat ulang) tetap kembali ke induknya.

## [2.5.0] — 2026-10-26

### Ditambahkan
- **Metode budgeting** di **Profil → Budget**: selain budget per kategori, kini bisa memilih **50/30/20**, **80/20**, **70/20/10**, atau **Kustom** (persen sendiri, totalnya harus 100%).
  - **Penghasilan per bulan** dibagi ke kelompok **Kebutuhan, Keinginan, Tabungan, Berbagi**. Angkanya disarankan dari rerata penghasilan 3 bulan terakhir, jadi jatahnya tetap sepanjang bulan walau gajian di akhir bulan; bisa diubah sendiri ("Ubah", lalu "Pakai saran" untuk kembali).
  - **Penghasilan ≠ uang masuk:** hanya kategori pemasukan yang ditandai **"Dihitung sebagai penghasilan"** (Profil → Kategori) yang ikut. Bawaannya Gaji, Bonus/THR, Usaha/Jualan, dan Freelance; pemberian, cashback/refund, bunga, dan lainnya tidak.
  - **Pratinjau pembagian** di atas daftar metode: bilah per persen dan rupiah tiap kelompok dari penghasilanmu, plus penjelasan singkat metodenya. Ikut berubah saat memilih metode atau mengetik persen Kustom. Untuk Per kategori, pratinjaunya membandingkan total target dengan penghasilan.
  - **Analitik** menampilkan realisasi tiap kelompok dibanding jatahnya. Mengetuk satu kelompok membuka Riwayat yang tersaring ke kelompok itu. Tabungan dibaca terbalik: makin besar makin baik.
  - **Beranda** memperingatkan kelompok yang hampir habis atau lewat.
  - **Tanya AI** menjelaskan dengan bahasa metode itu ("Keinginan Rp 10,5 jt, jauh di atas jatah Rp 2,4 jt").
  - Target per kategori yang sudah diisi tetap tersimpan, tinggal dipilih lagi kapan saja.
- **Kelompok** di tiap kategori pengeluaran (Profil → Kategori) dan di tiap transaksi. Contoh: makan di restoran mewah boleh dihitung Keinginan walau kategorinya Makan. Saat mencatat, AI menyarankan kelompoknya bila jelas (fine dining → Keinginan, zakat → Berbagi).
- **Pecah transaksi:** satu belanja campuran bisa dibagi ke beberapa kategori/kelompok, mis. Rp 15.000 di minimarket = sabun Rp 10.000 (Kebutuhan) + kopi Rp 5.000 (Keinginan).
  - Di daftar tetap tampil **satu transaksi** dengan totalnya dan keterangan "2 bagian", jadi tidak terlihat seperti terunggah dua kali.
  - Diatur dari detail transaksi ("Pecah transaksi" / "Atur pecahan"), bisa digabungkan lagi.
  - Mengetik rinciannya langsung di Catat ("15rb di indomaret, 10rb sabun 5rb kopi") otomatis tersimpan terpecah.
- Ekspor CSV mendapat kolom **Kelompok** dan **Pecahan**.
- **Tujuan tabungan** (Profil → Tujuan tabungan): mis. "HP baru Rp 10 jt, Maret 2027".
  - Progres tiap tujuan dan berapa yang perlu disisihkan per bulan agar tercapai tepat waktu.
  - **Sisihkan** = pindah kantong ke tujuan; bisa juga lewat Catat: "sisihkan 500rb dari BCA ke HP baru". **Pakai** = bayar dari tujuan.
  - Belanja yang dibayar dari tujuan **tidak menghabiskan jatah bulan itu**; kartu metode menampilkannya terpisah ("Dibayar dari tujuan: HP baru"), begitu juga yang disisihkan bulan ini.
  - Belanja lama yang ternyata dari tabungan: di detail transaksi pilih **"Dibayar dari tujuan tabungan"**. Saldo kantong asalnya tidak berubah; bisa dibatalkan.
  - Tanya AI tahu belanja mana yang dari tabungan, jadi "kenapa bulan ini boros?" tidak lagi menyalahkan pembelian itu.
  - Profil → Kantong menampilkan total yang disisihkan ke tujuan; total aset tetap menghitungnya.

### Diubah
- **Lend & Borrow** kini bernama **Utang & Piutang** (Lend → Piutang, Borrow → Utang).

## [2.4.0] — 2026-10-25

### Ditambahkan
- **Arah bukti transfer.** Bukti transfer kiriman orang lain kini tercatat sebagai **pemasukan**, bukan pengeluaran.
  - **Cara memutuskan:** aplikasi mengenali kamu dari nama di rekening (pengirim atau penerima) atau dari kantongmu (bank penerima atau pengirim).
  - **Kalau belum jelas,** Catat bertanya *"Ini kamu yang kirim ke …, atau terima dari …?"*. Jawaban pertama menyimpan namamu, jadi berikutnya tidak ditanya lagi.
  - Nama yang dikenali bisa dilihat, ditambah, dan dihapus di **Profil → Nama di rekening**.
- **Cerita di balik transaksi:** setelah mencatat, kartu "Tersimpan" menawarkan **"+ Tambah cerita"** ("traktir teman", "kado nikahan"). Ceritanya tersimpan di Keterangan. Catatan yang ditulis orang di struk/bukti transfer ("Bayar arisan Oktober") juga terisi sendiri.
- **Tanya AI menjelaskan "kenapa"** memakai cerita itu: "kenapa bulan ini boros?" dijawab dengan transaksi besarnya beserta alasannya.
- Tombol **Tanya AI juga di Beranda**. Di layar lebar panelnya tetap terbuka saat membuka tautan "Lihat di Riwayat"; di HP obrolannya tetap ada saat dibuka lagi.
- **Urungkan hapus:** setelah menghapus transaksi, snackbar menampilkan "Urungkan". Transaksi beserta cashback/biaya adminnya kembali persis seperti semula.

### Diubah
- **Tanya AI jauh lebih cepat** untuk pertanyaan perbandingan ("bandingin sama bulan lalu", "selisihnya berapa"): dari ±20 detik jadi ±3 detik. Ringkasan bulan yang sedang dilihat kini dihitung di depan.

### Diperbaiki
- **Hasil "Bagikan" langsung tampil.** Struk dari e-wallet yang diproses di latar langsung muncul di Riwayat, atau sebagai titik di tombol + kalau perlu dicek, tanpa refresh. Kembali ke aplikasi juga menyegarkan data.
- **Ketikan di Catat tidak hilang** saat lembarnya ditutup (seperti draf), juga setelah aplikasi ditutup. Draf terhapus begitu dikirim.

## [2.3.1] — 2026-10-25

### Diubah
- **Pesan salah di form tampil di bawah isian yang salah**, bukan satu pesan di bawah form. Isian itu langsung difokus (dan digulir ke sana), garisnya merah, dan pesannya hilang begitu isiannya dibetulkan. Berlaku di Catat manual, Edit transaksi, Kantong, Kategori, Budget, pinjaman, kartu kredit, cicilan, dan password baru. Galat jaringan/server tetap di bawah form.
- Keterangan di bawah isian (mis. daftar syarat password) tetap tampil saat ada pesan salah, karena sering justru menjelaskan cara membetulkannya.
- Pembaca layar: pesan salah & keterangan kini dibacakan sebagai keterangan isian (`aria-describedby`, `aria-invalid`), bukan ikut menjadi nama isian.

## [2.3.0] — 2026-10-25

### Ditambahkan
- **Tempel gambar** (Ctrl+V) di kolom Catat: tangkapan layar atau gambar yang disalin langsung dilampirkan seperti foto dari galeri. Teks biasa tetap ditempel seperti biasa.
- **Halaman offline**: membuka aplikasi tanpa internet kini menampilkan "Kamu sedang offline" (bukan halaman dinosaurus browser), dan halaman tadi terbuka sendiri begitu sinyal kembali.
- **"Buang perubahan?"**: menutup form yang sudah diisi (lewat Batal, kembali, Esc, atau ketuk di luar) bertanya dulu. Berlaku di form Catat manual, Edit transaksi, Kantong, Kategori, pinjaman, kartu kredit, dan cicilan. Form yang belum diubah tetap langsung tertutup.

### Diubah
- Di layar lebar, lembar **Catat** lebih lebar (640px, sama dengan pop-up besar lain).
- Margin samping isi 24px mulai layar 600px (panduan One UI: minimal 24dp). Di HP tetap 16px.

### Diperbaiki
- **Aksesibilitas** (dari review UI/UX Pro Max):
  - Di dua panel, judul panel detail kini h2, jadi tiap halaman punya satu judul utama untuk pembaca layar.
  - Elemen yang difokus dengan Tab tidak lagi tertutup baris aksi yang menempel atau navigasi bawah.
  - Chip filter, chip saran, dan pegangan lembar Catat punya area sentuh 48dp tanpa mengubah tampilannya. Begitu juga tombol kirim Tanya AI, pilihan emoji & warna, dan "Lupa password?".

## [2.2.0] — 2026-10-25

### Ditambahkan
- **Tampilan layar lebar** untuk tablet, Galaxy Z Fold, dan desktop, mengikuti panduan layar lebar & foldable Samsung. Di HP tidak ada yang berubah.
  - Mulai 600px, navigasi bawah pindah ke **rail di kiri** dengan tombol + di atas. Mulai 1200px rail menjadi **sidebar berlabel**, dan Lend & Borrow mendapat item sendiri.
  - Mulai 840px, **Riwayat** berisi daftar dan detail berdampingan: klik transaksi, detailnya terbuka di kanan tanpa kehilangan daftar dan filter. **Profil** berisi menu di kiri dan halamannya di kanan. **Beranda** dan **Analitik** menampilkan kartu dalam dua kolom.
  - Lembar seperti Catat dan form lain tampil sebagai **pop-up di tengah**, bukan layar penuh.
  - **Tanya AI** menempel sebagai panel di kanan, sehingga grafik Analitik tetap terlihat sambil bertanya.
  - Fold dibuka atau dilipat tidak menghapus ketikan, obrolan, atau detail yang sedang dibuka.
- **Seret foto struk** ke aplikasi (desktop, layar terpisah di tablet/Fold): fotonya langsung diproses seperti foto dari "Bagikan".
- Efek hover untuk mouse di desktop.

## [2.1.0] — 2026-10-25

### Ditambahkan
- **Tanya AI** di Analitik: tanya soal keuanganmu dengan bahasa sehari-hari ("Kenapa bulan ini boros?", "Total kopi bulan ini?", "Utangku ke siapa aja?"). Bisa juga "kalau Laku6 tidak dihitung…", "transaksi di atas 1 juta", dan "bagaimana kondisi keuanganku". Angkanya diambil langsung dari catatanmu; selisih & persen dihitung kalkulator, bukan ditebak AI, dan nominal di jawaban diperiksa, dengan tombol untuk membuka Riwayat/Analitik yang sesuai. Obrolan tidak disimpan.
- **Analitik per bulan**: pilih bulan (‹ Oktober 2026 ›), ringkasan dibanding bulan lalu, **sorotan** (proyeksi akhir bulan, hari paling boros, paling sering, kategori yang paling naik), pengeluaran per kategori bulan itu (bukan lagi rata-rata 3 bulan), dan **merchant teratas**. Hampir semua baris bisa diketuk untuk membuka Riwayat yang sudah tersaring.
- **Filter Riwayat**: chip **Tanggal** (Hari ini, 7 hari, Bulan ini, Bulan lalu, atau pilih rentang), **Kantong** (asal atau tujuan), dan **Kategori**, bisa digabung dan tersimpan di alamat halaman. Riwayat kini dikelompokkan **per bulan** dengan total keluar & masuk untuk seluruh hasil filter; jumlah dan totalnya juga tampil di bawah judul.
- **Navigasi 5 tab**: Beranda · Riwayat · + · Analitik · Profil.
  - **Analitik** berisi ringkasan bulan, tren, komposisi kategori, budget, dan streak (dulu di Beranda).
  - **Profil** (dulu Pengaturan dari menu ⋮) ada di `/profil`, dengan kartu akun di atasnya.
  - Beranda kini fokus ke 5 transaksi terakhir & yang perlu perhatian, termasuk kartu **Budget hampir habis**.
  - Judul besar Beranda bisa diketuk untuk membuka Analitik.
- **Pintasan aplikasi**: tekan lama ikon aplikasi untuk langsung ke Catat, Riwayat, atau Analitik.
- Ekspor CSV memberi umpan balik: "Menyiapkan file…", lalu snackbar dengan tombol Bagikan.
- Cashback & biaya admin selalu tepat di bawah transaksi induknya.
- **Deteksi duplikat**: transaksi dari foto/teks yang sama persis dengan yang sudah tercatat (nominal, jenis, tanggal, jam, kantong) ditanya dulu "Catat lagi?". Pilih **Ya, catat lagi** atau **Bukan, buang**.
- **Struk dibaca Gemini Flash-Lite** dari gambar yang dikompres (1080px). Lebih tepat (diskon, paylater, nominal besar di atas) dan lebih cepat; OCR + Groq tetap jadi cadangan. Foto kamera dikecilkan sebelum diunggah.
- **Catat sebagai obrolan.** Kalau AI kurang yakin, ia langsung bertanya di
  lembar Catat — kantong lewat pilihan, nominal lewat kolom ketik, atau minta
  diceritakan — lalu transaksinya tersimpan. Lembar Catat membesar sendiri
  saat ada pertanyaan atau foto, dan bisa ditarik kecil/besar.
- **Belum selesai**: catatan yang belum dijawab menunggu di sini (titik
  oranye di tombol +, kartu di Beranda), lengkap dengan foto struknya supaya
  ingat itu transaksi apa. Diingatkan lewat notifikasi sehari dan seminggu
  kemudian; lewat 30 hari dihapus otomatis. Begitu dilengkapi, foto dan
  obrolannya ikut dihapus.
- **Koreksi dengan mengetik** setelah transaksi tersimpan: "eh yang tadi
  pakai BCA", "nominalnya 25rb" — yang berubah diperlihatkan dan bisa
  dibatalkan.
- Foto bisa diberi **keterangan** (mis. "pakai BCA") sebelum dikirim.
- **Bagikan** dari aplikasi lain tetap diproses walau aplikasinya langsung
  ditutup dan HP dikunci; struk yang belum lengkap dikabari lewat notifikasi.
- **Saldo per jam.** Saldo kantong berlaku sejak jam diisi, bukan sejak awal
  hari: transaksi tadi pagi tidak lagi memotong saldo yang diisi siang ini.
  Transaksi punya kolom **Jam** (terisi otomatis; AI membacanya dari struk
  atau "tadi jam 10"). Kalau jamnya belum jelas dan berpengaruh ke saldo,
  ditanya "Tadi itu jam berapa?". Jam tampil di detail dan ikut di ekspor CSV.
- Di obrolan Catat, ketik **"hapus aja"** / **"ga jadi"** untuk membuang
  catatannya, dan jawaban bebas (mis. "nominalnya 40rb" saat ditanya kantong)
  dibaca ulang oleh AI.
- **Paylater = cicilan.** Belanja pakai SPayLater, GoPayLater, Kredivo, dll.
  langsung jadi rencana cicilan (bukan pengeluaran, saldo tidak berubah).
  Kalau berapa kali cicilannya tidak tertera, ditanya "Dicicil berapa kali?".
- **Bayar beberapa cicilan sekaligus**: 1, 2, atau semua sisa (seperti di
  aplikasi paylater); tiap cicilan tercatat sebagai pengeluaran sendiri.

### Diubah
- Satu foto = satu transaksi: kamera sekali jepret, galeri satu gambar.
  Selesai dilengkapi, lembar menutup sendiri setelah hitung mundur (bisa
  langsung "Selesai" atau "Ubah").
- Riwayat dan Beranda hanya menampilkan transaksi yang sudah lengkap.

### Dihapus
- Menu ⋮ di Beranda & Riwayat (isinya pindah ke tab Profil).
- Tab "Perlu dibenerin" di Riwayat (diganti "Belum selesai" di lembar Catat).

### Diperbaiki
- Biaya admin/cashback ikut terhapus saat jenis transaksinya berubah (dulu tertinggal dan memotong saldo).
- Transaksi yang dicatat sebelum jam 07.00 tidak lagi bertanggal kemarin
  (AI dulu memakai tanggal UTC).

## [2.0.0] — 2026-10-22

Lend & Borrow, notifikasi, kantong & budget, dan data transaksi yang
tersimpan terenkripsi. Mayor karena pendaftaran akun sendiri dihapus.

### Keamanan
- Hak akses database diperketat: tidak ada lagi hak TRUNCATE/TRIGGER untuk
  pengguna aplikasi, catatan migrasi tertutup, dan fungsi database hanya bisa
  dipanggil oleh yang memang memakainya.
- Sisa data fitur Telegram (nomor HP, chat_id) dihapus.
- Merchant, keterangan, dan teks asli struk/ketikan disimpan terenkripsi
  (AES-256) di database; kuncinya di Supabase Vault. Backup database yang
  bocor tidak memperlihatkan isinya. Tampilan dan pencarian tetap sama.
- Header keamanan: halaman tidak bisa dibingkai situs lain, skrip hanya dari
  aplikasi sendiri, kamera hanya untuk aplikasi ini.

### Ditambahkan
- **Ekspor data** (Pengaturan → Ekspor data): semua transaksi diunduh sebagai
  file CSV untuk cadangan atau diolah di spreadsheet.
- **Notifikasi** (Pengaturan → Pengingat harian), tiap jam 19.00: cicilan dan
  Lend & Borrow yang jatuh tempo 3 hari lagi atau besok (dan cicilan yang
  kemarin terlewat), serta pengingat kalau hari ini belum mencatat apa pun.
  Di iPhone hanya jalan kalau aplikasi dipasang ke Home Screen.
- **Lend & Borrow** (dari Pengaturan atau kartu di Beranda): catat uang yang
  dipinjamkan ke dan dipinjam dari orang lain, bayar sebagian atau lunas,
  dengan jatuh tempo opsional. Tidak dihitung sebagai pemasukan atau
  pengeluaran, dan tidak mengubah Total aset.
- **Kartu kredit:** belanja dicatat seperti biasa dengan kartunya; tagihan
  terlihat di Lend & Borrow dan dibayar dari sana.
- **Cicilan paylater & kartu kredit:** rencana cicilan dengan jadwal per
  bulan; tiap cicilan yang dibayar masuk sebagai pengeluaran bulan itu.
- AI mengenali pinjaman ("minjemin budi 200rb dari bca", "budi balikin 100rb
  ke bca"), tagihan kartu kredit, dan pembayaran cicilan
  ("bayar cicilan spaylater 150rb").
- **Bagikan ke Money Tracker** dari aplikasi lain di Android (setelah
  aplikasi dipasang): screenshot bukti bayar langsung dibaca seperti foto
  struk, dan teks (mis. notifikasi bank) mengisi kolom Catat untuk dicek dulu.
- **Kenalan untuk pengguna baru:** empat langkah singkat setelah masuk —
  cara mencatat, pilih rekening & e-wallet yang dipakai, isi saldonya, lalu
  siap. Bisa dilewati kapan saja.
- **Terasa lebih cepat:** tampilan sementara saat pindah halaman, halaman
  yang baru dibuka tampil seketika saat dibuka lagi (30 detik), dan
  pengecekan sesi tanpa bolak-balik ke server login.
- **Animasi transisi** sesuai panduan One UI: dialog naik dari bawah, halaman
  penuh bergeser, isi halaman muncul halus. Mengikuti setelan "kurangi
  gerakan" di HP.
- Isian nominal memakai **pemisah ribuan** saat diketik (1.500.000).
- Riwayat bisa **memuat transaksi lama** ("Muat lagi") dan menampilkan jumlah
  transaksi yang sebenarnya.
- **Analitik di Beranda:** tren pemasukan & pengeluaran 6 bulan, streak hari
  mencatat, dan transaksi hari ini & kemarin.
- **Kantong** (Pengaturan → Kantong): rekening, e-wallet, dan tunai beserta
  saldo awalnya. Saldo tiap kantong dan **Total aset** tampil di Beranda.
- **Budget** per kategori (Pengaturan → Budget), dengan kartu di Beranda yang
  menguning di atas 80% dan memerah kalau lewat.
- **Kategori sendiri** (Pengaturan → Kategori): tambah, ubah, dan hapus
  kategori, lengkap dengan ikon dan warna. Kategori bawaan boleh dihapus
  kecuali "Lainnya"; transaksinya pindah ke "Lainnya". AI memilih dari
  kategori milikmu.
- **Form sesuai jenis:** pemasukan punya kategori sendiri (Gaji, Bonus/THR,
  Usaha/Jualan, …) dan isian "Dari siapa"; pengeluaran bisa dicatat dengan
  **cashback**; pindah kantong bisa dicatat dengan **biaya admin**.
- Halaman **Pengaturan** dari menu ⋮.
- **Cari** di Riwayat, dan tombol **kembali ke atas** yang muncul sebentar
  saat menggulir.
- Halaman 404 sendiri.
- Bisa **dipasang sebagai aplikasi** (Install app) dengan ikon dan warna gelap.

### Diubah
- Saldo kantong dihitung di database: Beranda, Lend & Borrow, dan Kantong
  tidak lagi mengunduh seluruh riwayat transaksi setiap dibuka.
- Kantong ditandai **emoji** pilihan sendiri, bukan jenis Bank/E-wallet.
  Setiap akun punya kantong **Tunai** bawaan yang tidak bisa dihapus.
- Konfirmasi hapus (transaksi, kantong, kategori) berupa dialog di bawah
  layar: pertanyaan, lalu "Batal | Hapus".
- Tiap transaksi wajib punya kantong. Teks atau struk yang kantongnya tidak
  cocok (mis. kantongnya sudah dihapus) masuk ke **Perlu dibenerin**, dengan
  alasan yang jelas.
- Pilihan kategori dan kantong berupa daftar dari bawah layar, bukan dropdown.
- AI lebih paham pemasukan ("dikasih duit ibu 500k ke bri" kini tercatat
  sebagai pemasukan ke BRI) dan memakai nama bank yang disebut, bukan
  "Transfer".
- Tab "Perlu dibenerin" diberi keterangan singkat.

### Dihapus
- Pendaftaran akun sendiri: halaman masuk tidak lagi punya pilihan "Daftar";
  akun baru dibuat lewat undangan.

### Diperbaiki
- Membuka halaman masuk saat sudah masuk kini langsung ke Beranda. Sebaliknya,
  membuka halaman aplikasi saat belum masuk meminta masuk dulu, lalu kembali
  ke halaman yang tadi dibuka (mis. Riwayat dengan filternya).
- Tautan email (konfirmasi, reset password) tidak bisa lagi dipakai untuk
  mengalihkan ke situs lain.
- Setelah menghapus transaksi, dan saat menekan tombol kembali, aplikasi
  kembali ke halaman asal (Beranda, atau Riwayat lengkap dengan filternya),
  bukan selalu ke Beranda/Riwayat.
- Bilah navigasi Android tidak lagi putih di aplikasi yang terpasang.
- Tidak ada lagi ruang kosong di bawah daftar transaksi.

## [1.0.0] — 2026-10-21

Tampilan baru mengikuti [One UI](https://developer.samsung.com/one-ui) dari
Samsung, dan semua cara mencatat kini ada di aplikasi.

### Ditambahkan
- **Catat dengan mengetik.** Tombol **+** langsung membuka kolom ketik yang
  siap diisi, misalnya "beli makan di warteg 20k shopeepay". Nominal, tempat,
  dan cara bayarnya dibaca otomatis. Kalau tidak terbaca, transaksi disimpan
  sebagai draft beserta teks aslinya.
- **Catat manual** lewat form, termasuk untuk pemasukan dan pindah kantong.
- **Saran transaksi terakhir** di atas kolom ketik. Satu ketukan mengisi
  kolomnya, cocok untuk pembelian yang berulang.
- Riwayat dikelompokkan per hari ("Hari ini", "Kemarin"), lengkap dengan total
  pengeluaran harian.
- Ikon kategori berwarna, dengan warna yang sama di daftar, porsi kategori,
  dan halaman detail.
- Logo baru: dompet dan koin di atas kotak biru.
- Nomor versi tampil di aplikasi.

### Diubah
- Seluruh tampilan dirombak: judul besar di bagian atas, semua tombol di bagian
  bawah dalam jangkauan jempol, navigasi bawah, form dan konfirmasi berupa
  dialog dari bawah layar, serta kabar sukses berupa snackbar.
- Foto struk langsung diproses begitu diambil. Dialognya boleh ditutup, karena
  prosesnya tetap jalan dan statusnya tampil di snackbar.
- Grafik pengeluaran diganti bar porsi per kategori yang terbaca utuh di HP.
- Tombol Keluar pindah ke menu ⋮ di Beranda.

### Dihapus
- **Impor rekening koran (PDF)** beserta halaman **Rekening**. Transaksi lama
  hasil impor tetap tersimpan dan tampil.
- **Bot Telegram.** Mencatat lewat teks dan foto kini ada di aplikasi.
- Kolom nomor HP saat mendaftar, karena hanya dipakai untuk bot Telegram.

### Diperbaiki
- "Hari ini" dan batas bulan kini dihitung dalam WIB. Sebelumnya, dari pukul
  00.00 sampai 07.00 WIB aplikasi mengira masih kemarin, dan transaksi dini hari
  tanggal 1 masuk ke bulan sebelumnya.

## [0.1.2] — 2026-10-21

### Diperbaiki
- Tautan reset password kini bisa dibuka di perangkat atau browser lain,
  misalnya minta di laptop lalu buka di HP. Sebelumnya selalu dianggap
  kedaluwarsa.
- Daftar dengan nomor HP yang sudah dipakai akun lain kini memberi pesan yang
  jelas, bukan "server lagi ngadat".

## [0.1.1] — 2026-09-20

### Diubah
- Pesan tunggu saat membaca struk berganti tiap 25 detik dan terus berulang,
  supaya jelas prosesnya masih jalan.

### Diperbaiki
- Membaca struk (OCR) di server produksi yang sebelumnya gagal atau menggantung
  tanpa pesan.
- Bot Telegram: struk yang gagal dibaca kini menyertakan alasannya, dan foto
  dari Telegram terbaca dengan benar.

## [0.1.0] — 2026-09-19

Rilis pertama.

### Ditambahkan
- Foto struk atau screenshot bukti bayar, lalu isinya dibaca otomatis (OCR dan
  AI, dengan Gemini sebagai cadangan). Struk yang gagal dibaca tetap disimpan
  sebagai draft.
- Impor rekening koran PDF, dengan pengenalan transfer antar kantong sendiri
  dan pencegahan transaksi dobel.
- Bot Telegram untuk mencatat lewat foto atau teks.
- Beranda dengan ringkasan bulan berjalan, riwayat dengan filter, dan grafik
  rata-rata pengeluaran per kategori.
- Edit dan hapus transaksi, termasuk membetulkan draft.
- Akun: daftar, masuk, dan lupa password, dengan syarat password yang kuat.

[Unreleased]: https://github.com/alvinreihans/money-tracker/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/alvinreihans/money-tracker/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/alvinreihans/money-tracker/compare/v0.1.2...v1.0.0
[0.1.2]: https://github.com/alvinreihans/money-tracker/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/alvinreihans/money-tracker/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/alvinreihans/money-tracker/releases/tag/v0.1.0
