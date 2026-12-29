# Spec: Baca bukti bayar dengan benar

Status: **draf 2, menunggu persetujuan user** (T2 dan T3 sudah diputuskan, T1 dirancang ulang) · 29 Desember 2026 · branch `fix/bukti-bayar` · belum dirilis · menyentuh [SPEC-paylater](SPEC-paylater.md), [SPEC-kantong-sendiri](SPEC-kantong-sendiri.md) (B-4, D-2, D-4), [SPEC-lengkapi](SPEC-lengkapi.md), [SPEC-periksa-dulu](SPEC-periksa-dulu.md), [SPEC-ketepatan-ai](SPEC-ketepatan-ai.md) (B2, B4)

Dokumen ini hanya berisi **apa** yang harus terjadi dan **kenapa**. Penyebab di kode dan cara memperbaikinya ditulis di `PLAN-bukti-bayar.md` sesudah spec ini disetujui, lalu dipecah jadi tugas di `TUGAS-bukti-bayar.md`.

Nama, nominal, dan tanggal transaksi di contoh adalah rekaan. Repo ini publik, jadi data asli tidak ditulis di sini.

## Masalah

Akhir Desember 2026, sekitar 1.800 transaksi asli dimasukkan lewat aplikasi produksi. Beberapa jenis screenshot bukti bayar berulang kali menghasilkan catatan yang salah:

| # | Yang terjadi sekarang | Akibat |
|---|---|---|
| M1 | Belanja biasa di merchant yang pernah punya rencana cicilan PayLater dicatat sebagai bayar cicilan itu. | Utang yang masih berjalan jadi Lunas; belanja barunya hilang dari laporan. |
| M2 | Belanja biasa memunculkan "Bayar cicilan yang mana?". Rencana yang sudah lunas ikut tampil, tidak ada pilihan "bukan cicilan", dan penolakan lewat ketikan tidak diterima. | User buntu, atau terpaksa memilih yang salah. |
| M3 | Bukti bayar tagihan PayLater dicatat sebagai pindah ke kantong utang, padahal rencana cicilannya ada. | Cicilan tetap tampil menunggak dan pengeluarannya tidak pernah terhitung. |
| M4 | Isi saldo e-wallet dari bank dicatat sebesar yang dibayar pengirim (termasuk biaya admin), kadang sebagai pengeluaran. | Saldo e-wallet salah, arah uang terbalik. |
| M5 | Tanggal yang jelas tertera dianggap tidak ada, lalu diganti hari ini. | Masuk bulan yang salah, dan pasangannya dari rekening koran tidak ditemukan sehingga dobel. |
| M6 | Cashback Rp5 dicatat Rp5.000. | Pemasukan palsu. |
| M7 | Bukti bertuliskan "Kamu Membayar Rp10.000" dicatat Rp15.000. Angka 15.000 tidak ada di gambarnya; kemungkinan diambil dari catatan yang diketik user bersama gambar. | Nominal salah dan dobel. |

## Tujuan

- Yang tercatat sama dengan yang tertulis di bukti.
- Utang PayLater hanya berkurang kalau tagihannya memang dibayar.
- Aplikasi menyimpulkan sendiri dari data yang sudah dipunyainya, dan baru bertanya kalau datanya memang tidak cukup.
- Setiap pertanyaan selalu bisa dijawab "bukan".

## Bukan tujuan

- Cicilan dari ketikan, dan cicilan dari rekening koran.
- Satu pembayaran untuk beberapa cicilan lewat Catat (tahap 2 [SPEC-paylater-gabungan](SPEC-paylater-gabungan.md)).
- Tanggal yang terbaca tapi keliru (mis. "11" jadi "1"), pencocokan ±1 hari, dan struk kedua untuk transaksi yang sama: spec Lengkapi berikutnya.
- Kuota AI habis dan mutu jalur baca cadangan: spec tersendiri. Aturan di sini tetap berlaku untuk hasil bacanya.
- Membetulkan transaksi lama. Yang ditemukan sudah dibetulkan manual.

