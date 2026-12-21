# PLAN - Rencanaku.ai
Versi: 1.0 | Tanggal: 19 Desember 2026 | Status: Draf | Berdasarkan: PRD.md v1.0

## Aturan Umum
- Urutan: fondasi (scaffold, database, tema, auth) -> pengaturan dan input -> inti AI -> pipeline tahap -> dokumen -> prompt, ekspor, polesan, pengujian.
- Setiap step dapat diselesaikan dalam satu sesi agent dan **aplikasi harus tetap berjalan** di akhir step (`npm run app` atau `npm run dev` tanpa error).
- Akhir setiap step wajib lulus: `npm run lint && npm run typecheck && npm test`. Satu commit per step (Conventional Commits).
- Hanya kerjakan lingkup step yang berjalan. Jangan menambah dependensi di luar PRD bagian 6.1 tanpa bertanya.
- Step yang menyentuh UI wajib mengikuti `DESIGN.md` dan PRD bagian 10; teks UI hanya dari `src/lib/strings.ts`.
- Nama dan bentuk API paket (`ai`, `@ai-sdk/react`, `@xyflow/react`, `drizzle-orm`, `iron-session`, Next.js 16) diperiksa pada dokumentasi atau tipe versi terpasang sebelum menulis kode.
- Estimasi: R = ringan (sesi singkat), S = sedang (satu sesi penuh), T = tinggi (sesi padat; boleh dipecah bila agent kehabisan konteks, tanpa mengubah lingkup).
- Status awal semua step: menunggu. Status berubah menjadi proses atau selesai lewat aplikasi.

## Ringkasan Fase

| Fase | Step | Isi |
|---|---|---|
| 1 Fondasi | S-01 sampai S-05 | Scaffold, database, tema dan primitif UI, auth, CRUD proyek dan sidebar |
| 2 Pengaturan dan input | S-06 sampai S-11 | Gateway, model, prompt box, lampiran, video, suara |
| 3 Inti AI | S-12 sampai S-15 | Klien gateway, ruang kerja chat, konteks dan peran, tahap Analisis |
| 4 Pipeline tahap | S-16 sampai S-21 | Fitur, konfirmasi, wizard stack, verifikasi, pencarian web, style |
| 5 Dokumen | S-22 sampai S-31 | Panel, generator dan pemeriksa, PRD, revisi, stale, PLAN, DESIGN |
| 6 Prompt dan penutup | S-32 sampai S-36 | Prompt per step, perbaikan bercabang, ekspor dan cadangan, polesan, pengujian |

## Daftar Step

### S-01 - Scaffold proyek dan tooling
- Status: menunggu
- Tujuan: repo Next.js 16 siap pakai dengan semua dependensi dipin persis sesuai PRD 6.1 dan tooling lulus.
- Deliverable: `package.json` (`engines` `>=22.0.0 <25`, skrip bagian 7.4, versi dipin dengan `-E`), `tsconfig.json` (strict, alias `@/*`), `next.config.ts` (`serverExternalPackages` untuk `better-sqlite3`, `sharp`, `@node-rs/argon2`; header keamanan NFR-02), `postcss.config.mjs`, `src/app/globals.css` (`@import "tailwindcss"`, token warna terang dan gelap, varian `dark` berbasis `data-theme`), `layout.tsx` dengan font Geist, `page.tsx` sementara, `eslint.config.mjs` (larangan impor `@/server/*` dari klien), `vitest.config.ts`, `playwright.config.ts`, `.gitignore`, kerangka folder bagian 7.1, `src/lib/strings.ts`, logger JSON dengan redaksi (NFR-09).
- Dependensi: tidak ada
- Referensi PRD: bagian 6, 7, 10.1, NFR-02, NFR-09, NFR-10
- Kriteria selesai:
  - `npm ci` bersih tanpa `ERESOLVE`; `npm ls --depth=0` menunjukkan versi sama dengan tabel PRD 6.1.
  - `npm run lint`, `typecheck`, `test` (minimal satu tes contoh), dan `build` lulus.
  - `npm run dev` menampilkan halaman dengan font Geist dan warna token; `curl -I` menampilkan header CSP, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`.
- Estimasi: S

### S-02 - Database, migrasi, dan perintah satu langkah
- Status: menunggu
- Tujuan: seluruh skema data tersedia dan `npm run app` menjalankan aplikasi dari repo bersih.
- Deliverable: `src/server/db/schema.ts` (15 tabel bagian 8), `client.ts` (WAL, `busy_timeout` 5000, `foreign_keys=ON`), `drizzle.config.ts`, migrasi awal di `drizzle/`, `scripts/migrate.mjs`, `scripts/run.mjs` (cek Node, pembuatan `data/.secret` izin 600, migrasi, build bila perlu, start di `APP_HOST`/`APP_PORT`, cetak URL dan petunjuk Tailscale), `GET /api/health`, tugas startup (run `berjalan` menjadi `gagal`, hapus lampiran draf lebih dari 24 jam dan `login_attempts` lebih dari 24 jam).
- Dependensi: S-01
- Referensi PRD: bagian 8, FR-41, NFR-08, NFR-09
- Kriteria selesai:
  - Pada repo bersih `npm run app` membuka `http://127.0.0.1:3000` dan `GET /api/health` membalas `{status:"ok", version}`.
  - Port terpakai mencetak "Port 3000 dipakai, gunakan APP_PORT=xxxx"; Node di bawah 24 mencetak versi dibutuhkan dan keluar kode 1.
  - Tes unit: migrasi dari kosong membuat 15 tabel dan `PRAGMA user_version` terisi; tugas startup mengubah run `berjalan` menjadi `gagal`.
- Estimasi: S

