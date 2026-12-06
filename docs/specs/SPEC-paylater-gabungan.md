# Spec: Bayar tagihan PayLater gabungan (beberapa cicilan sekaligus)

Status: **tahap 1 (G1–G4) diterapkan; migrasi dijalankan dan RPC diuji di database (`uji:paylater`, 35/35); layar belum dilihat di browser dan E2E belum ditulis** · K1–K5 disetujui user 6 Desember 2026 · branch `fix/ketepatan-ai` (bersama [SPEC-ketepatan-ai](SPEC-ketepatan-ai.md)) · lanjutan [SPEC-paylater](SPEC-paylater.md) dan [SPEC-kantong-sendiri](SPEC-kantong-sendiri.md) (D-2, D-3, D-4) · menyentuh [SPEC-impor-rekening](SPEC-impor-rekening.md)

## Masalah

Di Shopee, belanja pakai SPayLater menumpuk dan **tagihannya dibayar sekaligus**: satu pembayaran melunasi beberapa cicilan dari beberapa belanja. Pemilik akun menyebutnya langsung ("transaksi paylater yang menumpuk bisa dibayar bersamaan").

Yang sudah ada di aplikasi (dicek di kode, 6 Des 2026):

| Hal | Perilaku sekarang | Lokasi |
|---|---|---|
| Bayar cicilan di Utang & Piutang | Per **satu rencana**: 1, 2, atau semua sisa cicilan dari rencana itu saja; satu pengeluaran per cicilan, nominal dibagi rata. Disimpan lewat **loop** permintaan `/api/catat-manual` (gagal di tengah → sebagian tersimpan). | `FormBayar` di `src/app/(app)/pinjaman/BagianCicilan.tsx` |
| Bayar via Catat ("bayar spaylater 150rb") | Beberapa rencana cocok → pertanyaan "Bayar cicilan Shopee PayLater yang mana?" dan hanya **satu** rencana yang dipilih. | `kandidatCicilan`, jenis tanya `cicilan` |
| Impor rekening koran, baris debet paylater | Dicocokkan ke **satu** cicilan berikutnya yang nominalnya sama persis dan jatuh tempo ±7 hari; tidak cocok → pindah kantong ke kantong utang paylater (D-4). | `cicilanCocok`, `src/lib/rekening/rencana.ts` bagian 6a |

Celahnya: **jumlah gabungan tidak sama dengan satu cicilan mana pun.** Baris bank-nya jatuh ke "pindah kantong ke kantong utang", sehingga cicilan-cicilan yang sebenarnya lunas tetap tampil **belum dibayar** (pengingat jatuh tempo tetap datang, sisa utang rencana tidak turun), atau user harus membuka beberapa form bayar satu per satu dengan nominal yang ia hitung sendiri. Sebagai petunjuk skala: riwayat ShopeePay pemilik berisi baris "SPayLater" bernilai jauh lebih besar dari belanja satuannya (mis. Rp269.973 pada 31 Okt dan Rp217.881 pada 23 Nov, dibanding belanja Rp3.900–Rp18.700); dugaan gw itu pelunasan tumpukan, belum diverifikasi.

## Yang tidak boleh berubah

- Belanja paylater **bukan pengeluaran** saat belanja; tiap cicilan yang dibayar jadi satu pengeluaran bulan itu (SPEC-paylater).
- Satu pengeluaran per cicilan, `cicilan_id` + `cicilan_ke`, kategori rencana, nominal bawaan = nominal cicilan.
- Nominal & tanggal transaksi dari rekening koran tidak diubah (angka bank menang).
- Bayar per rencana dari Utang & Piutang tetap ada seperti sekarang.

## Rancangan

### G1. "Bayar tagihan <penyedia>" di Utang & Piutang

Tombol muncul di bagian Cicilan bila penyedia yang sama punya **dua rencana atau lebih** yang belum lunas (ditulis "Bayar tagihan Shopee PayLater · Rp X" dengan X = jumlah yang jatuh tempo). Lembar bayar:

- Daftar **semua cicilan belum dibayar** milik penyedia itu, lintas rencana, urut jatuh tempo: nama barang, "cicilan ke-n dari N", jatuh tempo, nominal. Yang menunggak diberi tanda.
- Bawaan tercentang: yang menunggak dan yang jatuh tempo dalam **30 hari** dari hari ini (**K5**). Sisanya bisa dicentang sendiri.
- **Total** terisi jumlah yang tercentang, boleh diubah. Selisih terhadap jumlah cicilan: positif (biaya penanganan/denda) → satu pengeluaran ikutan kategori **Biaya admin** sebesar selisih; negatif (pelunasan lebih murah/diskon) → dibagi rata ke cicilan yang tercentang, seperti nominal yang bisa diubah sekarang. (**K1**)
- Dibayar dari satu kantong uang & satu tanggal (kantong rencana pertama sebagai bawaan, atau kantong dengan saldo terbesar).

### G2. Disimpan atomik, dikenali sebagai satu pembayaran

- RPC Postgres baru `bayar_tagihan_paylater(p jsonb)` (`security invoker`, `revoke public/anon`, `grant authenticated`): membuat semua pengeluaran cicilan (+ biaya ikutan) dalam **satu transaksi database**; gagal sebagian = tidak ada yang berubah. Memeriksa rencana & kantong milik user, cicilan belum dibayar, nominal > 0.
- Semua baris dalam satu pembayaran memakai penanda sama, `pembayaran_id uuid` (kolom baru di `private.transaksi_data`, ikut di view `transactions`, **K2**). Penanda ini dipakai Urungkan dan pencocokan rekening koran.

### G3. Urungkan sekali tekan

Snackbar sesudah bayar punya **Urungkan**: RPC `urungkan_pembayaran(p_id uuid)` menghapus semua baris `pembayaran_id` itu (cicilan kembali "belum dibayar"), hanya bila baris-barisnya belum diubah sesudahnya (`updated_at`, pola `urungkan_aksi`).

### G4. Impor rekening koran: kombinasi cicilan (**K3**)

Baris debet paylater yang **tidak** cocok satu cicilan (bagian 6a gagal): cari **kombinasi** cicilan belum dibayar dari penyedia itu yang jumlahnya persis nominal baris (maks. 12 kandidat, jatuh tempo ≤ 45 hari ke depan atau menunggak; subset-sum deterministik, bukan AI).

- **Tepat satu kombinasi** → N pengeluaran cicilan ditautkan otomatis (seperti pencocokan satu cicilan di bagian 6a). `ref_bank` baris bank menempel di pengeluaran pertama; yang lain memakai `ref_bank` turunan (`<ref>#2`, `#3`, …) agar indeks unik `idx_transaksi_ref_bank` tetap berlaku dan impor ulang tidak menggandakan (hanya `<ref>` yang muncul di rekening koran). **Baris impor tidak membawa `pembayaran_id`** (lihat Keputusan saat implementasi).
- **Nol atau lebih dari satu kombinasi** → perilaku sekarang (pindah kantong ke kantong utang) ditambah kartu "Pilih cicilan yang dibayar" di pratinjau (centang manual, total harus sama dengan baris bank).
- Pengeluaran yang sudah dicatat sendiri sebagai pembayaran gabungan (nominal total sama, ±1 hari) dikenali sebagai sudah tercatat (tidak dobel), seperti `sudahDicatat` sekarang.

### G5. Catat dan Tanya AI

Pertanyaan "Bayar cicilan Shopee PayLater yang mana?" mendapat pilihan ketiga **"Beberapa sekaligus"** yang membuka lembar G1 dengan total dari nominal yang diketik terisi. (Tahap 2.)

### G6. Pengingat

Tidak berubah: cicilan yang dibayar tidak diingatkan lagi (dihitung dari `cicilan_ke` tiap transaksi), jadi G1–G4 otomatis menghentikan pengingatnya.

## Data