## Istilah

- **Bukti bayar**: gambar yang diunggah di Catat, yaitu screenshot aplikasi pembayaran atau struk kasir.
- **Bukti bayar tagihan**: bukti yang **penerimanya** penyedia PayLater ("Bayar Ke: SPayLater"), atau yang catatan usernya jelas menyebut membayar cicilan.
- **Belanja biasa**: bukti yang penerimanya merchant dan metode bayarnya bukan PayLater.
- **Rencana berjalan**: rencana cicilan yang masih punya cicilan belum dibayar.
- **Bank sendiri**: bank yang punya kantong di aplikasi. Selain itu **bank orang lain**.
- **Tercakup rekening koran**: tanggalnya masuk periode rekening koran bank itu yang sudah diimpor.

## Skenario dan uji terima

### S1. Belanja biasa tidak menyentuh cicilan (P1)

Paling penting, karena merusak catatan utang tanpa terlihat. Bisa diuji sendiri dengan satu rencana cicilan dan satu screenshot.

1. **Dengan** rencana berjalan "TOKO CONTOH" Rp12.500 di Shopee PayLater, **ketika** user mengunggah bukti bayar ke TOKO CONTOH Rp30.000 bermetode "SeaBank Bayar Instan" lalu menyimpannya, **maka** tercatat Keluar Rp30.000 dari SeaBank dengan merchant TOKO CONTOH, dan rencana itu tetap 0/1.
2. **Dengan** rencana yang sama, **ketika** buktinya bermetode "Saldo ShopeePay" dan nominalnya persis Rp12.500, **maka** hasilnya tetap Keluar biasa dan rencana itu tetap 0/1.
3. **Dengan** beberapa rencana berjalan, **ketika** user mengunggah bukti belanja biasa, **maka** pertanyaan "Bayar cicilan yang mana?" tidak muncul, dan keterangannya tidak menyebut rencana cicilan.

### S2. Bukti bayar tagihan melunasi cicilan yang benar (P1)

1. **Dengan** satu rencana berjalan Rp20.000, **ketika** user mengunggah bukti "Bayar Ke: SPayLater" Rp20.000, **maka** aplikasi mengusulkan bayar cicilan rencana itu, dan sesudah disimpan rencananya 1/1.
2. **Dengan** tiga rencana berjalan dan dua yang lunas, **ketika** nominal bukti tidak menunjuk tepat satu rencana, **maka** pertanyaannya hanya memuat tiga rencana berjalan, ditambah "Bukan bayar cicilan".
3. **Dengan** pertanyaan itu terbuka, **ketika** user menekan "Bukan bayar cicilan" atau mengetik "bukan bayar cicilan", **maka** pertanyaannya selesai, tidak ada rencana yang berubah, dan pencatatan berlanjut ke kartu "Periksa dulu".
4. **Dengan** tidak ada rencana berjalan, **ketika** user mengunggah bukti bayar tagihan, **maka** hasilnya pindah ke kantong utang seperti sekarang.

### S3. Isi saldo dari bank: dari teman atau dari rekening sendiri (P1)

Bukti isi saldo hanya menyebut nama bank pengirim, tidak pernah nama orangnya. Yang membedakan ada di data aplikasi: bank apa saja yang dimiliki user, dan apakah uangnya memang keluar dari sana.

Dicek pada data asli Mei sampai Desember 2026: 9 isi saldo dari orang lain semuanya dari bank yang tidak dimiliki user, dan 16 dari rekening sendiri semuanya dari bank yang dimiliki user. Untuk bulan yang rekening korannya ada, 14 dari 14 isi saldo sendiri punya baris keluar bernominal sama, dan 0 dari 5 kiriman orang lain punya.

Contoh bukti: "+Rp40.000", Jumlah Isi Saldo Rp40.000, Jumlah Pembayaran Rp40.500, Biaya Admin Rp500, dari Bank Contoh.