### S-03 - Tema, primitif UI, dan kerangka halaman
- Status: menunggu
- Tujuan: sistem desain dasar dan kerangka halaman Monokrom Fokus siap dipakai step berikutnya.
- Deliverable: pengelola tema (cookie `theme` dibaca server, atribut `data-theme`, tanpa kedipan), komponen `src/components/ui/` (tombol semua varian dan state, input, textarea, dialog konfirmasi, toast, tabs, badge, skeleton), header (logo, nama aplikasi, tombol garis tiga), kerangka `Sidebar` dari kiri dengan toggle tema dan tombol Pengaturan, layout dasar tiap halaman (bagian 10.2).
- Dependensi: S-01
- Referensi PRD: FR-15, bagian 10.1 sampai 10.6, NFR-04
- Kriteria selesai:
  - Toggle tema bertahan setelah muat ulang tanpa kedipan; kontras token sesuai tabel PRD.
  - Sidebar membuka dari kiri, menutup dengan Esc atau klik scrim, fokus kembali ke tombol garis tiga.
  - Tes unit pembuat cookie tema; tampilan benar di 390px dan 1280px.
- Estimasi: S

### S-04 - Autentikasi
- Status: menunggu
- Tujuan: seluruh aplikasi terlindungi satu password bersama dengan sesi aman.
- Deliverable: `src/server/auth/` (`crypto.ts` AES-256-GCM dengan HKDF dari `APP_SECRET`, `password.ts` argon2id, `session.ts` iron-session, `rate-limit.ts`, `requireSession()`), pemeriksaan Origin untuk permintaan pengubah, penjaga akses (middleware atau proxy sesuai dokumentasi Next.js 16.5.3), endpoint `/api/auth/*` (setup, login, logout, session, change-password), halaman `/login` (mode buat password dan masuk), `scripts/reset-password.mjs`.
- Dependensi: S-02, S-03
- Referensi PRD: FR-01, FR-02, FR-03, NFR-02, bagian 9.1
- Kriteria selesai:
  - Alur setup, login, logout, dan ubah password bekerja; sesi lama tidak valid setelah password diubah.
  - 5 login gagal per IP dan 10 global dalam 10 menit memicu 429 dan kunci 15 menit; Origin salah dibalas 403.
  - `npm run reset-password` mengganti password dan menaikkan `session_epoch`.
  - Tes unit: AES-GCM bolak-balik, argon2id, pembatas login; tes integrasi alur auth.
- Estimasi: S

### S-05 - CRUD proyek dan daftar di sidebar
- Status: menunggu
- Tujuan: pengguna dapat membuat, membuka, mengganti nama, dan menghapus proyek.
- Deliverable: endpoint `/api/projects` (GET, POST, PATCH, DELETE) dan `GET /api/projects/:id`, daftar proyek di sidebar (judul, chip tahap, waktu relatif, menu Ganti nama dan Hapus dengan dialog konfirmasi, keadaan kosong dan skeleton), halaman `/project/[id]` sementara, pembersihan folder lampiran saat hapus.
- Dependensi: S-04
- Referensi PRD: FR-15, bagian 8 (`projects`), bagian 9.2
- Kriteria selesai:
  - Daftar terurut `updated_at` menurun; hapus proyek menghapus baris anak (CASCADE) dan folder `uploads/<projectId>`.
  - Menghapus proyek yang sedang dibuka mengarahkan ke `/`.
  - Tes integrasi CRUD dan cascade.
- Estimasi: R

### S-06 - Pengaturan gateway dan pengaturan umum
- Status: menunggu
- Tujuan: gateway AI dapat diatur dan dites dengan API key tersimpan aman.
- Deliverable: halaman `/settings` (bagian Gateway, Umum, Keamanan: ubah password), endpoint `GET/PUT /api/settings`, `POST /api/settings/test-connection`, `POST /api/settings/test-model`, penyimpanan terenkripsi `apiKeyEnc`, semua kolom Umum FR-08 dengan validasi rentang (pembaca nilainya dipakai step lain).
- Dependensi: S-04, S-03
- Referensi PRD: FR-04, FR-05, FR-08, NFR-02
- Kriteria selesai:
  - `GET /api/settings` hanya mengembalikan `hasApiKey` dan 4 karakter terakhir; API key tidak muncul di respons maupun log.
  - Tes koneksi menampilkan pesan spesifik untuk URL tidak valid, timeout, 401/403, 404, dan non-JSON (diuji dengan server tiruan sederhana).
  - Mengosongkan kolom key saat edit mempertahankan key lama; "Hapus key" menghapusnya.
- Estimasi: S

### S-07 - Daftar model dan kemampuan model
- Status: menunggu
- Tujuan: daftar model dari gateway tersedia lengkap dengan kemampuan gambar dan harga.
- Deliverable: `GET /api/models`, `POST /api/models/refresh`, `PUT /api/models/:id`, tabel `models_cache`, parser kemampuan (metadata modalitas bila ada, jika tidak teks saja), bagian Model di Pengaturan (pencarian, saklar "Mendukung gambar", harga masuk dan keluar), penyimpanan `default_model_id`.
- Dependensi: S-06
- Referensi PRD: FR-06, bagian 8 (`models_cache`)
- Kriteria selesai:
  - Daftar 40 model tampil dan dapat dicari; pilihan manual menang atas deteksi otomatis dan bertahan setelah muat ulang daftar.
  - Model yang hilang dari gateway tetap tersimpan sebagai tidak tersedia; endpoint gagal menampilkan cache dengan peringatan.
  - Tes unit parser kemampuan.
- Estimasi: S

### S-08 - Prompt box, dropdown model, dan beranda
- Status: menunggu
- Tujuan: beranda sesuai desain dengan prompt box dan dropdown model custom.
- Deliverable: komponen `PromptBox` (area teks tumbuh, baris bawah: plus, dropdown model, mikrofon sebagai tombol nonaktif sementara, kirim), `ModelCombobox` (Radix popover dan cmdk, kolom cari di atas, lencana Gambar, navigasi keyboard), halaman `/` (sapaan "Mau bikin apa?", banner "Atur gateway dulu"), draf prompt per proyek di localStorage, `POST /api/projects` membuat proyek dan pesan pertama.
- Dependensi: S-03, S-05, S-07
- Referensi PRD: FR-09, FR-10, FR-18 (draf), bagian 10.2, 10.6
- Kriteria selesai:
  - Mengetik "gpt" menyaring 200 model di bawah 100 ms; panah, Enter, dan Esc bekerja dan fokus kembali ke pemicu.
  - Enter mengirim di desktop, Shift+Enter baris baru, di layar sentuh Enter baris baru; kirim dinonaktifkan bila gateway belum diatur.
  - Tampilan benar di 390px (dropdown berlebar penuh) dan tema terang dan gelap.