- Migrasi `20261206000000_paylater_gabungan.sql` (rencana): `private.transaksi_data.pembayaran_id uuid` + indeks parsial `(user_id, pembayaran_id) where pembayaran_id is not null`; view `public.transactions` & trigger tulisnya membawa kolom itu; RPC `bayar_tagihan_paylater(jsonb)` dan `urungkan_pembayaran(uuid)`.
- Tanpa kolom baru untuk bunga/denda: selisih total adalah baris Biaya admin biasa.

## Keputusan (disetujui user, 6 Des 2026: semua memakai usulan)

| K | Butir | Usulan | Alternatif |
|---|---|---|---|
| K1 | Selisih total vs jumlah cicilan | Positif → baris Biaya admin; negatif → dibagi rata ke cicilan | Selisih apa pun dibagi rata; atau ditolak sampai sama |
| K2 | Mengenali satu pembayaran | Kolom `pembayaran_id` (migrasi baru) | Tanpa kolom: tandai di keterangan ("Tagihan gabungan 3 cicilan") dan urungkan lewat daftar |
| K3 | Impor: kombinasi cocok | Otomatis tercentang bila kombinasinya tunggal; selebihnya tanya | Selalu tanya; atau tidak ada pencocokan kombinasi (hanya form manual G1) |
| K4 | Bagian dari belanja paylater **tanpa tenor** (kantong utang, D-4) di tagihan yang sama | Tahap 2: lembar G1 menawarkan "Lunasi sebagian saldo kantong utang" sebagai baris pindah kantong | Di luar cakupan: dibayar lewat alur pindah kantong yang ada |
| K5 | Cicilan yang tercentang bawaan | Menunggak + jatuh tempo ≤ 30 hari | Semua yang belum dibayar; atau hanya yang menunggak |

## Keputusan saat implementasi (6 Des 2026)

1. **Impor tidak memakai `pembayaran_id`.** RPC `impor_rekening` menyisipkan baris kolom per kolom, dan versi terakhirnya panjang (tersebar di beberapa migrasi). Menulis ulang utuh tanpa database uji terlalu berisiko, jadi baris hasil impor memakai kolom yang sudah ada (`cicilan_id`, `cicilan_ke`, `ref_bank` + turunan). Urungkannya lewat Urungkan impor yang sudah ada, bukan `urungkan_pembayaran`.
2. **Aturan berurutan per rencana.** Cicilan ke-3 tidak bisa dipilih/dibayar tanpa ke-2 (di UI: mencentang ke-3 ikut mencentang ke-1 dan ke-2, melepas ke-1 ikut melepas yang sesudahnya; di server dan di pencarian kombinasi: pilihan per rencana harus awalan dari yang belum dibayar). Tanpa ini "dua cicilan dari satu rencana" selalu ambigu.
3. **Kombinasi dilewati bila ada cicilan tunggal yang jumlahnya sama** (di luar jendela ±7 hari bagian 6a): lebih aman jatuh ke pindah kantong biasa daripada salah menautkan.
4. **Penyedia sama saja:** satu pembayaran hanya untuk satu penyedia (nama dibakukan, "SPayLater" = "Shopee PayLater"); rencana tanpa penyedia dibayar sendiri-sendiri.
5. **Selisih negatif dibagi sebanding** (bukan rata) agar rencana bernominal berbeda tetap proporsional; sisa pembulatan di cicilan terakhir.
6. RPC menerima baris yang sudah disusun aplikasi (`susunBarisPembayaran`), jadi aturan bisnisnya ada di TypeScript yang teruji, dan SQL-nya tinggal menulis atomik serta memeriksa kepemilikan dan cicilan yang sudah dibayar.
7. Bug lama ikut diperbaiki: `tanggalSah("2026-13-40")` melempar `RangeError` (sekarang `false`), karena rute baru menerima tanggal dari klien.
8. **Kode galat `22023`, bukan `40001`, untuk "baris sudah diubah"** di `urungkan_pembayaran`. `40001` (`serialization_failure`) dicoba ulang oleh lapisan di depan database sampai habis waktu ("upstream request timeout"), jadi penolakannya menggantung; ditemukan oleh `uji:paylater` di database sungguhan dan diperbaiki lewat migrasi lanjutan `20261206000001_urungkan_pembayaran_kode.sql` (migrasi pertama sudah diterapkan, jadi tidak diedit). Rute `/api/paylater/urungkan` memetakan `22023` ke 409.