1. **Dengan** user tidak punya kantong Bank Contoh, **ketika** bukti diunggah, **maka** tanpa ditanya hasilnya Masuk Rp40.000 dari orang lain, tanpa biaya admin.
2. **Dengan** user punya kantong Bank Contoh dan rekening korannya memuat uang keluar yang cocok, **ketika** bukti diunggah, **maka** tanpa ditanya aplikasi mengusulkan pindah dari Bank Contoh, menautkannya ke baris itu, dan tidak membuat transaksi dobel.
3. **Dengan** user punya kantong Bank Contoh, tanggalnya tercakup rekening koran, dan tidak ada uang keluar yang cocok, **ketika** bukti diunggah, **maka** tanpa ditanya hasilnya Masuk Rp40.000 dari orang lain.
4. **Dengan** user punya kantong Bank Contoh dan tanggalnya belum tercakup rekening koran, **ketika** bukti diunggah, **maka** hasilnya mengikuti isi saldo terakhir dari bank itu yang sudah disimpan, atau pindah dari Bank Contoh bila belum pernah ada.
5. **Dengan** hasil nomor 4 tersimpan sebagai pindah, **ketika** rekening koran yang mencakup tanggal itu diimpor dan tidak memuat uang keluarnya, **maka** pratinjau impor mengusulkan mengubahnya jadi Masuk dari orang lain.
6. **Dengan** hasil apa pun di atas, **ketika** kartu "Periksa dulu" tampil, **maka** alasannya tertulis singkat, mis. "Dari orang lain: kamu tidak punya rekening Bank Contoh".

### S4. Tanggal (P1)

1. **Dengan** bukti "Waktu Selesai 15 Okt 2026 19:40" diunggah 20 Desember, **ketika** dibaca, **maka** tanggalnya 15 Oktober 2026, dan pasangannya dari rekening koran tanggal itu ditawarkan untuk dilengkapi.
2. **Dengan** bukti yang tanggalnya tidak terbaca, ada jamnya atau tidak, **ketika** diproses, **maka** aplikasi menanyakan tanggalnya, dan pencarian pasangan memakai tanggal dari jawaban itu.
3. **Dengan** bukti yang tanggalnya terbaca tapi jamnya tidak, **ketika** diproses, **maka** jamnya dikosongkan dan transaksinya bisa disimpan.

### S5. Cashback dan nominal (P2)

1. **Dengan** bukti Rp15.000 bertuliskan "Cashback Rp5", **ketika** terbaca Rp5.000, **maka** kartu "Periksa dulu" menandai cashback-nya untuk dicek, dan transaksinya tidak ikut "Simpan semua".
2. **Dengan** bukti Rp20.000 bertuliskan "Cashback Rp7.500", **ketika** user memastikan cashback-nya benar, **maka** tersimpan Rp7.500.
3. **Dengan** bukti "Kamu Membayar Rp10.000" dan catatan "total 15.000 dipotong voucher 5.000", **ketika** dibaca, **maka** nominalnya Rp10.000 dan catatannya masuk keterangan.

## Persyaratan

### Cicilan

- **BB-001** JIKA bukti adalah belanja biasa, sistem HARUS mencatatnya sebagai transaksi biasa dan TIDAK BOLEH menautkannya ke rencana cicilan, walau nama merchant atau nominalnya sama. (S1)
- **BB-002** Sistem HARUS menautkan bukti ke rencana cicilan hanya bila bukti itu bukti bayar tagihan. (S1, S2)
- **BB-003** KETIKA bukti bayar tagihan nominalnya sama dengan cicilan berikutnya dari tepat satu rencana berjalan penyedia itu, sistem HARUS mengusulkan rencana tersebut. (S2.1)
- **BB-004** KETIKA ada rencana berjalan tapi BB-003 tidak terpenuhi, sistem HARUS bertanya cicilan yang mana. (S2.2)
- **BB-005** Pilihan cicilan HARUS hanya berisi rencana berjalan penyedia itu, dan HARUS selalu memuat "Bukan bayar cicilan". (S2.2)
- **BB-006** KETIKA user menolak lewat tombol atau ketikan, sistem HARUS melanjutkan tanpa cicilan dan TIDAK BOLEH mengulang pertanyaan yang sama. Merchant HARUS yang tertulis di bukti, bukan nama penyedia PayLater, kecuali penerimanya memang penyedia itu. (S2.3)

