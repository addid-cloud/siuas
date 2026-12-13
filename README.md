# Supplywise — SPK Supplier

Aplikasi Next.js App Router + TypeScript untuk skema PostgreSQL SPK Supplier yang sudah dipasang. Project: `A:\Code\siuas`. Server lokal: **http://127.0.0.1:3000** (gunakan host persis ini, bukan localhost, karena proteksi Origin).

## Jalankan

Node.js 22+ dan npm diperlukan.

```bash
npm ci
npm run dev
# atau produksi:
npm run build
npm start
```

`.env.local` lokal telah disiapkan dan masuk `.gitignore`; jangan salin ke Git, log, screenshot, atau client. Untuk instalasi lain, salin `.env.example`, isi `DATABASE_URL`, `SESSION_SECRET` acak minimal 48 karakter, dan `APP_ORIGIN` persis origin aplikasi. Contoh pembangkitan secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Gunakan TLS verify-full. Jalankan [migrasi bobot kriteria sesi](migrations/001-session-criterion-weights.sql) pada skema aplikasi setelah skema dasar terpasang, sebelum menjalankan versi ini. Migrasi menambahkan kolom `session_criteria.weight` dan bisa dijalankan ulang.

## Mulai menggunakan

1. Buka URL. Jika users kosong, buat administrator pertama dengan password sendiri (12–72 karakter). Tidak ada default password atau admin otomatis. Onboarding diserialisasi advisory transaction lock dan pengecekan ulang users.
2. Tambah supplier aktual dan akun DM di Tim & akses. Admin/moderator dapat mengelola master dan sesi; DM hanya input/submission sendiri; viewer hanya baca. Semua pengguna aktif dapat membaca ruang kerja dan hasil; bukan sistem multi-tenant.
3. Buat sesi dan pilih minimal 3 supplier aktif dan 3 kriteria aktif di draf. Tetapkan bobot tiap kriteria, dengan total positif, lalu simpan konfigurasi dan buka penilaian. Pada saat sesi dibuka, semua akun aktif berperan DM otomatis terdaftar untuk seluruh supplier sesi. Minimal 2 DM aktif diperlukan.
4. Tiap DM mengisi nilai setiap supplier untuk semua kriteria, menyimpan, lalu submit. Nilai rasio harus positif dan nilai ordinal harus berupa bilangan bulat 1–5. DM dapat menyimpan penilaian parsial. Submit memvalidasi kelengkapan nilai yang sudah tersimpan.
5. Semua anggota harus submitted. Moderator menjalankan kalkulasi, memeriksa tabel/JSON langkah lengkap, dan finalisasi. Membuka ulang anggota mengembalikan sesi ke open; snapshot lama tetap dapat dibaca tetapi tidak siap difinalisasi. Hitung ulang membuat run baru.
6. CSV mengekspor run terpilih menggunakan nama snapshot. Supplier diarsipkan lewat is_active, bukan dihapus; riwayat tetap utuh. Definisi kriteria tipe/skala/unit yang terpakai dilindungi trigger; untuk definisi baru, buat kode kriteria baru.

## Algoritme & integritas

TOPSIS dihitung dari matriks nilai tiap DM. Semua DM dan supplier memakai bobot kriteria sesi yang sama. Setelah normalisasi vektor dan bobot, metode menghitung solusi ideal benefit/cost, jarak Euclidean, dan closeness D-/(D+ + D-). Jika kedua jarak nol, closeness adalah 0,5. Borda memberi poin dari jumlah supplier hingga 1, sehingga tiga supplier mendapat 3, 2, dan 1 poin per DM. DM memiliki kontribusi setara dan poinnya dijumlahkan. Closeness yang seri dalam toleransi absolut 1e-10 mendapat rata-rata poin posisi yang ditempati. Peringkat seri mengikuti urutan kompetisi (1, 1, 3). Rata-rata closeness ditampilkan sebagai statistik deskriptif.