- Estimasi: S

### S-09 - Lampiran dan ekstraksi
- Status: menunggu
- Tujuan: pengguna dapat melampirkan gambar dan dokumen yang diproses sesuai kemampuan model.
- Deliverable: `POST /api/attachments`, `GET /api/attachments/:id` (opsi `thumb`), `DELETE`, `src/server/files/` (kompresi sharp ke WebP maksimal 1600px tanpa EXIF, teks PDF dengan unpdf, HTML ke markdown dengan turndown, teks UTF-8), `AttachMenu` (gambar, dokumen, rekaman layar nonaktif sementara), seret-lepas dan tempel gambar, `AttachmentChip` (pratinjau, ukuran, perkiraan token, hapus), pemblokiran pengiriman bila model teks saja dan ada gambar.
- Dependensi: S-08, S-07
- Referensi PRD: FR-11, FR-38 (estimasi token), NFR-02 (berkas)
- Kriteria selesai:
  - Screenshot 8 MB menjadi WebP terkompresi di `data/uploads/_draft/` dan dipindah ke folder proyek saat pesan dikirim.
  - PDF tanpa teks, berkas non-UTF-8, dan tipe tidak dikenal ditolak dengan pesan benar (415 untuk tipe tak dikenal).
  - Menu gambar dan rekaman nonaktif untuk model teks saja dengan tooltip.
  - Tes integrasi untuk gambar, PDF, HTML, dan batas ukuran.
- Estimasi: S

### S-10 - Rekaman layar menjadi frame
- Status: menunggu
- Tujuan: video diubah di browser menjadi frame bertanda waktu.
- Deliverable: dialog jumlah frame (4-24, default dari Pengaturan), ekstraksi video dengan elemen video dan canvas (JPEG 0,8, sisi terpanjang 1280px), unggah frame sebagai grup dengan label "frame i/N (mm:ss)", progres dan tombol batal, pesan untuk codec tidak didukung.
- Dependensi: S-09
- Referensi PRD: FR-12
- Kriteria selesai:
  - Video MP4 H.264 berdurasi 2 menit dengan N=12 menghasilkan 12 frame bertanda waktu; video asli tidak diunggah.
  - Codec tidak didukung menampilkan "Format video tidak didukung browser, gunakan MP4 (H.264) atau WebM".
- Estimasi: S

### S-11 - Voice-to-text dan transkripsi gateway
- Status: menunggu
- Tujuan: tombol mikrofon berfungsi lewat browser atau gateway.
- Deliverable: `MicButton` (Web Speech API, bahasa dari Pengaturan, teks sementara dan final disisipkan di kursor, indikator berdenyut yang menghormati reduced motion), cadangan MediaRecorder (webm/opus maksimal 120 detik) ke `POST /api/transcribe` yang meneruskan ke `{base}/audio/transcriptions`, penanganan izin ditolak, konteks tidak aman, dan API tidak ada.
- Dependensi: S-08, S-06
- Referensi PRD: FR-13, FR-14
- Kriteria selesai:
  - Dengan izin diberikan, teks final tersisip tanpa menghapus teks yang ada.
  - Di konteks tidak aman atau tanpa dukungan, tombol beralih ke transkripsi gateway bila model transkripsi diatur, selain itu nonaktif dengan tooltip yang tepat.
  - Rekaman lebih dari 25 MB ditolak; gateway 404/501 menampilkan toast "Gateway tidak mendukung transkripsi".
- Estimasi: S

### S-12 - Klien gateway dan inti AI
- Status: menunggu
- Tujuan: semua panggilan AI melewati satu lapisan yang stabil, tervalidasi, dan dapat dibatalkan.
- Deliverable: `src/server/ai/gateway.ts` (klien OpenAI-compatible lewat `ai` dan `@ai-sdk/openai-compatible`, penyimpanan mode `structured_output`), `schemas.ts` (semua skema zod bagian 9.3), ekstraktor JSON dan perbaikan otomatis (maksimal 2 percobaan), pencatatan `ai_runs` (token masuk dan keluar atau perkiraan), pembantu SSE sesuai protokol 9.4, penguncian satu run aktif per proyek (409 `RUN_IN_PROGRESS`), pembatalan hingga ke gateway, `scripts/mock-gateway.mjs` dengan fixture dasar (normal, terpotong, JSON tidak valid lalu valid, 401, timeout, aliran lambat).
- Dependensi: S-02, S-06, S-07
- Referensi PRD: FR-17 (server), FR-34, bagian 9.3, 9.4, bagian 12 (gateway tiruan), NFR-08
- Kriteria selesai:
  - Gateway tiruan membalas JSON berpagar kode dengan satu field hilang dan perbaikan otomatis menghasilkan objek valid.
  - Tiga kegagalan berturut-turut menghasilkan error `OUTPUT_INCOMPLETE`; abort klien menghentikan permintaan ke gateway.
  - Run kedua pada proyek yang sama dibalas 409.
  - Tes unit dan integrasi dengan gateway tiruan (tanpa API sungguhan).
- Estimasi: T

### S-13 - Ruang kerja proyek dan chat streaming
- Status: menunggu
- Tujuan: pengguna dapat mengirim prompt di proyek dan melihat jawaban AI mengalir.
- Deliverable: halaman `/project/[id]` lengkap (header dengan nama proyek yang dapat diganti dan tombol Ekspor nonaktif sementara, `StageIndicator` sembilan langkah, `ChatThread`, `MessageView`, prompt box menempel di dasar), `POST /api/projects/:id/chat` (SSE, `resume` untuk pesan pertama), `POST /api/projects/:id/runs/cancel`, integrasi `@ai-sdk/react`, tombol Stop dan Coba lagi, auto-scroll dengan tombol "Ke bawah", kartu error, judul proyek otomatis (maksimal 6 kata), penyimpanan pesan (`messages`) termasuk `interrupted`.
- Dependensi: S-05, S-08, S-12
- Referensi PRD: FR-16, FR-17, FR-09 (alur kirim), bagian 9.4, 10.4
- Kriteria selesai:
  - Dari beranda, kirim prompt: pengguna pindah ke `/project/:id` dan jawaban mengalir; Stop menghentikan aliran dalam 1 detik dan pesan berlabel "Dihentikan".
  - "Coba lagi" menjalankan ulang langkah yang gagal dengan konteks sama; koneksi klien putus membatalkan run server.
  - Tes integrasi streaming dan pembatalan dengan gateway tiruan.