### Isi saldo

- **BB-007** Untuk bukti isi saldo e-wallet, sistem HARUS memakai jumlah yang masuk ke e-wallet, bukan jumlah yang dibayar pengirim. (S3)
- **BB-008** Sistem TIDAK BOLEH mencatat bukti isi saldo sebagai pengeluaran; hasilnya HARUS Masuk atau Pindah. (S3)
- **BB-009** Biaya admin isi saldo HARUS dicatat hanya bila hasilnya pindah dari kantong user sendiri. (S3.1, S3.2)
- **BB-014** Sistem HARUS menentukan sendiri asal isi saldo tanpa bertanya, dengan urutan berikut; yang pertama terpenuhi yang dipakai:
  1. Nama pengirim tertera: nama user berarti pindah, selain itu dari orang lain.
  2. Rekening yang tertaut ke e-wallet ("SeaBank Bayar Instan"): pindah.
  3. Bank orang lain: dari orang lain. (S3.1)
  4. Bank sendiri, ada uang keluar yang cocok di kantong itu (sebesar jumlah yang masuk atau yang dibayar, selisih paling banyak 1 hari, belum dipakai transaksi lain): pindah, ditautkan ke baris itu. (S3.2)
  5. Bank sendiri, tercakup rekening koran, tidak ada yang cocok: dari orang lain. (S3.3)
  6. Bank sendiri, belum tercakup: ikuti keputusan tersimpan terakhir untuk bank itu; belum ada berarti pindah. (S3.4)
- **BB-015** Isi saldo dari orang lain HARUS dicatat Masuk dengan kategori Lainnya, bukan Pemberian, karena bisa jadi pengganti talangan atau bayar utang. (S3.1)
- **BB-016** KETIKA rekening koran diimpor dan sebuah pindah hasil BB-014 nomor 6 ternyata tidak punya uang keluar di sana, sistem HARUS mengusulkan mengubahnya jadi Masuk dari orang lain. (S3.5)
- **BB-017** Kartu "Periksa dulu" HARUS menyebut alasan kesimpulannya dalam satu kalimat. (S3.6)

### Tanggal

- **BB-010** KETIKA tanggal tertera di bukti, sistem HARUS memakainya. (S4.1)
- **BB-011** JIKA tanggal tidak terbaca, sistem HARUS menanyakannya sebelum mencari pasangan dan sebelum bisa disimpan, dan TIDAK BOLEH mengisinya sendiri dengan hari ini. (S4.2)
- **BB-018** Jam TIDAK BOLEH jadi syarat menyimpan hanya karena tidak terbaca di bukti. (S4.3)

### Cashback dan nominal

- **BB-012** JIKA cashback yang terbaca lebih dari 10% nominal, sistem HARUS menandainya untuk dicek user dan mengeluarkannya dari "Simpan semua". Sistem TIDAK BOLEH mengubah atau membuang angkanya sendiri. (S5.1, S5.2)
- **BB-013** KETIKA nominal yang dibayar tertera di bukti, sistem HARUS memakainya walau catatan user menyebut angka lain. (S5.3)

## Yang tidak boleh berubah