Untuk sesi lama yang sudah dibuka, moderator menetapkan satu set bobot kriteria di detail sesi, lalu menjalankan kalkulasi baru. Daftar peserta dan nilai tersimpan bisa langsung digunakan. Versi perhitungan lama tetap tersedia di riwayat.

Parent decision_sessions di-lock FOR UPDATE pada semua operasi sesi. Snapshot dan hasil TOPSIS/Borda dibuat atomik dalam transaksi; calc_run naik per sesi; payload menyimpan nama asli supplier/kriteria, tipe/skala/satuan, anggota, input, fingerprint SHA-256, matriks normalisasi, bobot, ideal, jarak, closeness, rank dan kebijakan. Finalisasi memerlukan status calculated, seluruh DM submitted, input fingerprint sama, serta jumlah baris lengkap dari run **terbaru**. Locked ditolak di backend dan trigger DB; riwayat tidak ditimpa. Konflik/deadlock mengembalikan pesan untuk retry pengguna, tidak ada auto-retry tersembunyi.

## Keamanan

bcrypt cost 12; signed JWT HS256 exp 8 jam dengan issuer/audience; cookie HttpOnly, SameSite Strict, Secure otomatis bila APP_ORIGIN HTTPS. Setiap request membaca user aktif dari DB sehingga deactivation langsung berlaku. Logout menghapus cookie (token curian tetap berlaku sampai expiry; rotasi SESSION_SECRET mencabut semua token). Exact Origin + JSON content type melindungi mutation dari CSRF. SQL values diparameterkan; Zod memvalidasi UUID, enum, batas panjang/numerik; audit mencatat operasi tanpa password. Login/bootstrap throttling 10 request/15 menit per IP/process, bukan rate limiter terdistribusi. Proxy harus menimpa x-forwarded-for, bukan mempercayai nilai client. Jalankan di HTTPS dan tambahkan limiter edge untuk publik. Bootstrap adalah first-claim flow: jangan mengekspos instalasi kosong ke jaringan publik sebelum pemilik membuat admin.

Tidak menambah tabel autentikasi atau menyentuh neon_auth. Kredensial DB lokal yang diberikan kemungkinan owner: produksi harus memakai role DML least-privilege yang tidak dapat menonaktifkan trigger. Tidak mengubah grants remote. Header CSP, frame deny, nosniff diterapkan. CSV meng-escape quote dan formula-leading characters. Metadata pengguna bukan password hanya untuk akun login; password hash tidak dikirim client.

## Verifikasi aktual

```bash
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
npx playwright install chromium
npx tsx scripts/browser-qa.ts
```

Unit test mencakup TOPSIS benefit/cost, bobot bersama, peringkat seri, poin Borda, dan validasi input. Integration test memakai skema yang dibuat dan dibatalkan dalam satu transaksi. Browser QA memakai skema tersendiri yang dibersihkan setelah pengujian. Kedua pengujian membaca skema dasar di `A:/sistem informasi/modul 8/spk_supplier_postgresql.sql` dan menerapkan migrasi bobot kriteria sesi pada skema uji. Sesuaikan path skema dasar bila dipindahkan.

## Batasan yang disengaja

Tidak ada self-service reset password/email invitation/2FA, edit role akun, penghapusan supplier permanen, atau deployment Vercel. Akun baru dibuat admin dan password dikirim lewat saluran aman. Sesi deadline didukung API (ISO timestamp) tetapi editor UI belum tersedia. Batas UI/API adalah 100 supplier, 30 kriteria, dan 3000 nilai per penyimpanan. Semua data ruang kerja dimuat pada login; paging server-side belum tersedia untuk skala besar. Snapshot steps JSON lengkap, belum visualisasi matrix tab per DM. Logout mobile tersedia di header. CSP memakai unsafe-inline untuk kompatibilitas Next; nonce hardening belum diterapkan. Throttling memory tidak cocok multi-instance. Belum load/concurrency stress benchmark atau audit keamanan eksternal.