- Estimasi: S

### S-14 - Konteks, ringkasan, dan peran AI
- Status: menunggu
- Tujuan: setiap panggilan AI memakai konteks yang tepat dan muat dalam anggaran token.
- Deliverable: `context.ts` (instruksi peran, keputusan terkunci, dokumen induk relevan, 10 pesan terakhir, ringkasan lama, anggaran dari Pengaturan), pembuat ringkasan (peran Peringkas) dan `attachments.summary`, kerangka `roles/` (Router, Analis, Perencana Fitur, Arsitek, Desainer, Penulis PRD, Perencana, Debugger, Peninjau, Peringkas) dengan antarmuka seragam, estimasi token (gpt-tokenizer), total token dan perkiraan biaya di header proyek.
- Dependensi: S-12
- Referensi PRD: FR-35, FR-36, FR-38
- Kriteria selesai:
  - Percakapan 200 pesan menghasilkan konteks yang tidak melebihi anggaran dan keputusan terkunci tetap utuh (tes unit).
  - Router mengklasifikasi "oke lanjut" sebagai `proceed` dan "kenapa tidak pakai Prisma?" sebagai `discuss` (fixture gateway tiruan), dengan batas keluaran 100 token.
  - Header menampilkan total token; biaya tampil hanya bila saklar aktif dan harga model ada.
- Estimasi: S

### S-15 - Mesin tahap dan tahap Analisis
- Status: menunggu
- Tujuan: tahap Analisis berjalan dan perpindahan tahap dikendalikan satu mesin.
- Deliverable: state machine tahap (`analisis` sampai `prompts`) dengan aturan perpindahan, `POST /api/projects/:id/actions` (kerangka union dan penolakan 409 `CONFLICT` untuk aksi tidak sesuai tahap), peran Analis (pemahaman, skala, celah, saran, ajakan membalas), balasan pengguna diproses Router (`proceed`/`discuss`/`revise`), tombol cadangan "Lanjut ke daftar fitur", `StageIndicator` mengikuti tahap.
- Dependensi: S-13, S-14, S-09
- Referensi PRD: FR-19, bagian Grup E (mesin tahap), bagian 9.2 (aksi)
- Kriteria selesai:
  - Prompt pertama menghasilkan analisis teks tanpa kartu; balasan `discuss` tetap di Analisis, `proceed`/`revise` memicu tahap Fitur.
  - Aksi di tahap yang salah dibalas 409; Router gagal diperlakukan `discuss` dan tombol cadangan tetap muncul.
- Estimasi: S

### S-16 - Daftar fitur dan kartu checklist
- Status: menunggu
- Tujuan: AI menghasilkan 20-150 fitur dan pengguna memilihnya lewat kartu checklist.
- Deliverable: pipeline Fitur (pembuatan per kategori maksimal 25 item, penggabungan dan deduplikasi, kode `F-001` oleh kode, target jumlah sesuai skala), `FeatureChecklistCard` (kelompok per kategori, checkbox, lencana MVP atau Lanjutan, usaha, pilih semua per kategori, penghitung, bagian Fitur tambahan, kolom catatan, tombol Kirim kanan bawah, keadaan "Digantikan" bila ada kartu baru), `PATCH /api/projects/:id/cards/:messageId/state` dengan simpan otomatis, aksi `submit_features`.
- Dependensi: S-15
- Referensi PRD: FR-20, FR-18 (keadaan kartu), FR-34
- Kriteria selesai:
  - Kartu tampil dengan MVP dan fitur sumber `user` tercentang; tanpa centang, tombol Kirim nonaktif.
  - Refresh halaman mempertahankan centang, fitur tambahan, dan catatan; kode fitur tidak pernah dipakai ulang.
  - Teks yang dikirim saat kartu belum disubmit membuat kartu baru dan kartu lama ditandai "Digantikan".
  - Tes unit pengalokasi kode dan deduplikasi.
- Estimasi: T

### S-17 - Konfirmasi fitur final
- Status: menunggu
- Tujuan: catatan pengguna diterapkan dan fitur dikunci sebelum perancangan stack.
- Deliverable: pemrosesan catatan oleh AI (ubah nama atau deskripsi fitur, tambah fitur dengan kode baru berlanjut), `FeatureFinalCard` (ringkasan per kategori dan daftar perubahan, tombol "Konfirmasi fitur" dan "Ubah lagi"), aksi `confirm_features` yang mengunci fitur (`locked`) dan memindahkan tahap ke `stack`.
- Dependensi: S-16
- Referensi PRD: FR-21
- Kriteria selesai:
  - Konfirmasi mengunci fitur dan tahap berpindah ke `stack`; "Ubah lagi" menghasilkan ringkasan baru dan menggantikan yang lama.
  - Catatan yang merujuk kode tidak ada (mis. `F-999`) membuat AI menanyakan klarifikasi.
- Estimasi: R

### S-18 - Wizard pertanyaan stack
- Status: menunggu
- Tujuan: pengguna memilih stack lewat wizard satu pertanyaan per layar.
- Deliverable: pipeline Arsitek untuk 4-8 pertanyaan (melewati hal yang sudah diputuskan), `StackWizardCard` (radio, opsi "Lainnya" dengan input teks, penghitung, Kembali, Berikutnya, Kirim jawaban, `aria-live`), aksi `submit_stack_answers` (menyimpan ke `decisions`), kartu menjadi hanya baca setelah dikirim.
- Dependensi: S-17
- Referensi PRD: FR-22, bagian 10.6
- Kriteria selesai:
  - "Berikutnya" nonaktif sampai pertanyaan dijawab; "Lainnya" kosong tidak dihitung jawaban.
  - Semua jawaban tersimpan dan tahap berpindah ke `verifikasi`; wizard dapat dioperasikan hanya dengan keyboard.