- **BB-101** Belanja **bermetode bayar** PayLater tetap jadi rencana cicilan, atau pengeluaran dari kantong utang bila tanpa tenor.
- **BB-102** Ketikan seperti "bayar spaylater 150rb dari seabank" dan "bayar cicilan hp" tetap bekerja seperti sekarang.
- **BB-103** "Bayar tagihan" di Utang & Piutang dan pencocokan cicilan di impor rekening koran tidak berubah.
- **BB-104** Ketikan tanpa tanggal ("kopi 25rb gopay") tetap dianggap hari ini. Pertanyaan jam untuk transaksi di hari saldo awal kantong diisi (SPEC-saldo-waktu) juga tidak berubah.
- **BB-105** "Uang dari … ini dari rekeningmu sendiri?" tetap ditanyakan hanya bila user belum punya kantong bank sama sekali, karena saat itu belum ada data untuk menyimpulkan.
- **BB-106** Bukti gagal dan gambar bukan transaksi tetap ditolak.
- **BB-107** Tidak ada yang tersimpan tanpa user menekan tombolnya (Simpan, Lengkapi, Jadikan pindah), kecuali yang sekarang memang otomatis di unggah banyak.

## Perubahan dari spec lain

Berlaku sesudah spec ini diterapkan; spec lamanya diperbarui bersamaan.

- [SPEC-kantong-sendiri](SPEC-kantong-sendiri.md) B-4: uang masuk dari bank yang belum jadi kantong tidak lagi ditanya, tapi disimpulkan (BB-014).
- [SPEC-ketepatan-ai](SPEC-ketepatan-ai.md) B2: bukti tanpa tanggal tidak lagi memakai hari ini dengan tanda, tapi wajib dijawab (BB-011).

## Kasus tepi

- Penerima di bukti tidak terbaca: dianggap belanja biasa. Salah mencatat pengeluaran lebih mudah terlihat daripada utang yang hilang.
- Struk kasir yang tidak menyebut cara bayarnya: belanja biasa, tidak pernah melunasi cicilan.
- Cicilan tanpa penyedia (mis. "Cicilan motor") lewat foto transfer: hanya ditautkan bila catatan user menyebutnya.
- User punya rekening di bank itu tapi belum membuat kantongnya: isi saldonya tercatat Masuk. Alasan di kartu (BB-017) membuatnya terlihat, dan jenisnya bisa diubah lewat **Ubah**.
- Teman mengirim dari bank yang juga dimiliki user, sebelum rekening korannya ada: bisa sempat tercatat pindah, lalu dibetulkan lewat BB-016. Kasus ini belum pernah terjadi di data Mei sampai Desember 2026.
- Isi saldo tanpa baris biaya admin: jumlah masuk sama dengan jumlah dibayar, tidak ada biaya.
- Cashback pada bukti yang nominalnya belum terbaca: dicek sesudah nominalnya diisi.

## Kriteria berhasil

- **KB-1** Semua skenario S1–S5 lulus.
- **KB-2** Pada screenshot asli yang dulu gagal (disimpan di luar repo), masing-masing dibaca 3 kali: tidak ada pelunasan cicilan yang salah, dan tidak ada isi saldo yang jadi pengeluaran, salah nominal, atau salah asal (teman atau rekening sendiri), dan tidak ada yang ditanya asalnya.
- **KB-3** Pada screenshot yang sama, tidak ada tanggal hari ini atau cashback keliru yang lolos tanpa tanda atau pertanyaan.
- **KB-4** Semua uji yang sudah ada tetap lulus.

## Keputusan user

| # | Pertanyaan | Keputusan |
|---|---|---|
| T1 | Membedakan isi saldo dari teman dan dari rekening sendiri | Tombol "Bukan dari rekeningku" **ditolak user** (29 Des 2026): aplikasi harus tahu sendiri. Diganti aturan BB-014 sampai BB-017, **menunggu persetujuan** |
| T2 | Batas cashback yang perlu dicek (BB-012) | Lebih dari 10% nominal. **Disetujui** 29 Des 2026 |
| T3 | Tanggal tidak terbaca | Tanggal wajib dijawab, jam tidak wajib (BB-011, BB-018). **Disetujui** 29 Des 2026 |

## Riwayat

- 29 Desember 2026: draf pertama.
- 29 Desember 2026: draf 2. Asal isi saldo disimpulkan sendiri (T1), tanggal wajib dan jam tidak (T3), batas cashback 10% (T2).
