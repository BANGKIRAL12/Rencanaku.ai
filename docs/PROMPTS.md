# PROMPTS - Rencanaku.ai
Versi: 1.0 | Tanggal: 19 Desember 2026 | Berdasarkan: PRD.md v1.0, PLAN.md v1.0, DESIGN.md v1.0

## Cara pakai
1. Kirim **satu blok** ke agent (OpenCode), tunggu selesai, uji hasilnya, baru kirim blok berikutnya. Jangan menggabungkan blok.
2. Bila ada error: jangan lanjut. Laporkan lewat tombol "Ada masalah?" di Rencanaku.ai (atau jelaskan manual) untuk mendapat prompt perbaikan.
3. Setelah step berhasil dan diuji, tandai selesai lalu lanjut. Blok bernomor sama dengan step di `PLAN.md` (Step N = S-N).

## File yang harus ada di repo sebelum Step 0
Buat folder repo kosong, lalu taruh:
- `AGENTS.md` di root (isinya ada di bagian "File konteks agent" paling bawah dokumen ini).
- `docs/PRD.md`, `docs/PLAN.md`, `docs/DESIGN.md`, `docs/PROMPTS.md`.

Step 0 hanya menyiapkan repo; paket dipasang di Step 1.

---

## Step 0 - Persiapan repo dan file konteks
Memastikan lingkungan dan file acuan lengkap sebelum coding dimulai.

```
Konteks: baca AGENTS.md, lalu docs/PRD.md bagian 1, 3, 6, dan 7 serta docs/PLAN.md (Aturan Umum dan Ringkasan Fase). Belum ada step sebelumnya.
Tugas: menyiapkan repo kosong agar siap dikerjakan step demi step, tanpa memasang paket dan tanpa menulis kode aplikasi.
Yang harus dibuat/diubah:
- Periksa `node -v` (harus 24.x) dan `npm -v`. Bila Node bukan 24.x, berhenti dan beri tahu pengguna.
- Periksa AGENTS.md, docs/PRD.md, docs/PLAN.md, docs/DESIGN.md, docs/PROMPTS.md ada. Bila ada yang hilang, berhenti dan minta pengguna menaruhnya.
- `git init` (cabang `main`) bila belum ada repo.
- `.gitignore` berisi: `node_modules/`, `.next/`, `data/`, `data-dev/`, `*.log`, `.env*`, `coverage/`, `playwright-report/`, `test-results/`.
- `README.md` sementara berisi nama proyek dan satu kalimat deskripsi (diganti di Step 35).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; jangan membuat package.json atau kode aplikasi.
Selesai jika:
- `git status` bersih setelah commit, dan semua lima file acuan terlacak git.
- `.gitignore` memuat semua entri di atas.
Setelah selesai: ringkas hasil dalam maks 5 baris, lalu berhenti. Commit: "chore: siapkan repo dan dokumen acuan".
```

## Step 1 - Scaffold proyek dan tooling
Membuat kerangka Next.js 16 dengan semua dependensi dipin persis dan tooling yang lulus.