- Estimasi: S

### S-19 - Verifikasi stack dan versi
- Status: menunggu
- Tujuan: stack terpilih diverifikasi ke registry dan bebas konflik sebelum dikonfirmasi.
- Deliverable: `src/server/registry/` (`npm.ts`, `pypi.ts`, `node-lts.ts`, `compat.ts` dengan `semver`), kandidat paket oleh Arsitek, resolver konflik (maksimal 3 iterasi dan 50 kombinasi, mengembalikan ke AI bila gagal), penolakan paket deprecated dan peringatan tanpa rilis lebih dari 12 bulan, `StackConfirmCard` (tabel Lapisan, Pilihan, Versi, Alasan; runtime; package manager; rute halaman; perintah `npm install -E`; catatan kompatibilitas), aksi `approve_stack` yang menyimpan `stack_items` dengan `verified_at`, verifikasi ulang hanya paket yang berubah.
- Dependensi: S-18
- Referensi PRD: FR-23, bagian 6.2, bagian 8 (`stack_items`)
- Kriteria selesai:
  - Kandidat dengan peer `react ^19` dan React 18 terdeteksi sebagai konflik dan solusi ditawarkan sebelum kartu konfirmasi; registry tidak terjangkau menawarkan Coba lagi atau lanjut dengan penanda "tidak terverifikasi".
  - Nama paket yang tidak ada ditolak dan dikembalikan ke AI; persetujuan memindahkan tahap ke `style`.
  - Tes unit penyelesai kompatibilitas dengan fixture registry (tanpa jaringan nyata).
- Estimasi: T

### S-20 - Pencarian web referensi
- Status: menunggu
- Tujuan: tahap tertentu dapat memakai hasil pencarian web bila diaktifkan.
- Deliverable: antarmuka `SearchProvider` dan implementasi Tavily (`registry/search.ts`), bagian Pencarian web di Pengaturan (saklar, key terenkripsi, Tes pencarian, pemberitahuan privasi), `POST /api/settings/test-search`, pembuat kueri singkat dan blok `<referensi>` untuk tahap Analisis, Style, dan Verifikasi (teknologi non-registry), daftar Referensi di akhir jawaban, penyaringan URL yang tidak ada di hasil pencarian.
- Dependensi: S-19
- Referensi PRD: FR-07, FR-37
- Kriteria selesai:
  - Saklar mati atau key kosong: tahap berjalan tanpa pencarian dan tanpa error.
  - Saklar aktif: jawaban Analisis memuat Referensi hanya dengan URL yang ada di hasil; kegagalan pencarian dilewati dengan catatan di log run.
- Estimasi: S

### S-21 - Pilihan style dan spesifikasi
- Status: menunggu
- Tujuan: pengguna memilih style dan menyetujui spesifikasi yang lolos kontras.
- Deliverable: pipeline Desainer (3-4 opsi dengan palet terang dan gelap, font, layout; opsi "Deskripsikan sendiri"), `StyleOptionsCard`, validator kontras WCAG (4,5:1) yang mengembalikan pasangan gagal ke AI, spesifikasi lengkap (token, tipografi, radius, jarak, bayangan, gerak, halaman dan layout, komponen, state), aksi `select_style` dan `approve_style`, kartu `CtaCard` "Siap membuat PRD" dengan `prd_extra_instructions` dari prompt box.
- Dependensi: S-19, S-20
- Referensi PRD: FR-24, FR-25 (kartu ajakan)
- Kriteria selesai:
  - Semua pasangan teks dan latar pada spesifikasi lolos 4,5:1 (tes unit penghitung kontras).
  - Persetujuan menyimpan `decisions.style_spec` dan menampilkan kartu ajakan PRD; "Deskripsikan sendiri" kosong tidak dapat dikirim.
- Estimasi: S

### S-22 - Panel dokumen dan penampil markdown
- Status: menunggu
- Tujuan: panel kanan menampilkan dokumen dengan toolbar dan penampil markdown yang aman.
- Deliverable: `DocPanel` (tab PRD, PLAN, DESIGN, PROMPTS dengan gembok dan tooltip syarat, toolbar lencana status, Unduh, Salin, Setujui), `MarkdownView` (react-markdown dan remark-gfm, tabel, blok kode dengan salin, jangkar heading, daftar isi lipat bila lebih dari 5 heading, tanpa HTML mentah), pembatas geser (minimal chat 360px dan panel 420px, lebar di localStorage), layar penuh di bawah 1024px dengan tombol "Dokumen" dan "Kembali ke chat", endpoint `GET /api/projects/:id/documents/:type` dan `.../download`, aksi `approve_document`.
- Dependensi: S-13
- Referensi PRD: FR-16 (panel), FR-26 (penampil dan toolbar), bagian 10.2, 10.5
- Kriteria selesai:
  - Chat bergeser ke kiri saat panel muncul dan pembatas dapat digeser; di 390px panel menjadi lapisan layar penuh.
  - HTML mentah dalam markdown tidak dirender; unduhan menghasilkan berkas `.md` identik dengan isi dokumen.
- Estimasi: S

### S-23 - Generator dokumen dan pemeriksa kelengkapan
- Status: menunggu
- Tujuan: mesin pembuat dokumen per bagian yang tidak pernah menyimpan hasil terpotong atau kosong.
- Deliverable: generator per bagian atau blok dengan event `doc` dan `progress`, lanjutan otomatis saat `finish_reason` = `length` (maksimal 3), `completeness.ts` (aturan FR-33 butir 1-4 dan kerangka untuk aturan per dokumen), peran Peninjau (satu putaran, mengikuti saklar Pengaturan), pembuatan ulang bagian gagal maksimal 2 kali lalu penanda "Perlu ditinjau" (`review_flags_json`), kemampuan melanjutkan dari bagian yang belum selesai, tampilan daftar bagian dengan status menunggu, menulis, memeriksa, selesai.
- Dependensi: S-12, S-14, S-22
- Referensi PRD: FR-33, FR-35 (Peninjau), bagian 10.4
- Kriteria selesai:
  - Fixture bagian terpotong dilanjutkan otomatis sampai kalimat selesai; bagian dengan `TBD`, pagar kode tidak seimbang, atau tabel berkolom tidak konsisten ditolak pemeriksa.
  - Kegagalan di tengah dapat dilanjutkan tanpa mengulang bagian yang sudah selesai.
  - Tes unit untuk setiap aturan pemeriksa (cakupan modul minimal 90%).
