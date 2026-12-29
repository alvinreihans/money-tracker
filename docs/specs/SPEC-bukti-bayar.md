# Spec: Baca bukti bayar dengan benar

Status: **draf, menunggu review user** · 29 Desember 2026 · branch `fix/bukti-bayar` · belum dirilis · menyentuh [SPEC-paylater](SPEC-paylater.md), [SPEC-kantong-sendiri](SPEC-kantong-sendiri.md) (B-4, D-2, D-4), [SPEC-lengkapi](SPEC-lengkapi.md), [SPEC-periksa-dulu](SPEC-periksa-dulu.md), [SPEC-ketepatan-ai](SPEC-ketepatan-ai.md) (B2, B4)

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
- Kalau ragu, aplikasi bertanya, dan user selalu bisa menjawab "bukan".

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

### S3. Isi saldo dari bank (P1)

Contoh bukti: "+Rp40.000", Jumlah Isi Saldo Rp40.000, Jumlah Pembayaran Rp40.500, Biaya Admin Rp500, dari Bank Contoh.

1. **Dengan** Bank Contoh bukan kantong user, **ketika** user menjawab "Bukan, pemasukan", **maka** tercatat Masuk Rp40.000 ke e-wallet itu, tanpa biaya admin.
2. **Dengan** Bank Contoh kantong user sendiri, **ketika** disimpan sebagai pindah, **maka** e-wallet bertambah Rp40.000 dan Bank Contoh berkurang Rp40.500 (Rp40.000 pindah, Rp500 biaya admin).

### S4. Tanggal (P1)

1. **Dengan** bukti "Waktu Selesai 15 Okt 2026 19:40" diunggah 20 Desember, **ketika** dibaca, **maka** tanggalnya 15 Oktober 2026, dan pasangannya dari rekening koran tanggal itu ditawarkan untuk dilengkapi.
2. **Dengan** hasil baca yang punya jam tapi tidak punya tanggal, **ketika** diproses, **maka** aplikasi menanyakan tanggalnya, dan pencarian pasangan memakai tanggal dari jawaban itu.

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
- **BB-009** Biaya admin isi saldo HARUS dicatat hanya bila sumbernya kantong user sendiri. (S3)

### Tanggal

- **BB-010** KETIKA tanggal tertera di bukti, sistem HARUS memakainya. (S4.1)
- **BB-011** JIKA jam terbaca tapi tanggal tidak, sistem HARUS menanyakan tanggalnya sebelum mencari pasangan dan sebelum bisa disimpan. (S4.2)

### Cashback dan nominal

- **BB-012** JIKA cashback yang terbaca lebih dari 10% nominal, sistem HARUS menandainya untuk dicek user dan mengeluarkannya dari "Simpan semua". Sistem TIDAK BOLEH mengubah atau membuang angkanya sendiri. (S5.1, S5.2)
- **BB-013** KETIKA nominal yang dibayar tertera di bukti, sistem HARUS memakainya walau catatan user menyebut angka lain. (S5.3)

## Yang tidak boleh berubah

- **BB-101** Belanja **bermetode bayar** PayLater tetap jadi rencana cicilan, atau pengeluaran dari kantong utang bila tanpa tenor.
- **BB-102** Ketikan seperti "bayar spaylater 150rb dari seabank" dan "bayar cicilan hp" tetap bekerja seperti sekarang.
- **BB-103** "Bayar tagihan" di Utang & Piutang dan pencocokan cicilan di impor rekening koran tidak berubah.
- **BB-104** Bukti tanpa tanggal **dan** tanpa jam tetap memakai hari ini dengan tanda "cek dulu" (SPEC-ketepatan-ai B2).
- **BB-105** "Uang dari … ini dari rekeningmu sendiri?" tetap ditanyakan bila bank pengirim belum jadi kantong (SPEC-kantong-sendiri B-4).
- **BB-106** Bukti gagal dan gambar bukan transaksi tetap ditolak.
- **BB-107** Tidak ada yang tersimpan tanpa user menekan tombolnya (Simpan, Lengkapi, Jadikan pindah), kecuali yang sekarang memang otomatis di unggah banyak.

## Kasus tepi

- Penerima di bukti tidak terbaca: dianggap belanja biasa. Salah mencatat pengeluaran lebih mudah terlihat daripada utang yang hilang.
- Struk kasir yang tidak menyebut cara bayarnya: belanja biasa, tidak pernah melunasi cicilan.
- Cicilan tanpa penyedia (mis. "Cicilan motor") lewat foto transfer: hanya ditautkan bila catatan user menyebutnya.
- Isi saldo tanpa baris biaya admin: jumlah masuk sama dengan jumlah dibayar, tidak ada biaya.
- Cashback pada bukti yang nominalnya belum terbaca: dicek sesudah nominalnya diisi.

## Kriteria berhasil

- **KB-1** Semua skenario S1–S5 lulus.
- **KB-2** Pada screenshot asli yang dulu gagal (disimpan di luar repo), masing-masing dibaca 3 kali: tidak ada pelunasan cicilan yang salah, dan tidak ada isi saldo yang jadi pengeluaran atau salah nominal.
- **KB-3** Pada screenshot yang sama, tidak ada tanggal hari ini atau cashback keliru yang lolos tanpa tanda atau pertanyaan.
- **KB-4** Semua uji yang sudah ada tetap lulus.

## Perlu keputusan user

| # | Pertanyaan | Usulan | Alternatif |
|---|---|---|---|
| T1 | Teman mengisi saldo e-wallet-mu dari bank yang kebetulan juga kamu punya. Bagaimana membedakannya? | Tetap dianggap pindah dari rekeningmu, dengan tombol "Bukan dari rekeningku" di kartu Periksa | Selalu ditanya setiap isi saldo |
| T2 | Batas cashback yang perlu dicek (BB-012) | Lebih dari 10% nominal | Lebih tinggi, mis. 50%: lebih jarang ditanya, tapi "Rp5" yang terbaca Rp5.000 pada belanja Rp15.000 (33%) akan lolos |
| T3 | Bukti punya jam tapi tanggalnya tidak terbaca (BB-011) | Wajib dijawab sebelum bisa disimpan | Pakai hari ini dengan tanda, seperti sekarang |

## Riwayat

- 29 Desember 2026: draf pertama.