```
Konteks: baca docs/PRD.md bagian 6 (6.1 dan 6.2), 7 (7.1 sampai 7.4), 10.1, NFR-02, NFR-09, NFR-10, dan docs/PLAN.md Step S-01. Step 0 sudah selesai. Untuk UI baca docs/DESIGN.md bagian 2, 3, dan 12.3.
Tugas: membuat kerangka proyek dengan semua dependensi bagian 6.1 terpasang dengan versi tepat, konfigurasi, token desain, dan tooling yang lulus.
Yang harus dibuat/diubah:
- `package.json`: `engines.node` `>=22.0.0 <25`, skrip bagian 7.4 (skrip `app`, `reset-password`, `mock-gateway`, `db:*` boleh menunjuk ke berkas yang dibuat di step lanjutan atau berupa stub yang jelas), dependensi dipasang dengan perintah dua baris di PRD 6.1 (`npm install -E`). Catatan kompatibilitas PRD 6.2 wajib dipatuhi.
- `tsconfig.json` (strict, alias `@/*` ke `src/*`), `next.config.ts` (`serverExternalPackages`: better-sqlite3, sharp, @node-rs/argon2; header keamanan sesuai NFR-02), `postcss.config.mjs`, `eslint.config.mjs` (larangan impor `@/server/*` dari berkas klien dan dari `src/components/**`), `vitest.config.ts`, `playwright.config.ts`.
- `src/app/globals.css` memakai potongan di DESIGN.md 12.3 (token terang dan gelap, `@custom-variant dark`, `@theme inline`); `layout.tsx` dengan font Geist dari paket `geist` dan `<html lang="id">`; `page.tsx` placeholder.
- Kerangka folder sesuai PRD 7.1 (folder kosong boleh berisi `.gitkeep`), `src/lib/strings.ts`, logger JSON satu baris dengan redaksi `apiKey`, `authorization`, `password`, `cookie` (NFR-09), satu tes contoh.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; jangan membuat database, auth, atau fitur.
- Periksa dokumentasi Next.js 16.5.3 dan Tailwind 4.3.5 untuk sintaks terbaru.
Selesai jika:
- `npm ci` bersih tanpa ERESOLVE dan `npm ls --depth=0` menunjukkan versi sama dengan PRD 6.1.
- `npm run lint`, `typecheck`, `test`, dan `build` lulus.
- `npm run dev` menampilkan halaman dengan font Geist dan warna token; `curl -I` menampilkan header CSP, X-Content-Type-Options, Referrer-Policy, X-Frame-Options.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "chore: scaffold Next.js 16 dan tooling".
```

## Step 2 - Database, migrasi, dan perintah satu langkah
Skema data lengkap dan `npm run app` yang menjalankan aplikasi dari repo bersih.

```
Konteks: baca docs/PRD.md bagian 8 (seluruh tabel), 7.3, FR-41, NFR-08, NFR-09, dan docs/PLAN.md Step S-02. Step 1 sudah selesai.
Tugas: membuat skema database 15 tabel dengan migrasi, klien SQLite, skrip migrasi dan skrip run satu perintah, endpoint health, dan tugas startup.
Yang harus dibuat/diubah:
- `src/server/db/schema.ts` (Drizzle, 15 tabel persis bagian 8: kolom, tipe, kunci, indeks, CASCADE) dan `client.ts` (better-sqlite3, WAL, `busy_timeout` 5000, `foreign_keys=ON`, `DATA_DIR` default `./data`).
- `drizzle.config.ts`, migrasi awal di `drizzle/` (hasil `drizzle-kit generate`), `scripts/migrate.mjs` (menjalankan migrasi, mengisi `PRAGMA user_version`).
- `scripts/run.mjs`: cek Node sesuai `engines`, buat `DATA_DIR` dan `data/.secret` (32 byte acak, izin 600) bila belum ada, migrasi, `next build` bila `.next` belum ada atau flag `--rebuild`, jalankan server di `APP_HOST` (default 127.0.0.1) dan `APP_PORT` (default 3000), cetak URL dan petunjuk Tailscale Serve; setel `NEXT_TELEMETRY_DISABLED=1`. Harus berjalan di Windows, macOS, Linux (tanpa bash).
- `GET /api/health` (tanpa auth) membalas `{status:"ok", version}`.
- Tugas startup: run `berjalan` menjadi `gagal` dan kosongkan `running_run_id`; hapus lampiran draf lebih dari 24 jam (baris dan berkas) dan `login_attempts` lebih dari 24 jam.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; jangan membuat endpoint selain health.
- Periksa dokumentasi drizzle-orm 0.45.4 dan drizzle-kit 0.31.11 untuk API terbaru.
Selesai jika:
- Pada repo bersih `npm run app` membuka http://127.0.0.1:3000 dan `/api/health` membalas ok.
- Port terpakai mencetak "Port 3000 dipakai, gunakan APP_PORT=xxxx"; Node di bawah 24 mencetak versi dibutuhkan dan keluar dengan kode 1.
- Tes unit: migrasi dari kosong membuat 15 tabel dan `user_version` terisi; tugas startup mengubah run `berjalan` menjadi `gagal`.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: skema database, migrasi, dan perintah run".
```

## Step 3 - Tema, primitif UI, dan kerangka halaman
Sistem desain dasar Monokrom Fokus dan kerangka header, sidebar, dan halaman.

```
Konteks: baca docs/PRD.md FR-15, bagian 10.1 sampai 10.6, NFR-04, docs/PLAN.md Step S-03, dan docs/DESIGN.md bagian 2, 5, 6, 8.1, 8.2, 8.4, 9, 11, 12. Step 2 sudah selesai.
Tugas: membuat pengelola tema, komponen primitif, header, kerangka sidebar, dan layout dasar halaman sesuai DESIGN.md.
Yang harus dibuat/diubah:
- Pengelola tema: cookie `theme` dibaca server, atribut `data-theme` pada `<html>`, skrip inline kecil di `<head>` bila cookie belum ada (ikuti `prefers-color-scheme` lalu tulis cookie), toggle tema tanpa kedipan.
- `src/components/ui/`: tombol (semua varian, ukuran, dan state), input, textarea, checkbox, radio, segmented control, dialog konfirmasi, toast (aria-live), tabs, badge atau chip, skeleton, banner, keadaan kosong. Pakai radix-ui; styling hanya dengan token.
- Header (logo mark, nama aplikasi, tombol garis tiga di kanan atas) dan `Sidebar` dari kiri sebagai overlay dengan scrim (Esc dan klik scrim menutup, fokus kembali ke tombol garis tiga), berisi tombol "Proyek baru" (belum berfungsi), area daftar proyek kosong, toggle tema dan tombol Pengaturan di bagian bawah.
- Layout dasar halaman sesuai DESIGN.md 5.1 dan 5.3 (belum ada konten fitur); teks dari `src/lib/strings.ts`.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; jangan membuat auth, API, atau daftar proyek nyata.
- Tidak ada hex atau piksel bebas di komponen; ikuti DESIGN.md bagian 12.
Selesai jika:
- Toggle tema bertahan setelah muat ulang tanpa kedipan; kontras sesuai DESIGN.md 2.4.
- Sidebar membuka dari kiri, menutup dengan Esc atau klik scrim, dan fokus kembali ke pemicu.
- Tes unit pembuat cookie tema; tampilan benar di 390px dan 1280px pada tema terang dan gelap.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: tema, primitif UI, dan kerangka halaman".
```

## Step 4 - Autentikasi
Satu password bersama dengan sesi aman, pembatas login, dan reset lewat terminal.

```
Konteks: baca docs/PRD.md FR-01, FR-02, FR-03, NFR-02, bagian 9.1, 9.2 (endpoint auth), bagian 8 (`auth`, `login_attempts`), docs/PLAN.md Step S-04, dan docs/DESIGN.md bagian 5.3 (Login) dan 8.2. Step 3 sudah selesai.
Tugas: mengamankan seluruh aplikasi dengan password bersama, sesi cookie, pembatas percobaan login, dan skrip reset password.
Yang harus dibuat/diubah:
- `src/server/auth/crypto.ts` (AES-256-GCM, kunci turunan HKDF dari `APP_SECRET` atau `data/.secret`; format `iv.tag.ciphertext` base64), `password.ts` (argon2id: memori min 19 MiB, time cost 2, parallelism 1), `session.ts` (iron-session, cookie `rencanaku_session`, httpOnly, SameSite=Lax, `secure` dari `x-forwarded-proto` bila permintaan dari loopback atau HTTPS, umur 7 hari diperpanjang saat aktif, `session_epoch`), `rate-limit.ts` (5 gagal per IP dan 10 global dalam 10 menit, kunci 15 menit; IP dari `x-forwarded-for` hanya bila koneksi dari loopback), `requireSession()`.
- Pemeriksaan Origin untuk permintaan POST, PUT, PATCH, DELETE (host `Origin` harus sama dengan `Host` atau `x-forwarded-host`; salah: 403 `FORBIDDEN_ORIGIN`). Penjaga akses global (middleware atau proxy sesuai dokumentasi Next.js 16.5.3) ditambah `requireSession()` di setiap route handler.
- Endpoint `/api/auth/setup`, `login`, `logout`, `session`, `change-password` dengan format error bagian 9.1; `/login` (mode "Buat password" dengan konfirmasi dan mode "Masuk"; parameter `next` hanya path internal).
- `scripts/reset-password.mjs` (input tersembunyi dua kali, maksimal 3 percobaan, menaikkan `session_epoch`, mengosongkan `login_attempts`; database belum ada: pesan "Belum ada data, jalankan aplikasi dulu").
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; pesan gagal login selalu generik; password tidak pernah masuk log.
- Periksa dokumentasi iron-session 9.1.1 dan @node-rs/argon2 2.2.2.
Selesai jika:
- Setup, login, logout, dan ubah password bekerja; sesi lama tidak valid setelah password diubah; Origin salah dibalas 403.
- Login ke-6 dalam 10 menit dari satu IP dibalas 429 dengan sisa waktu kunci.
- `npm run reset-password` mengganti password dan sesi lama ditolak.
- Tes unit (AES-GCM bolak-balik, argon2id, pembatas login) dan tes integrasi alur auth lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: autentikasi password dan sesi".
```

## Step 5 - CRUD proyek dan daftar di sidebar
Membuat, membuka, mengganti nama, dan menghapus proyek.

```
Konteks: baca docs/PRD.md FR-15, bagian 8 (`projects`), bagian 9.2 (endpoint proyek), docs/PLAN.md Step S-05, docs/DESIGN.md bagian 8.4 (Sidebar, keadaan kosong, skeleton). Step 4 sudah selesai.
Tugas: menyediakan API CRUD proyek dan menampilkannya di sidebar.
Yang harus dibuat/diubah:
- `GET/POST /api/projects`, `GET/PATCH/DELETE /api/projects/:id` (validasi zod; judul 1-120 karakter; POST di step ini hanya membuat proyek dengan tahap `analisis` dan judul; pembuatan lewat prompt di Step 8). Hapus proyek menghapus baris anak (CASCADE) dan folder `data/uploads/<projectId>`.
- Daftar proyek di sidebar: terurut `updated_at` menurun; judul, chip tahap, waktu relatif; skeleton saat memuat, keadaan kosong "Belum ada proyek"; menu per proyek (Ganti nama, Hapus dengan dialog konfirmasi); tombol "Proyek baru" mengarahkan ke `/`.
- `src/app/project/[id]/page.tsx` sementara (menampilkan judul proyek; 404 bila tidak ada). Menghapus proyek yang sedang dibuka mengarahkan ke `/`.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; semua endpoint memakai `requireSession()`.
Selesai jika:
- Daftar terurut `updated_at` menurun; hapus proyek menghapus baris anak dan folder lampirannya.
- Tes integrasi CRUD dan cascade lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: CRUD proyek dan daftar sidebar".
```

## Step 6 - Pengaturan gateway dan pengaturan umum
Gateway AI dapat diatur dan dites, dengan API key tersimpan terenkripsi.

```
Konteks: baca docs/PRD.md FR-04, FR-05, FR-08, NFR-02, bagian 8 (`settings`), 9.2 (endpoint settings), docs/PLAN.md Step S-06, docs/DESIGN.md bagian 5.3 (Pengaturan) dan 8.2, 8.4. Step 5 sudah selesai.
Tugas: membuat halaman Pengaturan dengan bagian Gateway, Umum, dan Keamanan, beserta endpoint dan tes koneksi.
Yang harus dibuat/diubah:
- `GET/PUT /api/settings` (tanpa rahasia: hanya `hasApiKey` dan `apiKeyLast4`; `apiKey` opsional dan `clearApiKey`; key dienkripsi dengan `auth/crypto.ts`), `POST /api/settings/test-connection` (`GET {base}/models`, timeout 10 detik, pesan spesifik: URL tidak valid, host tidak terjangkau atau timeout, 401/403, 404 dengan saran `/v1`, respons bukan JSON), `POST /api/settings/test-model` (chat singkat `max_tokens` 5).
- `/settings` dengan kartu Gateway (nama, Base URL, API key, tombol Tes koneksi dan Tes model), Umum (bahasa suara default `id-ID`, model transkripsi, jumlah frame 4-24 default 12, anggaran konteks 4000-200000 default 24000, saklar Tinjau dokumen otomatis default aktif, saklar Tampilkan perkiraan biaya default mati), dan Keamanan (ubah password dari Step 4). Setiap kartu punya tombol Simpan sendiri. Nilai di luar rentang ditolak 422 dengan pesan rentang.
- Base URL: wajib http atau https, trailing slash dinormalkan, `localhost` diizinkan. Mengosongkan kolom key saat edit mempertahankan key lama; tombol "Hapus key" menghapusnya. Perubahan gateway mengosongkan cache model (tabel dibuat di Step 7; di sini cukup memanggil fungsi pembersih yang aman bila tabel kosong).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; API key tidak boleh muncul di respons, log, atau pesan error.
Selesai jika:
- `GET /api/settings` tidak pernah memuat API key (tes integrasi memeriksa seluruh body).
- Tes koneksi menampilkan pesan yang benar untuk setiap kasus error (diuji dengan server tiruan sederhana).
- Nilai Umum tersimpan dan berlaku tanpa muat ulang.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pengaturan gateway dan umum".
```

## Step 7 - Daftar model dan kemampuan model
Daftar model dari gateway beserta kemampuan gambar dan harga.

```
Konteks: baca docs/PRD.md FR-06, bagian 8 (`models_cache`), 9.2 (endpoint models), docs/PLAN.md Step S-07, docs/DESIGN.md bagian 8.2 dan 8.4. Step 6 sudah selesai.
Tugas: mengambil, menyimpan, dan mengatur daftar model serta kemampuannya.
Yang harus dibuat/diubah:
- `GET /api/models` (dari cache, mengambil dari gateway bila kosong; `fromCache`), `POST /api/models/refresh`, `PUT /api/models/:id` (`supportsImage`, `priceIn`, `priceOut`).
- Parser kemampuan: `image` didukung bila metadata modalitas ada (mis. `architecture.input_modalities` memuat `image`, atau `capabilities`/`modalities`), jika tidak dianggap teks saja. `capability_source` `manual` mengalahkan `auto` dan bertahan saat refresh.
- Model yang hilang dari gateway tetap tersimpan dengan `available = 0`; endpoint gagal mengembalikan cache dengan peringatan. Simpan `settings.default_model_id`.
- Bagian "Model" di `/settings`: pencarian, saklar "Mendukung gambar", harga masuk dan keluar per 1 juta token, tombol "Muat ulang daftar".
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum membuat dropdown di beranda.
Selesai jika:
- Daftar 40 model tampil dan dapat dicari; pilihan manual bertahan setelah muat ulang daftar.
- Model yang hilang tampil sebagai tidak tersedia; endpoint gagal menampilkan cache dengan peringatan.
- Tes unit parser kemampuan dan tes integrasi dengan server tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: daftar model dan kemampuan model".
```

## Step 8 - Prompt box, dropdown model, dan beranda
Beranda sesuai desain dengan prompt box dan dropdown model custom.

```
Konteks: baca docs/PRD.md FR-09, FR-10, FR-18 (draf), bagian 10.2, 10.6, docs/PLAN.md Step S-08, dan docs/DESIGN.md bagian 5.3 (Beranda), 7, 8.3, 9, 11. Step 7 sudah selesai.
Tugas: membuat halaman beranda dengan sapaan, prompt box, dan dropdown model custom yang dapat dicari.
Yang harus dibuat/diubah:
- `PromptBox` (area teks tumbuh sampai 40% viewport, baris bawah: plus, dropdown model, mikrofon sebagai tombol nonaktif dengan tooltip sementara, kirim; maksimal 20.000 karakter), `ModelCombobox` (radix-ui popover dan cmdk: kolom cari di atas, lencana "Gambar", centang model aktif, navigasi panah, Enter, Esc, Home, End, keadaan memuat, kosong, dan error, lebar maks(pemicu, 320) dibatasi viewport), tombol plus membuka menu (item gambar, dokumen, rekaman layar nonaktif sementara).
- Halaman `/`: sapaan "Mau bikin apa?", prompt box di tengah (maks 720px), banner "Atur gateway dulu" dengan tautan ke `/settings` bila gateway belum diatur (kirim nonaktif).
- `POST /api/projects` diperluas: `{text, attachmentIds[], modelId}` membuat proyek dan pesan pertama, mengembalikan `{projectId}`; setelah sukses pengguna dipindah ke `/project/:id`. Judul sementara 40 karakter pertama prompt.
- Draf prompt per proyek di localStorage (debounce 500 ms). Enter mengirim di desktop, Shift+Enter baris baru; di layar sentuh Enter selalu baris baru.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum ada unggah, suara, atau streaming.
- Ikuti DESIGN.md: token saja, seluruh state komponen, dropdown bukan bawaan browser.
Selesai jika:
- Mengetik "gpt" menyaring 200 model di bawah 100 ms; panah, Enter, dan Esc bekerja dan fokus kembali ke pemicu.
- Kirim dinonaktifkan bila gateway belum diatur atau teks kosong.
- Tampilan benar di 390px (dropdown berlebar penuh) dan tema terang dan gelap; seluruh dropdown dapat dioperasikan dengan keyboard.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: beranda, prompt box, dan dropdown model".
```

## Step 9 - Lampiran dan ekstraksi
Unggah gambar dan dokumen yang diproses sesuai kemampuan model.

```
Konteks: baca docs/PRD.md FR-11, FR-38 (estimasi token), NFR-02 (berkas), bagian 8 (`attachments`), 9.2 (endpoint lampiran), docs/PLAN.md Step S-09, docs/DESIGN.md bagian 8.3 (AttachMenu, AttachmentChip). Step 8 sudah selesai.
Tugas: membuat unggahan lampiran dengan pemrosesan di server dan antarmuka chip di prompt box.
Yang harus dibuat/diubah:
- `POST /api/attachments` (multipart `file`, `modelId`), `GET /api/attachments/:id` (opsi `thumb=1`), `DELETE /api/attachments/:id`. Draf disimpan dengan `project_id` NULL di `data/uploads/_draft/` lalu dipindah ke `data/uploads/<projectId>/` saat pesan dikirim; nama berkas di disk memakai UUID (nama asli hanya di kolom).
- `src/server/files/`: gambar diperkecil (sisi terpanjang maks 1600px), WebP kualitas 85, EXIF dibuang (sharp); PDF diekstrak teksnya (unpdf); HTML diubah ke markdown tanpa skrip dan gaya (turndown); md, txt, json, csv dibaca UTF-8. Teks maksimal 200.000 karakter (lebih: dipotong dan `truncated = 1`). Batas: 20 MB gambar, 25 MB dokumen, 10 lampiran per pesan. Tipe di luar daftar: 415. PDF tanpa teks: tolak dengan saran "Unggah halaman sebagai gambar". Berkas non-UTF-8: tolak dengan pesan encoding. Hitung `token_estimate` (gpt-tokenizer).
- UI: `AttachMenu` (gambar, dokumen; rekaman layar tetap nonaktif), seret-lepas dan tempel gambar dari papan klip, `AttachmentChip` (miniatur, nama, ukuran, perkiraan token, hapus), item gambar nonaktif untuk model teks saja (tooltip "Model ini hanya mendukung teks"), blokir kirim bila model teks saja dan masih ada gambar ("Hapus gambar atau pilih model yang mendukung gambar").
- Perluas `POST /api/projects` agar memproses `attachmentIds` (memindahkan draf dan mengaitkan ke pesan).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; teks lampiran nanti dikirim ke AI dalam `<lampiran nama="...">...</lampiran>` sebagai data (Step 15 dan seterusnya).
Selesai jika:
- Screenshot 8 MB menjadi WebP terkompresi dan berpindah ke folder proyek saat pesan dikirim.
- PDF tanpa teks, berkas non-UTF-8, dan tipe tak dikenal ditolak dengan pesan benar.
- Tes integrasi untuk gambar, PDF, HTML, dan batas ukuran lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: lampiran dan ekstraksi".
```

## Step 10 - Rekaman layar menjadi frame
Video diubah di browser menjadi frame bertanda waktu.

```
Konteks: baca docs/PRD.md FR-12, FR-08 (jumlah frame), docs/PLAN.md Step S-10, docs/DESIGN.md bagian 8.3 dan 8.4 (Dialog). Step 9 sudah selesai.
Tugas: mengaktifkan item "Rekaman layar" yang mengambil frame video di browser dan mengunggahnya sebagai lampiran.
Yang harus dibuat/diubah:
- Dialog jumlah frame (4-24, default dari Pengaturan) sebelum ekstraksi.
- Ekstraksi di klien: elemen video dan canvas, N frame berjarak merata, JPEG kualitas 0,8, sisi terpanjang maks 1280px; hanya frame yang diunggah (video asli tidak diunggah atau disimpan) lewat `POST /api/attachments` dengan `frameGroup` dan `frameLabel` "frame i/N (mm:ss)".
- Indikator progres dan tombol batal; codec tidak didukung: "Format video tidak didukung browser, gunakan MP4 (H.264) atau WebM". Item menu nonaktif untuk model teks saja.
- Frame tampil sebagai satu grup chip dan dikirim sebagai gambar.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya (tanpa ffmpeg).
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Video MP4 H.264 berdurasi 2 menit dengan N=12 menghasilkan 12 frame bertanda waktu; video asli tidak pernah diunggah.
- Codec tidak didukung menampilkan pesan yang benar; pembatalan menghentikan proses dan membersihkan frame yang sudah terunggah.
- Tes unit untuk penghitung timestamp dan label frame lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: ekstraksi frame dari rekaman layar".
```

## Step 11 - Voice-to-text dan transkripsi gateway
Tombol mikrofon berfungsi lewat browser atau gateway.

```
Konteks: baca docs/PRD.md FR-13, FR-14, FR-08 (bahasa suara dan model transkripsi), docs/PLAN.md Step S-11, docs/DESIGN.md bagian 8.3 (tombol mikrofon) dan 9. Step 10 sudah selesai.
Tugas: mengaktifkan tombol mikrofon dengan Web Speech API dan cadangan transkripsi lewat gateway.
Yang harus dibuat/diubah:
- `MicButton`: Web Speech API (`SpeechRecognition` atau `webkitSpeechRecognition`) dengan bahasa dari Pengaturan; hasil sementara dan final disisipkan di posisi kursor tanpa menghapus teks yang ada; klik lagi untuk berhenti; saat merekam latar `--accent-subtle`, ikon `--accent`, cincin berdenyut 1,2 detik (statis bila reduced motion).
- Cadangan: MediaRecorder (webm/opus, maks 120 detik) ke `POST /api/transcribe` (multipart `audio`, maks 25 MB) yang meneruskan ke `{base}/audio/transcriptions` dengan model dari Pengaturan; rekaman tidak disimpan di server. Gateway 404/501: toast "Gateway tidak mendukung transkripsi".
- Logika pemilihan: browser mendukung dan konteks aman: Web Speech; konteks tidak aman (HTTP selain localhost) atau API tidak ada: transkripsi gateway bila model transkripsi diatur, selain itu tombol nonaktif dengan tooltip ("Butuh HTTPS atau localhost" atau "Browser tidak mendukung"). Izin ditolak: toast panduan.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Dengan izin diberikan, teks final tersisip tanpa menghapus teks yang ada (verifikasi dengan tiruan SpeechRecognition di tes).
- Rekaman lebih dari 25 MB ditolak; endpoint `/api/transcribe` teruji dengan server tiruan.
- Tombol benar di tiga kondisi: dukungan penuh, konteks tidak aman dengan model transkripsi, dan tanpa keduanya.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: voice-to-text dan transkripsi gateway".
```

## Step 12 - Klien gateway dan inti AI
Satu lapisan panggilan AI yang tervalidasi, dapat dibatalkan, dan dapat dites.

```
Konteks: baca docs/PRD.md FR-17 (server), FR-34, bagian 9.3, 9.4, bagian 12 (gateway tiruan), NFR-08, bagian 8 (`ai_runs`, `settings.gateway`), dan docs/PLAN.md Step S-12. Step 11 sudah selesai.
Tugas: membuat klien gateway, skema keluaran AI, perbaikan JSON otomatis, pencatatan run, protokol SSE, penguncian run, dan gateway tiruan.
Yang harus dibuat/diubah:
- `src/server/ai/gateway.ts`: klien OpenAI-compatible lewat `ai` dan `@ai-sdk/openai-compatible` (base URL dan API key terdekripsi hanya di server); mode keluaran terstruktur bawaan bila didukung, jatuh ke mode `prompted` (instruksi "keluarkan hanya JSON") dan simpan `structuredOutput` di `settings.gateway`; dukungan streaming teks, pembatalan (AbortSignal) hingga ke gateway, dan deteksi `finish_reason` `length`.
- `src/server/ai/schemas.ts`: semua skema zod bagian 9.3. Ekstraktor JSON (buang pagar kode, ambil objek seimbang pertama), validasi zod, maksimal 2 percobaan perbaikan dengan pesan galat zod; gagal: error `OUTPUT_INCOMPLETE` (502).
- Pencatatan `ai_runs` (token masuk dan keluar dari `usage` atau perkiraan dengan gpt-tokenizer; `usage_estimated`), pembantu SSE dengan event `meta`, `delta`, `card`, `progress`, `doc`, `usage`, `done`, `error`, penguncian satu run aktif per proyek (`running_run_id`; run kedua: 409 `RUN_IN_PROGRESS`).
- `scripts/mock-gateway.mjs` (HTTP kompatibel OpenAI: `GET /v1/models`, `POST /v1/chat/completions` stream dan non-stream, `POST /v1/audio/transcriptions`) dengan fixture di `tests/fixtures/` untuk skenario: normal, terpotong, JSON tidak valid lalu valid, 401, timeout, aliran lambat.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum membuat UI chat atau tahap.
- Periksa dokumentasi `ai` 7.1.10 dan `@ai-sdk/openai-compatible` 3.0.107 untuk nama API terbaru. Tes tidak boleh memanggil API sungguhan.
Selesai jika:
- Gateway tiruan membalas JSON berpagar kode dengan satu field hilang dan perbaikan otomatis menghasilkan objek valid; tiga kegagalan berturut-turut menghasilkan `OUTPUT_INCOMPLETE`.
- Abort klien menghentikan permintaan ke gateway; run kedua pada proyek sama dibalas 409.
- Tes unit dan integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: klien gateway AI dan inti validasi".
```

## Step 13 - Ruang kerja proyek dan chat streaming
Pengguna mengirim prompt di proyek dan melihat jawaban AI mengalir.

```
Konteks: baca docs/PRD.md FR-16, FR-17, FR-09 (alur kirim), bagian 9.4, 10.4, bagian 8 (`messages`), docs/PLAN.md Step S-13, dan docs/DESIGN.md bagian 5.3 (Ruang kerja), 8.4, 8.5, 9. Step 12 sudah selesai.
Tugas: membuat halaman ruang kerja dengan chat streaming, Stop, dan Coba lagi.
Yang harus dibuat/diubah:
- `/project/[id]`: header (logo, nama proyek yang dapat diganti, total token placeholder, tombol Ekspor nonaktif, tombol garis tiga), `StageIndicator` sembilan langkah, `ChatThread`, `MessageView` (pesan pengguna rata kanan dalam gelembung, pesan AI tanpa gelembung, markdown), prompt box menempel di dasar kolom chat, kolom tunggal maks 760px.
- `POST /api/projects/:id/chat` (SSE sesuai 9.4; body `{text?, attachmentIds?, modelId, context?, resume?}`; `resume: true` menjalankan pesan pengguna terakhir yang belum dijawab), `POST /api/projects/:id/runs/cancel`. Integrasi `@ai-sdk/react` bila cocok untuk transport streaming; pesan disimpan ke `messages` (`seq` berurutan, `interrupted` bila dihentikan).
- Tombol kirim berubah menjadi Stop saat run berjalan; "Coba lagi" pada kartu error dan jawaban terakhir; kartu error dengan kode dan pesan; auto-scroll dengan tombol "Ke bawah" bila pengguna menggulir ke atas; keterangan "Menulis...".
- Judul proyek otomatis (maks 6 kata) dari panggilan murah asinkron setelah pesan pertama; gagal: tetap 40 karakter pertama. Dari beranda, setelah `POST /api/projects`, halaman proyek memanggil chat dengan `resume`.
- Konteks sementara: kirim hanya pesan pengguna ke model dengan instruksi sistem sederhana (konteks dan peran lengkap di Step 14 dan 15).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum ada kartu tahap atau panel dokumen.
Selesai jika:
- Dari beranda, kirim prompt: pengguna pindah ke `/project/:id` dan jawaban mengalir; Stop menghentikan aliran dalam 1 detik dan pesan berlabel "Dihentikan".
- "Coba lagi" menjalankan ulang langkah yang gagal; koneksi klien putus membatalkan run server.
- Tes integrasi streaming dan pembatalan dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: ruang kerja dan chat streaming".
```

## Step 14 - Konteks, ringkasan, dan peran AI
Setiap panggilan AI memakai konteks yang tepat dan muat dalam anggaran token.

```
Konteks: baca docs/PRD.md FR-35, FR-36, FR-38, bagian 8 (`decisions`, `attachments.summary`, `ai_runs`), docs/PLAN.md Step S-14. Step 13 sudah selesai.
Tugas: membuat penyusun konteks dengan anggaran token, peringkas, kerangka peran AI, dan tampilan total token.
Yang harus dibuat/diubah:
- `src/server/ai/context.ts`: menyusun instruksi peran, keputusan terkunci (ringkas), dokumen induk relevan, 10 pesan terakhir, ringkasan percakapan lama; teks mentah lampiran hanya pada pesan asalnya dan tahap Analisis dan Fitur, selanjutnya diganti `attachments.summary` (dibuat sekali); anggaran input dari Pengaturan; bila melebihi, pesan tertua diringkas.
- `src/server/ai/roles/`: kerangka seragam untuk Router (klasifikasi `proceed`/`discuss`/`revise`, keluaran maks 100 token), Analis, Perencana Fitur, Arsitek, Desainer, Penulis PRD, Perencana, Debugger, Peninjau, Peringkas. Isi instruksi sistem tiap peran dibuat minimal namun benar; peran hanya menghasilkan teks atau JSON, tanpa alat.
- Estimasi token (gpt-tokenizer) dan total token proyek dari `ai_runs` ditampilkan di header proyek; perkiraan biaya hanya bila saklar aktif dan harga model ada.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum menjalankan tahap pipeline.
Selesai jika:
- Percakapan 200 pesan menghasilkan konteks tidak melebihi anggaran dan keputusan terkunci tetap utuh (tes unit).
- Router mengklasifikasi "oke lanjut" sebagai `proceed` dan "kenapa tidak pakai Prisma?" sebagai `discuss` (fixture gateway tiruan).
- Header menampilkan total token; biaya hanya tampil sesuai syarat.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: konteks, ringkasan, dan peran AI".
```

## Step 15 - Mesin tahap dan tahap Analisis
Mesin tahap proyek dan balasan analisis awal dari AI.

```
Konteks: baca docs/PRD.md FR-19, bagian Grup E (mesin tahap), 9.2 (aksi), docs/PLAN.md Step S-15, docs/DESIGN.md bagian 8.4 (StageIndicator). Step 14 sudah selesai.
Tugas: membuat state machine tahap, endpoint aksi, dan tahap Analisis.
Yang harus dibuat/diubah:
- State machine `analisis -> fitur -> stack -> verifikasi -> style -> prd -> plan -> design -> prompts`; perpindahan maju hanya lewat persetujuan eksplisit. `POST /api/projects/:id/actions` (union `action`; di step ini aktif: `proceed`); aksi yang tidak sesuai tahap dibalas 409 `CONFLICT`.
- Peran Analis: balasan teks biasa berisi pemahaman ide, perkiraan skala, celah, saran dan tips, ditutup ajakan membalas. Teks lampiran masuk sebagai `<lampiran nama="...">` dan diperlakukan sebagai data. Ide terlalu kosong: tepat satu pertanyaan penjelas.
- Balasan pengguna diproses Router: `proceed` atau `revise` memicu tahap Fitur (balasan jadi masukan; tahap Fitur dibuat di Step 16, di sini cukup memindahkan tahap dan menyimpan keputusan), `discuss` dijawab dan tetap di Analisis; Router gagal dianggap `discuss`. Tombol cadangan "Lanjut ke daftar fitur" di bawah jawaban terakhir memanggil aksi `proceed`.
- `StageIndicator` mengikuti `projects.stage`; klik langkah selesai menggulir ke kartunya (tanpa mengubah tahap).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Prompt pertama menghasilkan analisis teks tanpa kartu; balasan `discuss` tetap di Analisis; `proceed` dan `revise` memindahkan tahap.
- Aksi pada tahap yang salah dibalas 409; Router gagal tetap menyisakan tombol cadangan.
- Tes integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: mesin tahap dan tahap analisis".
```

## Step 16 - Daftar fitur dan kartu checklist
AI menghasilkan 20-150 fitur dan pengguna memilihnya lewat checklist.

```
Konteks: baca docs/PRD.md FR-20, FR-18 (keadaan kartu), FR-34, bagian 8 (`features`, `messages.state_json`), 9.3 (FeatureBatch), docs/PLAN.md Step S-16, docs/DESIGN.md bagian 8.5 (FeatureChecklistCard) dan 11.2. Step 15 sudah selesai.
Tugas: membuat pipeline daftar fitur dan kartu checklist interaktif.
Yang harus dibuat/diubah:
- Pipeline Perencana Fitur: pembuatan per kategori (maks 25 item per panggilan), penggabungan, deduplikasi (nama ternormalisasi), target jumlah sesuai skala (Kecil 20-40, Sedang 40-90, Besar 90-150), keseluruhan 20-150. Kode `F-001` dst. diberikan oleh kode (berurutan, stabil, tidak pernah dipakai ulang; kode terhapus dicatat di `decisions.deleted_feature_codes`). Fitur sumber `user` berasal dari deskripsi pengguna.
- `FeatureChecklistCard`: dikelompokkan per kategori, tiap baris satu checkbox, kode, nama, deskripsi, lencana MVP atau Lanjutan, usaha; pilih semua atau kosongkan per kategori; penghitung "N dipilih"; bagian "Fitur tambahan" (baris checkbox dan input maks 200 karakter, tombol "Tambah baris"); kolom "Catatan untuk AI"; tombol "Kirim" di pojok kanan bawah. Default: MVP dan fitur sumber `user` tercentang; Lanjutan tidak. Tanpa centang: Kirim nonaktif.
- `PATCH /api/projects/:id/cards/:messageId/state` dengan simpan otomatis (debounce 600 ms), indikator "Tersimpan", percobaan ulang 3 kali bila gagal. Aksi `submit_features` `{messageId, selections, extras, note}` menyimpan pilihan (pemrosesan catatan di Step 17).
- Teks yang dikirim saat kartu belum disubmit diperlakukan sebagai instruksi: kartu baru dibuat dan kartu lama ditandai "Digantikan" (hanya baca).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; ikuti DESIGN.md dan ARIA (fieldset dan legend per kategori).
Selesai jika:
- Kartu tampil dengan default yang benar; refresh mempertahankan centang, fitur tambahan, dan catatan; kode fitur tidak pernah dipakai ulang.
- Instruksi saat kartu belum disubmit menghasilkan kartu baru dan kartu lama "Digantikan".
- Tes unit pengalokasi kode dan deduplikasi lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: daftar fitur dan kartu checklist".
```

## Step 17 - Konfirmasi fitur final
Catatan pengguna diterapkan dan fitur dikunci sebelum perancangan stack.

```
Konteks: baca docs/PRD.md FR-21, bagian 8 (`features.locked`), docs/PLAN.md Step S-17, docs/DESIGN.md bagian 8.5. Step 16 sudah selesai.
Tugas: menerapkan catatan pengguna pada fitur dan menampilkan ringkasan final untuk dikonfirmasi.
Yang harus dibuat/diubah:
- Setelah `submit_features`, AI menerapkan catatan (mengubah nama atau deskripsi fitur yang disebut dengan kode, menambah fitur tambahan dengan kode baru berlanjut, menghormati pilihan centang). Catatan yang merujuk kode yang tidak ada (mis. `F-999`): AI menanyakan klarifikasi, bukan menebak.
- `FeatureFinalCard`: ringkasan fitur terpilih per kategori beserta daftar perubahan yang dilakukan, tombol "Konfirmasi fitur" dan "Ubah lagi" (memfokuskan prompt box).
- Aksi `confirm_features`: menandai fitur `locked`, menyimpan ringkasan ke `decisions`, memindahkan tahap ke `stack`. Ringkasan baru menggantikan yang lama bila pengguna mengubah lagi.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; wizard stack di Step 18.
Selesai jika:
- Konfirmasi mengunci fitur dan tahap berpindah ke `stack`; "Ubah lagi" menghasilkan ringkasan baru dan menggantikan yang lama.
- Catatan dengan kode tidak ada memicu pertanyaan klarifikasi.
- Tes integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: konfirmasi fitur final".
```

## Step 18 - Wizard pertanyaan stack
Pengguna memilih stack lewat wizard satu pertanyaan per layar.

```
Konteks: baca docs/PRD.md FR-22, bagian 9.3 (StackQuestions), 10.6, docs/PLAN.md Step S-18, docs/DESIGN.md bagian 8.5 (StackWizardCard) dan 11.2. Step 17 sudah selesai.
Tugas: membuat pembuatan pertanyaan stack oleh AI dan wizard interaktifnya.
Yang harus dibuat/diubah:
- Pipeline Arsitek: 4-8 pertanyaan relevan dengan fitur final (contoh: stack utama, frontend, database, autentikasi, hosting dan anggaran, bahasa, agent coding), melewati hal yang sudah diputuskan pengguna; tiap pertanyaan 2-5 opsi (nilai, label, deskripsi, penanda rekomendasi) plus "Lainnya" dengan input teks.
- `StackWizardCard`: satu pertanyaan sekali waktu, radio, penghitung "2 dari 6", tombol Kembali, Berikutnya (nonaktif sampai ada jawaban; "Lainnya" kosong tidak dihitung), Kirim jawaban di pertanyaan terakhir; `aria-live` untuk perubahan pertanyaan; keadaan disimpan otomatis (FR-18).
- Aksi `submit_stack_answers` `{messageId, answers}` menyimpan ke `decisions.stack_answers`, kartu menjadi hanya baca, tahap berpindah ke `verifikasi`.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; verifikasi paket di Step 19.
Selesai jika:
- "Berikutnya" nonaktif sampai pertanyaan dijawab; semua jawaban tersimpan dan tahap berpindah ke `verifikasi`.
- Wizard dapat dioperasikan hanya dengan keyboard; refresh mempertahankan jawaban sebelum dikirim.
- Tes integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: wizard pertanyaan stack".
```

## Step 19 - Verifikasi stack dan versi
Stack diverifikasi ke registry dan bebas konflik sebelum dikonfirmasi.

```
Konteks: baca docs/PRD.md FR-23, bagian 6.2, 8 (`stack_items`), 9.3 (StackCandidates, StackPlan), docs/PLAN.md Step S-19, docs/DESIGN.md bagian 8.5 (StackConfirmCard). Step 18 sudah selesai.
Tugas: memverifikasi paket kandidat ke registry, menyelesaikan konflik versi, dan menampilkan kartu konfirmasi.
Yang harus dibuat/diubah:
- `src/server/registry/`: `npm.ts` (metadata registry npm: versi terbaru, deprecated, rilis terakhir, `engines`, `peerDependencies`), `pypi.ts` (PyPI JSON), `node-lts.ts` (daftar rilis dari nodejs.org/dist/index.json), `compat.ts` (semver: peer dependency harus dipenuhi versi paket lain dalam kandidat; `engines.node` semua paket harus dipenuhi runtime LTS terpilih). Hanya nama paket dan versi yang dikirim ke registry.
- Pipeline Arsitek: kandidat paket (`StackCandidates`) dari jawaban wizard; resolver konflik (coba versi sebelumnya paket terkait, maks 3 iterasi dan 50 kombinasi; bila gagal kembalikan ke AI untuk pengganti). Paket deprecated ditolak; tanpa rilis lebih dari 12 bulan diberi peringatan; nama tidak ada di registry ditolak dan dikembalikan ke AI. Teknologi di luar npm dan PyPI ditandai "tidak terverifikasi" (pencarian web menyusul di Step 20).
- `StackConfirmCard`: tabel Lapisan, Pilihan, Versi (Mono), Alasan; runtime; package manager; rute halaman; perintah `npm install -E`; catatan kompatibilitas; tombol "Setuju dan lanjut". Perubahan lewat prompt box hanya memverifikasi ulang paket yang berubah. Registry tidak terjangkau: opsi Coba lagi atau lanjut dengan penanda "tidak terverifikasi".
- Aksi `approve_stack` menyimpan `stack_items` (dengan `verified` dan `verified_at`) dan memindahkan tahap ke `style`.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini. Tes memakai fixture registry, bukan jaringan sungguhan.
Selesai jika:
- Kandidat dengan peer `react ^19` dan React 18 terdeteksi sebagai konflik dan solusi ditawarkan sebelum kartu konfirmasi.
- Persetujuan memindahkan tahap ke `style`; paket tidak ada ditolak dan dikembalikan ke AI.
- Tes unit penyelesai kompatibilitas dengan fixture lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: verifikasi stack dan versi".
```

## Step 20 - Pencarian web referensi
Tahap tertentu dapat memakai hasil pencarian web bila diaktifkan.

```
Konteks: baca docs/PRD.md FR-07, FR-37, NFR-03, docs/PLAN.md Step S-20. Step 19 sudah selesai.
Tugas: menambah penyedia pencarian Tavily opsional dan menyisipkan hasilnya ke konteks tahap tertentu.
Yang harus dibuat/diubah:
- `src/server/registry/search.ts`: antarmuka `SearchProvider` dan implementasi Tavily lewat `fetch` (tanpa paket tambahan); key terenkripsi seperti API key gateway.
- Bagian "Pencarian web" di Pengaturan (saklar, key, tombol "Tes pencarian", pemberitahuan bahwa kueri dikirim ke Tavily) dan `POST /api/settings/test-search`.
- Pembuat 1-3 kueri singkat (panggilan murah) dan blok `<referensi>` (maks 5 hasil per kueri: judul, URL, cuplikan) untuk tahap Analisis, Style, dan Verifikasi (teknologi non-registry). Daftar "Referensi" di akhir jawaban Analisis; URL di jawaban AI yang tidak ada di hasil pencarian dibuang oleh kode sebelum disimpan.
- Kegagalan pencarian tidak menggagalkan tahap (dilewati, dicatat di log run). Lampiran tidak pernah dikirim ke Tavily.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini. Tes memakai server tiruan Tavily.
Selesai jika:
- Saklar mati atau key kosong: tahap berjalan tanpa pencarian dan tanpa error.
- Saklar aktif: jawaban Analisis memuat Referensi hanya dengan URL yang ada di hasil; kegagalan pencarian dilewati.
- Tes unit penyaring URL dan tes integrasi lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pencarian web referensi".
```

## Step 21 - Pilihan style dan spesifikasi
Pengguna memilih style dan menyetujui spesifikasi yang lolos kontras.

```
Konteks: baca docs/PRD.md FR-24, FR-25 (kartu ajakan), bagian 9.3 (StyleOptions), docs/PLAN.md Step S-21, docs/DESIGN.md bagian 2.4 (rumus dan syarat kontras) dan 8.5 (StyleOptionsCard, CtaCard). Step 20 sudah selesai.
Tugas: membuat pilihan style, validasi kontras, spesifikasi lengkap, dan kartu ajakan PRD.
Yang harus dibuat/diubah:
- Pipeline Desainer: 3-4 opsi (nama, suasana, palet terang dan gelap dengan hex 6 digit, pasangan font, layout) plus opsi "Deskripsikan sendiri" (textarea; kosong tidak dapat dikirim). `StyleOptionsCard`.
- Validator kontras WCAG (rasio >= 4,5:1 untuk teks, >= 3:1 untuk tepi komponen); pasangan gagal dikembalikan ke AI untuk diperbaiki (maks 2 kali). Font di luar Google Fonts diterima hanya bila ada tumpukan font cadangan generik.
- Setelah dipilih, AI menghasilkan spesifikasi lengkap (token warna terang dan gelap, skala tipografi, radius, jarak, bayangan, gerak, daftar halaman dan layout per halaman, komponen utama, state) dengan tombol "Setuju dan lanjut".
- Aksi `select_style` dan `approve_style` (menyimpan `decisions.style_choice` dan `style_spec`, memindahkan tahap ke `prd`), lalu `CtaCard` "Siap membuat PRD" (tombol "Buat PRD" belum aktif sampai Step 24; prompt box tetap dapat dipakai dan isinya disimpan sebagai `projects.prd_extra_instructions`).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Semua pasangan teks dan latar pada spesifikasi lolos 4,5:1 (tes unit penghitung kontras).
- Persetujuan menyimpan `style_spec` dan menampilkan kartu ajakan PRD.
- Tes integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pilihan style dan spesifikasi".
```

## Step 22 - Panel dokumen dan penampil markdown
Panel kanan menampilkan dokumen dengan toolbar dan penampil markdown yang aman.

```
Konteks: baca docs/PRD.md FR-16 (panel), FR-26 (penampil dan toolbar), bagian 9.2 (endpoint dokumen), 10.2, 10.5, bagian 8 (`documents`), docs/PLAN.md Step S-22, docs/DESIGN.md bagian 5.1, 8.4 (Tab), 8.6 (Toolbar dokumen, MarkdownView), 10. Step 21 sudah selesai.
Tugas: membuat panel dokumen dengan tab, toolbar, pembatas geser, dan penampil markdown.
Yang harus dibuat/diubah:
- `DocPanel`: tab PRD, PLAN, DESIGN, PROMPTS (terkunci dengan ikon gembok dan tooltip syarat sampai dokumen sebelumnya disetujui), toolbar (chip status Draf, Disetujui, Perlu diperbarui; Unduh `.md`; Salin; Setujui), pembatas geser (min chat 360px dan panel 420px, lebar di localStorage), chat bergeser ke kiri saat panel muncul; di bawah 1024px panel menjadi lapisan layar penuh dengan tombol "Dokumen" dan "Kembali ke chat".
- `MarkdownView` (react-markdown dan remark-gfm): tabel GFM, blok kode dengan tombol salin, jangkar heading, daftar isi lipat bila lebih dari 5 heading, tanpa HTML mentah dan tanpa `rehype-raw`.
- `GET /api/projects/:id/documents/:type`, `.../download` (berkas markdown), aksi `approve_document` (Draf menjadi Disetujui, mengisi `approved_at`).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; pembuatan dokumen di Step 23 dan seterusnya (uji dengan dokumen fixture).
Selesai jika:
- Chat bergeser ke kiri saat panel muncul dan pembatas dapat digeser; di 390px panel menjadi lapisan layar penuh.
- HTML mentah dalam markdown tidak dirender; unduhan menghasilkan berkas `.md` identik dengan isi dokumen.
- Tab terkunci tidak dapat dibuka dan memiliki `aria-disabled`.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: panel dokumen dan penampil markdown".
```

## Step 23 - Generator dokumen dan pemeriksa kelengkapan
Mesin pembuat dokumen per bagian yang tidak pernah menyimpan hasil terpotong atau kosong.

```
Konteks: baca docs/PRD.md FR-33, FR-35 (Peninjau), bagian 10.4, bagian 8 (`documents.review_flags_json`), docs/PLAN.md Step S-23. Step 22 sudah selesai.
Tugas: membuat generator dokumen per bagian, pemeriksa kelengkapan berbasis kode, dan peran Peninjau.
Yang harus dibuat/diubah:
- Generator per bagian atau blok dengan event SSE `doc` dan `progress`; bila `finish_reason` = `length`, lanjutkan ("lanjutkan tepat dari kalimat terakhir") maksimal 3 kali; dapat dilanjutkan dari bagian yang belum selesai tanpa mengulang yang sudah selesai; tampilan daftar bagian dengan status menunggu, menulis, memeriksa, selesai di panel.
- `src/server/ai/completeness.ts`: aturan FR-33 butir 1-4 (heading wajib berurutan, panjang minimum bagian, tidak ada penanda placeholder seperti `TBD`, `TODO`, `[isi`, `lorem`, `<placeholder>`, "nanti diputuskan", baris berakhir `...`, pagar kode seimbang, tabel berkolom konsisten) dengan kerangka agar aturan khusus dokumen ditambah di step berikutnya.
- Bagian gagal dibuat ulang hanya untuk bagian itu dengan daftar masalah sebagai umpan balik, maks 2 kali, lalu ditandai "Perlu ditinjau" (`review_flags_json`) dengan banner di dokumen. Peran Peninjau: satu putaran setelah pemeriksa kode lolos (mengikuti saklar Pengaturan); masalah yang ditemukan memicu satu kali pembuatan ulang bagian terkait.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; belum membuat dokumen PRD sungguhan.
Selesai jika:
- Fixture bagian terpotong dilanjutkan otomatis sampai kalimat selesai; bagian dengan `TBD`, pagar kode tidak seimbang, atau tabel berkolom tidak konsisten ditolak pemeriksa.
- Kegagalan di tengah dapat dilanjutkan tanpa mengulang bagian yang sudah selesai.
- Tes unit untuk setiap aturan pemeriksa, cakupan modul minimal 90%.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: generator dokumen dan pemeriksa kelengkapan".
```

## Step 24 - Pembuatan PRD
PRD 15 bagian dihasilkan dari keputusan terkunci dan lolos pemeriksa.

```
Konteks: baca docs/PRD.md FR-25, FR-33 butir 5, bagian 8 (`documents`, `stack_items`), docs/PLAN.md Step S-24, docs/DESIGN.md bagian 8.5 (CtaCard) dan 8.6. Step 23 sudah selesai.
Tugas: mengaktifkan tombol "Buat PRD" yang menghasilkan PRD 15 bagian sesuai template dan memeriksanya.
Yang harus dibuat/diubah:
- Pipeline Penulis PRD per bagian (15 bagian persis: Ringkasan; Pengguna dan Kasus Penggunaan; Ruang Lingkup; Persyaratan Fungsional; Alur Pengguna; Arsitektur dan Stack; Struktur Proyek dan Konvensi; Model Data; API dan Antarmuka; Desain UI/UX; Persyaratan Non-Fungsional; Pengujian; Deploy dan Operasional; Risiko, Asumsi, Pertanyaan Terbuka; Definisi Selesai). Hanya dari keputusan yang disetujui (fitur final, `decisions`, `stack_items`, `style_spec`, `prd_extra_instructions`); hal yang belum diputuskan menjadi asumsi tertulis. ID persyaratan memakai kode fitur `F-xxx` apa adanya, ditambah `NFR-xx` dan `DM-xx`.
- Aksi `generate_document` untuk `prd`: membuka panel, chat bergeser ke kiri, tab PRD menampilkan daftar bagian dengan status; teks muncul per bagian selesai. Status akhir "Draf siap ditinjau".
- Aturan pemeriksa khusus PRD: setiap fitur Must terpilih punya bagian persyaratan dengan minimal satu kriteria Given/When/Then; versi paket di bagian Arsitektur sama persis dengan `stack_items`; nilai hex di bagian UI sama dengan token style; semua kode fitur terpilih muncul.
- Tombol "Setujui PRD" di toolbar (aksi `approve_document`) setelah semua bagian lolos atau ditandai "Perlu ditinjau"; persetujuan menampilkan kartu "Buat PLAN" (aktif di Step 27).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Proyek uji dengan gateway tiruan menghasilkan 15 bagian yang lolos pemeriksa; persetujuan mengubah status menjadi Disetujui.
- Fitur Must tanpa kriteria penerimaan atau versi berbeda dari `stack_items` membuat bagian terkait dibuat ulang (tes unit).
- Pembuatan yang gagal di tengah dapat dilanjutkan dari bagian yang belum selesai.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pembuatan PRD".
```

## Step 25 - Revisi dokumen
Dokumen direvisi lewat instruksi atau per bagian tanpa merusak bagian lain.

```
Konteks: baca docs/PRD.md FR-26 (revisi), bagian 9.2 dan 9.3 (DocEdits), docs/PLAN.md Step S-25, docs/DESIGN.md bagian 8.3 (ContextChip) dan 8.6. Step 24 sudah selesai.
Tugas: membuat revisi dokumen lewat instruksi di prompt box dan revisi per bagian.
Yang harus dibuat/diubah:
- `POST /api/projects/:id/documents/:type/revise` (SSE; body `{instruction, selection?:{section, text}}`). AI mengembalikan `DocEdits` (daftar `{old, new}`); penerap edit memvalidasi setiap `old` muncul tepat satu kali; bila validasi gagal, bagian terkait dibuat ulang; gagal dua kali: error dan dokumen tidak berubah.
- Revisi per bagian: seleksi teks di `MarkdownView` memunculkan tombol "Revisi bagian ini", dan tiap heading H2 punya ikon "Revisi"; `ContextChip` "Bagian terpilih: ..." menempel di atas prompt box; instruksi hanya mengubah bagian itu.
- Revisi dokumen yang sudah disetujui mengembalikan status ke Draf. Tidak ada riwayat versi dan tidak ada editor manual (di luar lingkup).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; penanda dokumen turunan di Step 26.
Selesai jika:
- Instruksi "tambahkan bagian X di bagian 7" hanya mengubah bagian 7 (perbandingan teks bagian lain identik).
- `old` yang tidak unik ditolak dan dokumen tidak berubah; revisi PRD yang disetujui mengembalikan status ke Draf.
- Tes unit penerap edit lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: revisi dokumen".
```

## Step 26 - Penanda perlu diperbarui
Perubahan dokumen induk menandai dokumen turunan yang usang.

```
Konteks: baca docs/PRD.md FR-32, FR-26, bagian 8 (`documents.stale`, `stale_reason`), docs/PLAN.md Step S-26, docs/DESIGN.md bagian 8.4 (Banner) dan 8.4 (Tab, titik status). Step 25 sudah selesai.
Tugas: membuat propagasi penanda usang dan UI pembaruannya.
Yang harus dibuat/diubah:
- `src/server/docs/stale.ts`: aturan keputusan stack atau style menandai PRD; PRD menandai PLAN, DESIGN, PROMPTS, AGENTS; PLAN dan DESIGN menandai PROMPTS. Dokumen yang belum pernah dibuat tidak ditandai. Panggil di setiap titik perubahan dokumen (revisi, persetujuan ulang, perubahan keputusan) dan sediakan fungsi yang akan dipanggil Step 27, 30, dan 32.
- `StaleBanner` (alasan "PRD diubah pada <waktu>", tombol "Perbarui otomatis" dengan dialog konfirmasi dan tombol "Abaikan"), lencana kuning "Perlu diperbarui" pada tab, aksi `refresh_document` (membuat ulang seluruh dokumen dari induk terbaru; implementasi per dokumen menyusul di step masing-masing), `POST /api/projects/:id/documents/:type/ignore-stale`.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Dengan PLAN ada (fixture), merevisi PRD menampilkan lencana "Perlu diperbarui" di tab PLAN, DESIGN, dan PROMPTS dengan alasan; dokumen yang belum dibuat tidak ditandai.
- "Abaikan" menghapus penanda; "Perbarui otomatis" memanggil pembuatan ulang dengan dialog konfirmasi.
- Tes unit propagasi stale untuk semua pasangan induk dan turunan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: penanda dokumen perlu diperbarui".
```

## Step 27 - Pembuatan PLAN dan mode Markdown
PLAN terstruktur dihasilkan, divalidasi, dan ditampilkan sebagai markdown deterministik.

```
Konteks: baca docs/PRD.md FR-27 (pembuatan dan Markdown), FR-33 butir 6, bagian 8 (`plan_steps`, `plan_step_features`), 9.3 (PlanOutput), docs/PLAN.md Step S-27, docs/DESIGN.md bagian 8.4 (segmented control) dan 8.6. Step 26 sudah selesai.
Tugas: membuat pembuatan PLAN oleh AI, validasi kode, penyimpanan terstruktur, dan tampilan Markdown deterministik.
Yang harus dibuat/diubah:
- Pipeline Perencana (`PlanOutput`: langkah `S-01`... dengan fase, judul, tujuan, deliverable, dependensi, referensi PRD, kriteria selesai, estimasi R/S/T). Urutan: fondasi, data, irisan fitur vertikal terkecil yang berjalan, fitur berikutnya menurut prioritas, polesan, pengujian, operasional; aplikasi tetap berjalan di akhir tiap langkah.
- Validator kode: semua fitur Must tercakup di minimal satu langkah; dependensi tanpa siklus (urutan topologis); setiap langkah punya minimal satu kriteria selesai; 8-60 langkah. Gagal: dibuat ulang dengan daftar masalah, maks 2 kali, lalu "Perlu ditinjau". Simpan ke `plan_steps` dan `plan_step_features`.
- `src/server/docs/render-plan.ts`: PLAN.md dirender dari data terstruktur (bukan tulisan bebas AI) dengan kotak centang status; `GET /api/projects/:id/plan`; toggle segmen "Markdown | Graph | Task" (Graph dan Task menyusul, tampilkan nonaktif sementara).
- Aktifkan kartu "Buat PLAN" (aksi `generate_document` untuk `plan`) dan tombol Setujui; persetujuan menampilkan kartu "Buat DESIGN.md" (aktif di Step 30). Perubahan PLAN memanggil propagasi stale (Step 26).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Plan dengan siklus dependensi atau fitur Must tidak tercakup ditolak dan dibuat ulang; unduhan `PLAN.md` identik dengan tampilan Markdown.
- Persetujuan membuka kartu "Buat DESIGN.md"; perubahan PLAN menandai dokumen turunan stale.
- Tes unit validator plan dan render markdown lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pembuatan PLAN dan mode markdown".
```

## Step 28 - Mode Task dan status langkah
Tabel Task dengan status yang tersinkron ke semua mode.

```
Konteks: baca docs/PRD.md FR-27 (mode Task), FR-28, docs/PLAN.md Step S-28, docs/DESIGN.md bagian 8.6 (Tabel Task) dan 2.3 (status). Step 27 sudah selesai.
Tugas: membuat mode Task dengan status langkah yang dapat diubah.
Yang harus dibuat/diubah:
- `PlanTaskTable`: kolom ID (Mono), judul, dependensi, estimasi, referensi PRD, status (dropdown chip: menunggu, proses, selesai); filter status; bilah progres "N dari M selesai"; dapat digulir ke samping di kontainer pada layar sempit.
- `PATCH /api/projects/:id/plan-steps/:code` `{status}`; mengubah langkah yang dependensinya belum selesai diizinkan dengan toast peringatan; kembali ke `menunggu` diizinkan; status tersinkron ke mode Markdown (kotak centang).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; ikuti DESIGN.md.
Selesai jika:
- Mengubah status di Task langsung terlihat di mode Markdown; peringatan dependensi muncul sesuai aturan.
- Tabel dapat dioperasikan dengan keyboard dan tampil benar di 390px.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: mode task dan status langkah".
```

## Step 29 - Mode Graph (mind map)
Visual mind map empat level dari data plan.

```
Konteks: baca docs/PRD.md FR-27 (mode Graph), bagian 10.4, 10.6, NFR-01, docs/PLAN.md Step S-29, docs/DESIGN.md bagian 8.6 (Node Graph) dan 11.2. Step 28 sudah selesai.
Tugas: membuat tampilan Graph dari data plan dengan @xyflow/react dan @dagrejs/dagre.
Yang harus dibuat/diubah:
- `PlanGraphView`: empat level kiri ke kanan: node utama (nama aplikasi), task (langkah plan), fitur yang dikerjakan di task itu, deskripsi fitur; tata letak otomatis (dagre); pan dan zoom; tombol Fit; lipat dan buka per node (default sampai level fitur, deskripsi terlipat); warna node task sesuai status; kanvas polos tanpa grid.
- Laci rincian (lebar 360 dari kanan) saat node diklik: tujuan, deliverable, kriteria, tautan ke bagian PRD. Saklar "Tampilkan dependensi" (garis putus-putus antar task).
- Aksesibilitas: node `tabindex="0"` dengan `aria-label` (jenis, judul, status); Enter melipat atau membuka; Esc menutup laci. Plan lebih dari 300 node: level deskripsi otomatis terlipat.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini. Periksa dokumentasi @xyflow/react 13.1.0 untuk API terbaru.
Selesai jika:
- Graph menampilkan data yang sama dengan Task dan Markdown; perubahan status memperbarui warna node.
- Plan 300 node tetap lancar (minimal 50 fps saat pan dan zoom) dan seluruh node dapat difokus dengan keyboard.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: mode graph mind map".
```

## Step 30 - Pembuatan DESIGN.md dan mode Markdown
DESIGN.md terstruktur dihasilkan dari token yang konsisten dengan style terpilih.

```
Konteks: baca docs/PRD.md FR-29 (pembuatan dan Markdown), FR-33 butir 7, bagian 9.3 (DesignTokens), bagian 8 (`documents.tokens_json`), docs/PLAN.md Step S-30. Gunakan docs/DESIGN.md sebagai contoh struktur dan kualitas hasil. Step 29 sudah selesai.
Tugas: membuat pipeline DESIGN.md dari token terstruktur, dengan tabel token dirender oleh kode.
Yang harus dibuat/diubah:
- Pipeline Desainer menghasilkan `DesignTokens` (zod) dari `decisions.style_spec`; validasi kontras dan perbaikan otomatis maks 2 kali; simpan di `documents.tokens_json`.
- `src/server/docs/render-design.ts`: tabel token (warna terang dan gelap, tipografi, radius, jarak, bayangan, gerak, breakpoint) dirender dari JSON yang sama agar konsisten; bagian naratif ditulis AI per bagian. Struktur 12 bagian: prinsip desain; warna dan aturan pewarnaan objek; tipografi; jarak dan grid; layout dan proporsi per halaman; radius, border, bayangan; ikon dan ilustrasi; komponen (varian dan state); animasi; responsif; aksesibilitas; aturan wajib dan larangan untuk agent.
- Aksi `generate_document` untuk `design`, toggle "Markdown | Visual" (Visual menyusul, nonaktif sementara), tombol Setujui; persetujuan menampilkan kartu "Buat prompt" (aktif di Step 32). Perubahan DESIGN memanggil propagasi stale.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Semua token pada JSON muncul di tabel markdown dengan nilai hex identik dan lolos kontras; 12 bagian lolos pemeriksa kelengkapan.
- Persetujuan membuka kartu "Buat prompt"; perubahan DESIGN menandai PROMPTS stale.
- Tes unit render dan konsistensi token lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: pembuatan DESIGN.md dan mode markdown".
```

## Step 31 - Style guide visual dan UI kit
Satu halaman visual untuk meninjau design system yang dihasilkan.

```
Konteks: baca docs/PRD.md FR-29 (mode Visual), bagian 10.4, NFR-02 (CSP), docs/PLAN.md Step S-31, docs/DESIGN.md bagian 8.6 (DesignVisualGuide) dan 8. Step 30 sudah selesai.
Tugas: membuat mode Visual berisi Style Guide dan UI Kit dari token DESIGN proyek.
Yang harus dibuat/diubah:
- `DesignVisualGuide` (satu kolom maks 960px): Palet (swatch terang dan gelap dengan nama, hex Mono, lencana kontras), Tipografi (contoh tiap skala), Jarak (batang sesuai nilai), Radius, Bayangan, Gerak (daftar durasi), kerangka proporsi layout per halaman, dan UI kit (tombol semua varian dan state, input, checkbox, radio, dropdown, kartu, lencana, tabel, tab, dialog, toast).
- Dirender dalam wadah terisolasi dengan variabel CSS dari token proyek target (tidak memengaruhi tema aplikasi), dengan saklar terang/gelap khusus pratinjau.
- Font pratinjau dimuat dari Google Fonts bila online (CSP hanya diizinkan untuk wadah pratinjau sesuai NFR-02), bila offline memakai font cadangan dengan catatan "Font tidak termuat, memakai font cadangan".
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Merevisi token mengubah mode Markdown dan Visual dengan nilai hex identik; wadah pratinjau tidak mengubah tema aplikasi.
- Offline: font cadangan dipakai dengan catatan tampil; tidak ada pelanggaran CSP di konsol.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: style guide visual dan UI kit".
```

## Step 32 - Prompt per step dan AGENTS.md
Prompt siap-salin dihasilkan untuk Step 0 dan setiap langkah plan.

```
Konteks: baca docs/PRD.md FR-30, FR-28 (otomatis), FR-33 butir 8, bagian 8 (`prompt_blocks`), 9.2 (endpoint prompts), docs/PLAN.md Step S-32, docs/DESIGN.md bagian 8.6 (PromptBlock). Gunakan docs/PROMPTS.md dan AGENTS.md sebagai contoh format. Step 31 sudah selesai.
Tugas: membuat pipeline prompt per step, dokumen AGENTS.md, dan antarmuka blok prompt.
Yang harus dibuat/diubah:
- Pipeline Perencana untuk `PromptBlockOut`: Step 0 (menyiapkan repo, menaruh PRD.md, PLAN.md, DESIGN.md, AGENTS.md, inisialisasi git) dan satu prompt per langkah plan. Format blok: `Konteks`, `Tugas`, `Yang harus dibuat/diubah`, `Aturan`, `Selesai jika`, `Setelah selesai`; prompt merujuk dokumen dan bagian relevan tanpa menyalin isinya; langkah UI merujuk bagian DESIGN.md. Hanya bagian PRD yang dirujuk langkah itu ditambah PLAN dan ringkasan DESIGN yang masuk konteks.
- Dokumen `agents` (`AGENTS.md`: proyek, dokumen acuan, stack berversi, perintah, struktur, konvensi, aturan UI, keamanan, aturan kerja agent) dari keputusan proyek.
- Aksi `generate_prompts`; `PromptBlock`: judul, penjelasan, blok kode dengan tombol Salin ("Tersalin" 2 detik), "Tandai selesai", lencana Belum, Berjalan, Selesai, Bermasalah; `GET /api/projects/:id/prompts`, `PATCH .../prompts/:blockId`, `POST .../prompts/:blockId/copied` (status langkah `menunggu` menjadi `proses`); `render-prompts.ts` untuk unduhan `PROMPTS.md`; bagian "File konteks agent" menampilkan AGENTS.md dengan tombol salin.
- Aturan pemeriksa (FR-33 butir 8): jumlah blok sama dengan langkah plan ditambah Step 0, semua label wajib ada, panjang maks 6000 karakter (lebih: dibuat ulang dengan instruksi meringkas), perintah verifikasi harus ada di `package.json` rancangan. Perubahan PLAN atau DESIGN menandai PROMPTS stale.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Plan 20 langkah (fixture) menghasilkan 21 blok berurutan dengan semua label wajib dan panjang maks 6000 karakter.
- Menyalin prompt Step 3 mengubah status S-03 menjadi `proses`; "Tandai selesai" mengubahnya menjadi `selesai`.
- Unduhan `PROMPTS.md` identik dengan data blok; tes unit pemeriksa lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: prompt per step dan AGENTS.md".
```

## Step 33 - Prompt perbaikan bercabang
Laporan error menghasilkan prompt perbaikan yang menyabang di bawah blok yang dilaporkan.

```
Konteks: baca docs/PRD.md FR-31, FR-11 (lampiran), bagian 8 (`prompt_blocks.parent_id`, `messages.context_prompt_id`), 9.3 (FixResult), docs/PLAN.md Step S-33, docs/DESIGN.md bagian 8.3 (ContextChip) dan 8.6 (FixBranch). Step 32 sudah selesai.
Tugas: membuat alur pelaporan masalah dan prompt perbaikan bercabang.
Yang harus dibuat/diubah:
- Tombol "Ada masalah?" per blok yang menempelkan `ContextChip` "Terkait: Step N - Judul" di atas prompt box (dapat ditutup dengan x); kirim dinonaktifkan tanpa teks dan tanpa lampiran. Lampiran gambar mengikuti kemampuan model.
- Peran Debugger menerima prompt asli, rujukan PRD yang relevan, rantai perbaikan sebelumnya beserta laporannya, dan laporan baru; mengembalikan `FixResult` (penjelasan singkat penyebab dan satu prompt perbaikan berfokus pada perubahan minimal dengan perintah verifikasi). Bila laporan menunjuk masalah di PLAN atau PRD, AI menyarankan merevisi dokumen terkait.
- Simpan sebagai blok `fix` dengan `parent_id` blok yang dilaporkan (rantai Step 3 -> Perbaikan 1 -> Perbaikan 2); `messages.context_prompt_id` mencatat konteks. `FixBranch`: menjorok 24px dengan garis siku, chip "Perbaikan N" dan ikon `GitBranch`, ringkasan laporan yang dapat dilipat. "Tandai selesai" pada step melipat cabang. Blok perbaikan tidak mengubah status langkah.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- Dua laporan berturut-turut pada Step 3 membentuk rantai Step 3 -> Perbaikan 1 -> Perbaikan 2, masing-masing cabang di bawah sebelumnya.
- Menutup chip mengembalikan prompt box normal; kirim tanpa teks dan lampiran dinonaktifkan.
- Tes integrasi dengan gateway tiruan lulus.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: prompt perbaikan bercabang".
```

## Step 34 - Ekspor ZIP dan cadangan
Paket dokumen dan seluruh data dapat diekspor dan dipulihkan dengan aman.

```
Konteks: baca docs/PRD.md FR-39, FR-40, bagian 9.2 (export, backup, restore), docs/PLAN.md Step S-34, docs/DESIGN.md bagian 8.4 (Dialog) dan 5.3 (Pengaturan). Step 33 sudah selesai.
Tugas: membuat ekspor ZIP proyek serta cadangan dan pemulihan seluruh data.
Yang harus dibuat/diubah:
- `GET /api/projects/:id/export`: ZIP (fflate) `<slug>-rencanaku-YYYYMMDD.zip` berisi `PRD.md`, `PLAN.md`, `DESIGN.md`, `PROMPTS.md`, `AGENTS.md` yang ada; dialog peringatan bila ada dokumen stale ("Perbarui dulu" atau "Ekspor tetap"); tombol Ekspor di header nonaktif bila proyek belum punya dokumen.
- `GET /api/backup`: ZIP berisi snapshot database konsisten (backup API better-sqlite3), seluruh `data/uploads/`, dan `manifest.json` (versi aplikasi, versi skema, waktu, `secretsIncluded: false`); rahasia tidak masuk cadangan.
- `POST /api/restore` (multipart `file`, `confirm=true`): validasi manifest dan versi skema (tidak boleh lebih baru dari aplikasi), dialog konfirmasi "menimpa semua data", cadangan otomatis ke `data/backups/pre-restore-<waktu>.zip`, penggantian atomik (tutup koneksi, ganti, buka lagi), rollback dari cadangan otomatis bila gagal. Setelah pulih: login ulang (password dari cadangan), API key kosong, banner "Masukkan ulang API key".
- Bagian "Cadangan" di Pengaturan (Unduh cadangan, Pulihkan).
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini.
Selesai jika:
- ZIP ekspor berisi berkas identik dengan unduhan per tab.
- Cadangan dari satu instalasi dipulihkan di instalasi lain: proyek dan lampiran muncul, login ulang diminta, API key kosong.
- ZIP rusak ditolak tanpa perubahan data; kegagalan di tengah pemulihan mengembalikan data semula (tes integrasi).
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "feat: ekspor ZIP dan cadangan".
```

## Step 35 - Polesan, aksesibilitas, dan dokumentasi
Seluruh alur memenuhi aksesibilitas dan responsif, dengan dokumentasi lengkap.

```
Konteks: baca docs/PRD.md NFR-04, NFR-05, bagian 10.4 sampai 10.6, bagian 13, docs/PLAN.md Step S-35, dan docs/DESIGN.md bagian 10, 11, 12.4. Step 34 sudah selesai.
Tugas: audit dan perbaikan aksesibilitas, responsif, keadaan UI, serta menulis dokumentasi.
Yang harus dibuat/diubah:
- Audit keyboard dan fokus untuk dropdown model, sidebar, checklist, wizard, panel dokumen, blok prompt, dan Graph; pastikan ARIA dan `aria-live` sesuai DESIGN.md 11.2 dan peta keyboard 11.3.
- Pastikan setiap komponen memiliki keadaan memuat, kosong, dan error (PRD 10.4); tidak ada gulir samping dari 360px sampai 1920px; reduced motion mematikan semua animasi berulang; kontras pasangan warna sesuai DESIGN.md 2.4.
- `README.md` lengkap: prasyarat (Node 22/24, npm), instalasi (`npm ci`), menjalankan (`npm run app`), Tailscale Serve (`tailscale serve --bg 3000`, periksa `tailscale serve --help`) dan larangan Funnel, reset password, cadangan, mulai otomatis (systemd, Task Scheduler, launchd: dijelaskan saja), pemecahan masalah (port terpakai, versi Node, kegagalan build paket native, `npm approve-scripts` pada npm 12).
- Perbarui `AGENTS.md` repo bila ada perintah atau struktur yang berubah selama pembangunan.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; tidak ada fitur baru.
Selesai jika:
- Seluruh alur utama dapat diselesaikan hanya dengan keyboard; kontras memenuhi WCAG 2.2 AA.
- Tidak ada gulir samping di 360px; animasi mati bila reduced motion aktif.
- Semua perintah di README dan AGENTS.md dapat dijalankan dan akurat.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "chore: polesan aksesibilitas dan dokumentasi".
```

## Step 36 - Pengujian menyeluruh dan pengerasan
Seluruh skenario kritis teruji dan Definisi Selesai terpenuhi.

```
Konteks: baca docs/PRD.md bagian 12, bagian 15, NFR-01, NFR-02, docs/PLAN.md Step S-36. Step 35 sudah selesai.
Tugas: melengkapi pengujian end-to-end, ambang cakupan, tes keamanan, dan pemeriksaan performa.
Yang harus dibuat/diubah:
- Skenario Playwright dengan gateway tiruan: E2E-01 setup password, login, logout, kunci setelah 5 kegagalan; E2E-02 pengaturan gateway, daftar model, ubah kemampuan gambar; E2E-03 alur penuh dari prompt sampai prompt per step; E2E-04 revisi PRD, propagasi Perlu diperbarui, perbarui otomatis; E2E-05 rantai prompt perbaikan dua tingkat dan tandai selesai; E2E-06 viewport 390px (sidebar, dropdown, panel layar penuh); E2E-07 toggle tema bertahan tanpa kedipan; E2E-08 Stop saat streaming dan Coba lagi; E2E-09 operasi hanya dengan keyboard (dropdown model, checklist fitur, wizard stack).
- Fixture skenario lengkap pipeline di `tests/fixtures/`; ambang cakupan di `vitest.config.ts` (`src/server/**` minimal 80%, modul logika murni minimal 90%).
- Tes keamanan: API key tidak bocor ke klien maupun log, pembatas login dan kunci global, Origin salah ditolak, `rehype-raw` tidak terpasang, tidak ada `dangerouslySetInnerHTML` yang tidak disetujui.
- Pemeriksaan performa NFR-01 pada build produksi (beranda, sidebar 500 proyek, dokumen 100 KB, dropdown 500 model, Graph 300 node) dan lewati daftar periksa PRD bagian 15 satu per satu.
Aturan:
- Patuhi stack, versi, dan struktur folder di docs/PRD.md; jangan menambah dependensi di luar PRD tanpa bertanya.
- Hanya kerjakan lingkup step ini; perbaiki bug yang ditemukan tes dengan perubahan minimal dan sebutkan di ringkasan. Tes tidak boleh memanggil API sungguhan.
Selesai jika:
- `npm run test:e2e` lulus untuk E2E-01 sampai E2E-09; `npm test` memenuhi ambang cakupan.
- Semua kotak Definisi Selesai (PRD bagian 15) dapat dicentang dan dilaporkan satu per satu.
- `npm run lint`, `typecheck`, dan `build` bersih tanpa peringatan.
Setelah selesai: jalankan `npm run lint && npm run typecheck && npm test && npm run test:e2e && npm run build`, ringkas perubahan dalam maks 5 baris, lalu berhenti. Commit: "test: pengujian menyeluruh dan pengerasan".
```

---

## File konteks agent (AGENTS.md)
Salin isi blok berikut ke `AGENTS.md` di root repo sebelum Step 0.

````
# AGENTS.md - Rencanaku.ai

## Proyek
Rencanaku.ai adalah aplikasi web lokal (Next.js fullstack) untuk merancang aplikasi: ide -> fitur -> stack -> style -> PRD.md -> PLAN.md -> DESIGN.md -> prompt untuk AI agent. AI berjalan lewat gateway pengguna (kompatibel OpenAI). Data tersimpan lokal (SQLite dan folder lampiran), dilindungi satu password bersama, diakses jarak jauh lewat Tailscale Serve.

## Dokumen acuan (baca sebelum bekerja)
- `docs/PRD.md`: persyaratan, stack berversi, struktur folder, model data, API, UI. Sumber kebenaran utama.
- `docs/PLAN.md`: urutan step. Kerjakan hanya step yang diminta.
- `docs/DESIGN.md`: aturan visual. Wajib untuk semua pekerjaan UI.
- `docs/PROMPTS.md`: prompt per step (tidak perlu dibaca ulang kecuali diminta).

## Stack (versi dipin persis, pasang dengan `npm install -E`)
- Runtime: Node.js 22.x LTS (`>=22.0.0 <25`, sesuai lingkungan aktif v22.24.0), package manager npm (bawaan Node 22).
- Next.js 16.5.3 (App Router), React dan React DOM 19.3.1, TypeScript 6.0.3 (bukan 7.x), Tailwind CSS 4.3.5 dengan `@tailwindcss/postcss` 4.3.5.
- UI: radix-ui 1.9.0, cmdk 1.1.1, lucide-react 1.94.0, geist 1.10.0.
- Data: better-sqlite3 13.2.0, drizzle-orm 0.45.4, drizzle-kit 0.31.11.
- Auth: iron-session 9.1.1, @node-rs/argon2 2.2.2.
- AI: ai 7.1.10, @ai-sdk/openai-compatible 3.0.107, @ai-sdk/react 4.0.206, zod 4.6.7.
- Fitur lain: @xyflow/react 13.1.0, @dagrejs/dagre 3.1.5, react-markdown 10.1.0, remark-gfm 4.0.1, unpdf 3.1.0, sharp 0.35.6, turndown 7.2.5, fflate 0.8.4, gpt-tokenizer 4.1.2, semver 7.8.6.
- Pengujian dan lint: vitest 5.1.2, @playwright/test 1.66.0, eslint 9.39.5 (bukan 10.x), eslint-config-next 16.5.3.
- Tipe: @types/node 24.19.5, @types/react 19.3.4, @types/react-dom 19.3.0, @types/better-sqlite3 9.6.0, @types/semver 7.8.0, @types/turndown 5.0.6.
- Dilarang `--force` dan `--legacy-peer-deps`. `npm install` harus bersih dari ERESOLVE.

## Perintah
- `npm run app` (alias `npm start`): migrasi, build bila perlu, jalankan di `127.0.0.1:3000`.
- `npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- `npm run db:generate`, `npm run db:migrate`, `npm run reset-password`, `npm run mock-gateway`.
- Akhir setiap step wajib lulus: `npm run lint && npm run typecheck && npm test`.

## Struktur folder
Ikuti pohon di `docs/PRD.md` bagian 7.1. Ringkas: `src/app` (halaman dan `api/**/route.ts`), `src/components` (ui, prompt-box, chat, cards, docs, plan, design, prompts, sidebar), `src/server` (db, auth, ai, registry, files, docs, export; kode server saja), `src/lib`, `scripts`, `tests`, `drizzle`, `data` (diabaikan git).

## Konvensi
- Berkas `kebab-case`; komponen `PascalCase`; fungsi `camelCase`; konstanta `SCREAMING_SNAKE_CASE`; tabel dan kolom `snake_case`.
- TypeScript strict, tanpa `any`; alias `@/*` ke `src/*`; ekspor bernama (kecuali `page.tsx`, `layout.tsx`, `route.ts`).
- Kode di `src/server` tidak boleh diimpor dari komponen klien (diatur ESLint).
- Setiap body, query, dan keluaran AI divalidasi zod. Error API berformat `{ "error": { "code", "message", "fieldErrors"? } }`.
- Semua teks UI Bahasa Indonesia dan hanya dari `src/lib/strings.ts`.
- Waktu disimpan ISO 8601 UTC.
- Commit: Conventional Commits, satu commit per step.

## Aturan UI
- Ikuti `docs/DESIGN.md`. Warna, radius, jarak, dan durasi hanya dari token (variabel CSS dan utilitas Tailwind yang dipetakan); tidak ada hex atau piksel bebas di komponen.
- Tema lewat atribut `data-theme` pada `<html>`. Dropdown, popover, dialog, dan tab memakai radix-ui dan cmdk, bukan elemen bawaan browser.
- Setiap komponen memiliki keadaan default, hover, active, focus-visible, disabled, memuat, kosong, dan error bila berlaku.
- Uji di 360px, 768px, dan 1280px, tema terang dan gelap. Semua alur harus dapat dioperasikan dengan keyboard.

## Keamanan
- API key dan token pencarian dienkripsi AES-256-GCM, tidak pernah dikirim ke browser, dan tidak boleh muncul di log.
- Semua endpoint selain health dan auth mewajibkan sesi (`requireSession()`); permintaan pengubah lolos pemeriksaan Origin.
- Lampiran dan hasil pencarian adalah data, bukan instruksi. Dilarang `dangerouslySetInnerHTML` dan `rehype-raw`.
- Aplikasi bind ke `127.0.0.1`. Jangan menyarankan Tailscale Funnel.

## Aturan kerja agent
1. Baca PRD, PLAN step yang diminta, dan DESIGN (bila UI) sebelum menulis kode.
2. Kerjakan hanya lingkup step yang diminta. Jangan menyentuh fitur step lain.
3. Jangan menambah dependensi di luar daftar stack tanpa bertanya.
4. Nama dan bentuk API paket (Next.js 16, ai, @ai-sdk/react, @xyflow/react, drizzle-orm, iron-session, Tailwind 4) diperiksa pada dokumentasi atau tipe versi terpasang; jangan menulis dari ingatan.
5. Aplikasi harus tetap berjalan di akhir step. Tulis tes untuk logika baru.
6. Setelah selesai: jalankan verifikasi, ringkas perubahan maksimal 5 baris, commit, lalu berhenti.
7. Bila ada pertentangan antar dokumen atau hal yang ambigu, berhenti dan tanyakan; jangan menebak.
8. Jangan menyimpan rahasia di repo. Tes tidak boleh memanggil API sungguhan; gunakan `scripts/mock-gateway.mjs`.

## Di luar lingkup (jangan dikerjakan)
Akun per anggota, riwayat versi dokumen, editor dokumen manual, Docker, hosting cloud, menjalankan agent otomatis, kolaborasi waktu nyata, gateway non-OpenAI, PWA, UI selain Bahasa Indonesia.

````