- Estimasi: T

### S-24 - Pembuatan PRD
- Status: menunggu
- Tujuan: PRD 15 bagian dihasilkan dari keputusan terkunci dan lolos pemeriksa.
- Deliverable: pipeline Penulis PRD per bagian sesuai template, aksi `generate_document` untuk `prd`, tombol "Buat PRD" di kartu ajakan (membuka panel dan menggeser chat), ID fitur `F-xxx` dipakai sebagai ID persyaratan beserta `NFR-xx` dan `DM-xx`, aturan pemeriksa khusus PRD (setiap fitur Must punya Given/When/Then, versi bagian Arsitektur sama dengan `stack_items`, hex bagian UI sama dengan token style, semua kode fitur terpilih muncul), tombol Setujui PRD.
- Dependensi: S-21, S-23
- Referensi PRD: FR-25, FR-33 (butir 5)
- Kriteria selesai:
  - Proyek uji dengan gateway tiruan menghasilkan 15 bagian yang lolos pemeriksa; persetujuan mengubah status menjadi Disetujui dan membuka kartu "Buat PLAN".
  - Fitur Must tanpa kriteria penerimaan atau versi yang berbeda dari `stack_items` membuat bagian terkait dibuat ulang (tes unit).
- Estimasi: T

### S-25 - Revisi dokumen
- Status: menunggu
- Tujuan: dokumen dapat direvisi lewat instruksi atau per bagian tanpa merusak bagian lain.
- Deliverable: `POST /api/projects/:id/documents/:type/revise` (SSE), `DocEdits` (daftar `{old, new}`; `old` harus muncul tepat sekali), penerap edit dengan fallback membuat ulang bagian terkait, revisi per bagian (seleksi teks dan ikon "Revisi" pada heading, `ContextChip` "Bagian terpilih" di atas prompt box), status dokumen kembali ke Draf setelah revisi, pembatalan perubahan bila validasi gagal dua kali.
- Dependensi: S-24
- Referensi PRD: FR-26 (revisi)
- Kriteria selesai:
  - Instruksi "tambahkan bagian X di bagian 7" hanya mengubah bagian 7 (perbandingan teks bagian lain identik).
  - `old` yang tidak unik ditolak dan dokumen tidak berubah; revisi PRD yang sudah disetujui mengembalikan status ke Draf.
  - Tes unit penerap edit.
- Estimasi: S

### S-26 - Penanda perlu diperbarui
- Status: menunggu
- Tujuan: perubahan dokumen induk menandai dokumen turunan yang usang.
- Deliverable: `src/server/docs/stale.ts` (aturan: keputusan stack atau style menandai PRD; PRD menandai PLAN, DESIGN, PROMPTS, AGENTS; PLAN dan DESIGN menandai PROMPTS), pemanggilan di setiap titik perubahan dokumen, `StaleBanner` (alasan dengan waktu, tombol "Perbarui otomatis" dengan dialog konfirmasi dan "Abaikan"), aksi `refresh_document`, `POST .../ignore-stale`, lencana kuning pada tab.
- Dependensi: S-25
- Referensi PRD: FR-32, FR-26
- Kriteria selesai:
  - Dengan PLAN ada, merevisi PRD menampilkan lencana "Perlu diperbarui" di tab PLAN, DESIGN, dan PROMPTS dengan alasan "PRD diubah pada <waktu>"; dokumen yang belum dibuat tidak ditandai.
  - "Abaikan" menghapus penanda; "Perbarui otomatis" membuat ulang dokumen dari induk terbaru.
  - Tes unit propagasi stale untuk semua pasangan induk dan turunan.
- Estimasi: S

### S-27 - Pembuatan PLAN dan mode Markdown
- Status: menunggu
- Tujuan: PLAN terstruktur dihasilkan, divalidasi, dan ditampilkan sebagai markdown deterministik.
- Deliverable: pipeline Perencana (`PlanOutput`), validator kode (semua fitur Must tercakup, dependensi tanpa siklus, minimal satu kriteria selesai per langkah, 8-60 langkah, aplikasi tetap berjalan di tiap langkah), tabel `plan_steps` dan `plan_step_features`, penyaring ulang dengan daftar masalah (maksimal 2 kali), `render-plan.ts` (markdown dari data, kotak centang status), toggle segmen "Markdown | Graph | Task" (Graph dan Task menyusul), kartu "Buat PLAN" dan tombol Setujui, `GET /api/projects/:id/plan`.
- Dependensi: S-24, S-26
- Referensi PRD: FR-27 (pembuatan dan Markdown), FR-33 (butir 6)
- Kriteria selesai:
  - Plan dengan siklus dependensi atau fitur Must yang tidak tercakup ditolak dan dibuat ulang; unduhan `PLAN.md` identik dengan tampilan Markdown.
  - Persetujuan PLAN membuka kartu "Buat DESIGN.md"; perubahan PLAN memanggil propagasi stale.
  - Tes unit validator plan dan render markdown.
- Estimasi: T

### S-28 - Mode Task dan status langkah
- Status: menunggu
- Tujuan: tabel Task dengan status yang tersinkron ke semua mode.
- Deliverable: `PlanTaskTable` (ID, judul, dependensi, estimasi, referensi PRD, dropdown status menunggu, proses, selesai, filter status, bilah progres "N dari M selesai"), `PATCH /api/projects/:id/plan-steps/:code`, peringatan toast bila dependensi belum selesai, sinkronisasi status ke mode Markdown.
- Dependensi: S-27
- Referensi PRD: FR-27 (mode Task), FR-28
- Kriteria selesai:
  - Mengubah status di Task langsung terlihat di Markdown; mengubah langkah dengan dependensi belum selesai diizinkan dengan toast peringatan; kembali ke `menunggu` diizinkan.
  - Tabel dapat dioperasikan dengan keyboard dan tampil benar di 390px (gulir dalam kontainer).
