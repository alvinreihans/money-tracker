-- Perbaikan SPEC-kantong-sendiri U1: user_accounts.saldo_sementara hanya boleh diisi saat INSERT
-- (migrasi 20261120000000 hanya memberi `grant insert`), tetapi database ternyata memberi role authenticated hak UPDATE
-- pada kolom ini (attacl authenticated=aw) tanpa ada migrasi di repo yang memberikannya, sehingga user bisa menyalakan
-- lagi penanda lewat update dan `npm run uji:isolasi` gagal. Aplikasi hanya meng-INSERT kolom ini (pindah-server.ts,
-- RPC impor_rekening); trigger saldo_sementara_mati mematikannya sendiri tanpa butuh hak user.
-- Hanya mencabut satu hak kolom; tidak menyentuh data.
revoke update (saldo_sementara) on public.user_accounts from authenticated, anon;