## Pengujian

**Sudah dijalankan (lulus):** `uji:pinjaman` (pengelompokan penyedia, tercentang bawaan, `kombinasiCicilan` termasuk aturan berurutan, batas 12 kandidat, ambigu; `susunPembayaran` untuk total pas/lebih/kurang/ditolak; `susunBarisPembayaran` untuk semua jalur penolakan); `uji:rekening` blok D-3b (kombinasi tunggal → N cicilan dengan `ref_bank` turunan, impor ulang tidak menggandakan, ambigu, bentrok dengan cicilan tunggal, dua cicilan satu rencana, jumlah tidak cocok; diperiksa dengan uji mutasi); `uji:ketepatan` (`tanggalSah`); semua `uji:*`, `tsc`, `eslint`. Sintaks migrasi diperiksa dengan parser PostgreSQL asli (`libpg-query`): SQL dan badan PL/pgSQL valid.

**Diuji di database sungguhan (`npm run uji:paylater`, skrip baru, dua akun sementara yang dihapus di akhir; 35/35 lulus):** `simpan_pembayaran_gabungan` (tiga baris tersimpan dengan penanda sama, nominal dan nomor cicilan benar, saldo kantong turun sebesar total, merchant dan keterangan terenkripsi tetap terbaca); penolakan (cicilan sudah dibayar `23505`, nominal 0, daftar kosong, bukan array, lebih dari 60 baris, penanda berbeda/kosong, `cicilan_ke` 0, rencana tidak ada) dan **atomik** (cicilan sah di baris pertama ikut batal; tidak ada baris yang bocor); isolasi (akun lain dan anon tidak bisa membayar rencana atau mencatat ke kantong akun A, tidak melihat atau mengurungkan pembayaran A; pembayaran A utuh); `urungkan_pembayaran` (menolak bila baris sudah diubah, menghapus semua baris bila tidak, saldo kembali, dua kali ditolak, cicilan bisa dibayar lagi); dan regresi view dan trigger tulis `transactions` yang ditulis ulang (insert, ubah, hapus biasa, rujukan ke akun lain tetap ditolak). `uji:isolasi` dijalankan: 186 cek lulus, 1 gagal (`saldo_sementara`, tidak terkait migrasi ini; hak UPDATE pada kolom itu ada di database tanpa migrasi yang memberinya).

**Belum dilakukan:**
- E2E `e2e/paylater-gabungan.mjs` belum ditulis (butuh dev server dan Supabase).
- Layar "Bayar tagihan" belum dilihat di browser.

## Boundaries

- **Jangan:** mencatat pengeluaran saat belanja paylater; mengubah nominal/tanggal baris rekening koran; menebak kombinasi cicilan dengan AI; membayar sebagian dari cicilan.
- **Tanya dulu:** denda keterlambatan atau bunga otomatis; menggabungkan penyedia berbeda dalam satu pembayaran.

## Belum diterapkan

- **Tahap 2:** G5 (pilihan "Beberapa sekaligus" di pertanyaan "Cicilan yang mana?" pada Catat dan Tanya AI), K4 (melunasi sebagian saldo kantong utang paylater di lembar yang sama), dan kartu "Pilih cicilan yang dibayar" di pratinjau impor untuk kombinasi ambigu/nol (sekarang jatuh ke pindah kantong ke kantong utang).
- `pembayaran_id` pada baris hasil impor (butuh menulis ulang RPC `impor_rekening`, sebaiknya dengan database uji).
- E2E dan pemeriksaan layar di browser (lihat Pengujian).