- Estimasi: R

### S-29 - Mode Graph (mind map)
- Status: menunggu
- Tujuan: visual mind map empat level dari data plan.
- Deliverable: `PlanGraphView` (`@xyflow/react` dan `@dagrejs/dagre`, tata letak kiri ke kanan: node utama, task, fitur, deskripsi fitur), pan dan zoom, tombol Fit, lipat dan buka per node (default sampai level fitur), warna node task mengikuti status, laci rincian saat node diklik (tujuan, deliverable, kriteria, tautan bagian PRD), saklar "Tampilkan dependensi" (garis putus-putus), fokus keyboard (Enter melipat, Esc menutup laci), level deskripsi otomatis terlipat bila node lebih dari 300.
- Dependensi: S-27
- Referensi PRD: FR-27 (mode Graph), bagian 10.4, 10.6, NFR-01
- Kriteria selesai:
  - Graph menampilkan data yang sama dengan Task dan Markdown; perubahan status memperbarui warna node.
  - Plan 300 node tetap lancar (minimal 50 fps saat pan dan zoom) dan seluruh node dapat difokus dengan keyboard.
- Estimasi: S

### S-30 - Pembuatan DESIGN.md dan mode Markdown
- Status: menunggu
- Tujuan: DESIGN.md terstruktur dihasilkan dari token yang konsisten dengan style terpilih.
- Deliverable: pipeline Desainer untuk `DesignTokens` (zod) dan perbaikan otomatis (kontras, maksimal 2 kali), `render-design.ts` (tabel token dirender kode dari JSON yang sama), bagian naratif oleh AI (12 bagian: prinsip, warna dan aturan pewarnaan objek, tipografi, jarak dan grid, layout dan proporsi per halaman, radius dan bayangan, ikon, komponen, gerak, responsif, aksesibilitas, aturan wajib dan larangan untuk agent), kolom `documents.tokens_json`, aksi `generate_document` untuk `design`, toggle "Markdown | Visual" (Visual menyusul), tombol Setujui.
- Dependensi: S-27, S-21
- Referensi PRD: FR-29 (pembuatan dan Markdown), FR-33 (butir 7)
- Kriteria selesai:
  - Semua token pada JSON muncul di tabel markdown dengan nilai hex identik dan lolos kontras; 12 bagian lolos pemeriksa kelengkapan.
  - Persetujuan membuka kartu "Buat prompt"; perubahan DESIGN memanggil propagasi stale.
- Estimasi: S

### S-31 - Style guide visual dan UI kit
- Status: menunggu
- Tujuan: satu halaman visual untuk meninjau design system yang dihasilkan.
- Deliverable: `DesignVisualGuide` (swatch palet terang dan gelap dengan hex dan lencana kontras, contoh tipografi per skala, skala jarak, radius, bayangan, durasi gerak, kerangka proporsi layout per halaman, komponen UI kit: tombol semua varian dan state, input, checkbox, radio, dropdown, kartu, lencana, tabel, tab, dialog, toast), wadah terisolasi dengan variabel CSS dari token (tidak memengaruhi tema aplikasi), saklar terang/gelap khusus pratinjau, pemuatan font dari Google Fonts bila online (CSP hanya untuk wadah pratinjau) dengan fallback dan catatan offline.
- Dependensi: S-30
- Referensi PRD: FR-29 (mode Visual), bagian 10.4, NFR-02 (CSP)
- Kriteria selesai:
  - Merevisi token mengubah mode Markdown dan Visual dengan nilai hex identik; wadah pratinjau tidak mengubah tema aplikasi.
  - Offline: font cadangan dipakai dengan catatan tampil; tidak ada pelanggaran CSP di konsol.
- Estimasi: S

### S-32 - Prompt per step dan AGENTS.md
- Status: menunggu
- Tujuan: prompt siap-salin dihasilkan untuk Step 0 dan setiap langkah plan.
- Deliverable: pipeline Perencana untuk `PromptBlockOut` (format `Konteks`, `Tugas`, `Yang harus dibuat/diubah`, `Aturan`, `Selesai jika`, `Setelah selesai`; merujuk dokumen dan bagian relevan tanpa menyalin isinya), Step 0 (menyiapkan repo, memasang paket dengan versi tepat, menaruh PRD.md, PLAN.md, DESIGN.md, AGENTS.md, inisialisasi git), dokumen `agents` (`AGENTS.md`), aksi `generate_prompts`, `PromptBlock` (judul, penjelasan, blok kode dengan tombol Salin "Tersalin" 2 detik, tombol "Tandai selesai", lencana Belum, Berjalan, Selesai, Bermasalah), `POST .../prompts/:blockId/copied` (status langkah menunggu menjadi proses), `GET /api/projects/:id/prompts`, `PATCH .../prompts/:blockId`, `render-prompts.ts` untuk unduhan `PROMPTS.md`, aturan pemeriksa (butir 8 FR-33, perintah verifikasi harus ada di `package.json` rancangan).
- Dependensi: S-28, S-30
- Referensi PRD: FR-30, FR-28 (otomatis), FR-33 (butir 8)
- Kriteria selesai:
  - Plan 20 langkah menghasilkan 21 blok berurutan dengan semua label wajib dan panjang maksimal 6000 karakter; blok lebih panjang dibuat ulang.
  - Menyalin prompt Step 3 mengubah status S-03 menjadi `proses`; "Tandai selesai" mengubahnya menjadi `selesai`.
  - Unduhan `PROMPTS.md` identik dengan data blok; perubahan PLAN atau DESIGN menandai PROMPTS stale.
- Estimasi: T

### S-33 - Prompt perbaikan bercabang
- Status: menunggu
- Tujuan: laporan error menghasilkan prompt perbaikan yang menyabang di bawah blok yang dilaporkan.
- Deliverable: tombol "Ada masalah?" per blok dan `ContextChip` "Terkait: Step N - Judul" yang menempel di atas prompt box (dapat ditutup), peran Debugger (menerima prompt asli, rujukan PRD, rantai perbaikan sebelumnya, laporan baru dan lampiran sesuai kemampuan model; mengembalikan `FixResult`), blok `fix` dengan `parent_id` (rantai Step -> Perbaikan 1 -> Perbaikan 2), `FixBranch` (menjorok, garis cabang, ringkasan laporan yang dapat dilipat), `messages.context_prompt_id`, saran merevisi dokumen bila laporan menunjuk masalah di PLAN atau PRD.
- Dependensi: S-32, S-09
- Referensi PRD: FR-31
- Kriteria selesai:
  - Dua laporan berturut-turut pada Step 3 membentuk rantai Step 3 -> Perbaikan 1 -> Perbaikan 2; menutup chip mengembalikan prompt box normal.
  - Kirim tanpa teks dan tanpa lampiran dinonaktifkan; menandai selesai melipat cabang.
- Estimasi: S

### S-34 - Ekspor ZIP dan cadangan
- Status: menunggu
- Tujuan: paket dokumen dan seluruh data dapat diekspor dan dipulihkan dengan aman.
- Deliverable: `GET /api/projects/:id/export` (ZIP fflate: `PRD.md`, `PLAN.md`, `DESIGN.md`, `PROMPTS.md`, `AGENTS.md` yang ada; dialog peringatan bila ada dokumen stale), `GET /api/backup` (snapshot DB lewat backup API better-sqlite3, `uploads/`, `manifest.json` dengan `secretsIncluded: false`), `POST /api/restore` (validasi manifest dan versi skema, konfirmasi, cadangan otomatis ke `data/backups/pre-restore-<waktu>.zip`, penggantian atomik, rollback bila gagal), bagian Cadangan di Pengaturan, banner "Masukkan ulang API key" setelah pemulihan.
- Dependensi: S-32
- Referensi PRD: FR-39, FR-40
- Kriteria selesai:
  - ZIP ekspor berisi berkas yang identik dengan unduhan per tab; proyek tanpa dokumen: tombol Ekspor nonaktif.
  - Cadangan dari satu instalasi dipulihkan di instalasi lain: proyek dan lampiran muncul, login ulang diminta, API key kosong.
  - ZIP rusak ditolak tanpa perubahan data; kegagalan di tengah pemulihan mengembalikan data semula (tes integrasi).
- Estimasi: S

### S-35 - Polesan, aksesibilitas, dan dokumentasi
- Status: menunggu
- Tujuan: seluruh alur memenuhi aksesibilitas, responsif, dan keadaan UI dengan dokumentasi lengkap.
- Deliverable: audit keyboard dan fokus untuk dropdown, sidebar, checklist, wizard, panel dokumen, blok prompt, dan Graph; atribut ARIA dan `aria-live` sesuai bagian 10.6; keadaan memuat, kosong, dan error di semua komponen (bagian 10.4); pemeriksaan 360px sampai 1280px tanpa gulir samping; reduced motion; `README.md` (prasyarat, instalasi, menjalankan, Tailscale Serve dan larangan Funnel, reset password, cadangan, mulai otomatis, pemecahan masalah); `AGENTS.md` repo.
- Dependensi: S-34
- Referensi PRD: NFR-04, NFR-05, bagian 10.4 sampai 10.6, bagian 13
- Kriteria selesai:
  - Seluruh alur utama dapat diselesaikan hanya dengan keyboard; kontras memenuhi WCAG 2.2 AA.
  - Tidak ada gulir samping di 360px; animasi mati bila reduced motion aktif.
  - README dan AGENTS.md ada dan akurat (perintah di dalamnya dapat dijalankan).
- Estimasi: S

### S-36 - Pengujian menyeluruh dan pengerasan
- Status: menunggu
- Tujuan: seluruh skenario kritis teruji dan Definisi Selesai terpenuhi.
- Deliverable: skenario E2E-01 sampai E2E-09 (Playwright dengan gateway tiruan), fixture skenario lengkap pipeline (`tests/fixtures/`), ambang cakupan di `vitest.config.ts` (`src/server/**` 80%, modul logika murni 90%), tes keamanan (API key tidak bocor ke klien maupun log, pembatas login, Origin salah, `rehype-raw` tidak terpasang), pemeriksaan performa NFR-01 pada build produksi, daftar periksa bagian 15.
- Dependensi: S-35
- Referensi PRD: bagian 12, bagian 15, NFR-01, NFR-02
- Kriteria selesai:
  - `npm run test:e2e` lulus untuk E2E-01 sampai E2E-09; `npm test` memenuhi ambang cakupan.
  - Semua kotak pada Definisi Selesai (PRD bagian 15) dapat dicentang.
  - `npm run lint`, `typecheck`, dan `build` bersih tanpa peringatan.
- Estimasi: T

## Matriks Cakupan Persyaratan

| Persyaratan | Step |
|---|---|
| FR-01, FR-02, FR-03 | S-04 |
| FR-04, FR-05, FR-08 | S-06 |
| FR-06 | S-07 |
| FR-07, FR-37 | S-20 |
| FR-09, FR-10 | S-08, S-13 |
| FR-11 | S-09 |
| FR-12 | S-10 |
| FR-13, FR-14 | S-11 |
| FR-15 | S-03, S-05 |
| FR-16 | S-13, S-22 |
| FR-17 | S-12, S-13 |
| FR-18 | S-08, S-16 |
| FR-19 | S-15 |
| FR-20 | S-16 |
| FR-21 | S-17 |
| FR-22 | S-18 |
| FR-23 | S-19 |
| FR-24 | S-21 |
| FR-25 | S-21, S-24 |
| FR-26 | S-22, S-25 |
| FR-27 | S-27, S-28, S-29 |
| FR-28 | S-28, S-32 |
| FR-29 | S-30, S-31 |
| FR-30 | S-32 |
| FR-31 | S-33 |
| FR-32 | S-26 |
| FR-33 | S-23 |
| FR-34 | S-12 |
| FR-35, FR-36 | S-14, S-23 |
| FR-38 | S-09, S-14 |
| FR-39, FR-40 | S-34 |
| FR-41 | S-02 |
| NFR-01 sampai NFR-11 | S-01, S-02, S-04, S-29, S-35, S-36 |
