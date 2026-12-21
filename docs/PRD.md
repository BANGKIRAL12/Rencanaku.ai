# PRD - Rencanaku.ai
Versi: 1.0 | Tanggal: 19 Desember 2026 | Status: Disetujui

## 1. Ringkasan

Rencanaku.ai adalah aplikasi web lokal berbasis Next.js (fullstack) yang memandu satu orang atau tim kecil mengubah ide aplikasi menjadi paket siap-bangun: daftar fitur terpilih, stack yang versinya terverifikasi, style, `PRD.md`, `PLAN.md`, `DESIGN.md`, dan prompt berurutan untuk AI agent coding (OpenCode). Seluruh kemampuan AI berjalan lewat AI gateway pilihan pengguna (endpoint dan API key disimpan lewat Pengaturan). Data tersimpan di komputer pengguna (SQLite dan folder lampiran), browser hanya sebagai tampilan, akses dilindungi satu password bersama, dan dapat dibuka dari perangkat lain lewat Tailscale Serve.

Masalah yang diselesaikan: agent coding sering salah arah karena spesifikasi kabur, versi paket saling konflik, desain tidak konsisten, dan prompt terlalu besar atau tidak berurutan.

Tujuan terukur:
- G1. Dari satu deskripsi ide, pengguna memperoleh PRD.md, PLAN.md, DESIGN.md, dan prompt per step tanpa keluar dari aplikasi.
- G2. 100% dokumen yang ditampilkan lolos pemeriksa kelengkapan (tidak ada bagian kosong, terpotong, atau berisi placeholder).
- G3. 100% versi paket di stack terverifikasi ke registry pada hari stack disetujui.
- G4. Setiap error saat menjalankan prompt dapat dijawab dengan prompt perbaikan bercabang tanpa menulis ulang prompt dari nol.
- G5. Data proyek tidak keluar dari komputer kecuali isi yang sengaja dikirim ke gateway AI (dan kueri pencarian web bila diaktifkan).

## 2. Pengguna & Kasus Penggunaan

Persona:
- **P1 Pembangun mandiri**: vibe coder yang memakai agent OpenCode, butuh rancangan rapi sebelum menyerahkan tugas ke agent.
- **P2 Tim kecil (2-5 orang)**: berbagi satu instalasi dan satu password, bekerja bergantian pada proyek yang sama.

Kasus penggunaan:
- UC-01. Merancang aplikasi baru dari deskripsi, catatan markdown, dan screenshot.
- UC-02. Melanjutkan proyek lama dari daftar proyek di sidebar.
- UC-03. Merevisi PRD lalu memperbarui dokumen turunan (PLAN, DESIGN, prompt).
- UC-04. Menjalankan prompt step di agent, melaporkan error, lalu menerima prompt perbaikan bercabang.
- UC-05. Mengekspor paket dokumen ke repo target, atau mencadangkan seluruh data.

## 3. Ruang Lingkup

**Dalam lingkup v1.0** (semua persyaratan di bagian 4; Must dikerjakan lebih dulu, Should dan Could menyusul):
- Pipeline sembilan tahap: Analisis, Fitur, Stack, Verifikasi stack, Style, PRD, PLAN, DESIGN, Prompt.
- Pengaturan gateway, daftar model, kemampuan model, pencarian web opsional.
- Lampiran (gambar, rekaman layar menjadi frame, markdown, html, pdf, teks), voice-to-text.
- Penyimpanan lokal, ekspor ZIP, cadangan dan pemulihan.

**Di luar lingkup (agent dilarang mengerjakan):**
- Akun per anggota, peran, dan izin (hanya satu password bersama).
- Riwayat versi dokumen dan fitur batalkan revisi.
- Editor manual untuk dokumen (perubahan dokumen hanya lewat instruksi ke AI).
- Docker, hosting cloud, SaaS, pembayaran.
- Menulis atau menjalankan kode aplikasi target; menjalankan agent coding secara otomatis.
- Kolaborasi waktu nyata, komentar, notifikasi.
- Gateway yang tidak kompatibel dengan format OpenAI (`/models`, `/chat/completions`).
- PWA, mode offline penuh, UI selain Bahasa Indonesia.

**Rencana lanjutan:** riwayat versi, akun per anggota, Docker, editor dokumen manual, i18n, pratinjau mockup UI.

## 4. Persyaratan Fungsional

Format: ID, nama, prioritas, deskripsi, kriteria penerimaan (Given/When/Then), edge case dan error state. Istilah **gateway** berarti AI gateway pengguna; **model aktif** berarti model yang dipilih di dropdown.

### Grup A - Akses & Keamanan

#### FR-01 Pembuatan password pertama - Must
- Deskripsi: pada pemakaian pertama (tabel `auth` kosong) semua rute selain `/login` dialihkan ke `/login` dalam mode "Buat password". Password minimal 10 karakter, dengan kolom konfirmasi.
- Penerimaan:
  - Given belum ada password, When pengguna mengisi password valid dan konfirmasi sama, Then hash argon2id tersimpan, sesi dibuat, dan pengguna masuk ke `/`.
  - Given password sudah ada, When `POST /api/auth/setup` dipanggil, Then respons 409 `ALREADY_CONFIGURED`.
- Edge: dua tab mengirim setup bersamaan, insert dalam satu transaksi; yang kedua mendapat 409 dan tampilan beralih ke mode login. Password kurang dari 10 karakter atau konfirmasi berbeda menampilkan pesan di bawah kolom.

#### FR-02 Login, sesi, logout, ubah password - Must
- Deskripsi: login dengan password. Sesi berupa cookie `rencanaku_session` (iron-session, httpOnly, SameSite=Lax, `secure` otomatis bila permintaan HTTPS, umur 7 hari dan diperpanjang saat ada aktivitas). Pengaturan menyediakan "Ubah password" (butuh password lama). Pengguna dapat logout.
- Penerimaan:
  - Given password benar, When login, Then sesi dibuat dan pengguna diarahkan ke parameter `next` yang valid (hanya path internal) atau `/`.
  - Given 5 login gagal dalam 10 menit dari satu IP, When percobaan ke-6, Then 429 `RATE_LIMITED` dengan sisa waktu kunci (15 menit).
  - Given 10 login gagal total dalam 10 menit dari semua IP, Then login dikunci global 15 menit.
  - Given password diubah, Then `session_epoch` bertambah dan semua sesi lama tidak valid.
  - Given sesi tidak valid, When memanggil API apa pun selain auth, Then 401 `UNAUTHENTICATED` dan UI beralih ke `/login?next=...`.
- Edge: pesan gagal selalu generik ("Password salah"). IP diambil dari `x-forwarded-for` hanya bila permintaan datang dari loopback (proxy Tailscale Serve), selain itu dari koneksi langsung.

#### FR-03 Reset password lewat terminal - Must
- Deskripsi: perintah `npm run reset-password` meminta password baru dua kali (input tersembunyi), menulis hash baru, menaikkan `session_epoch`, dan mengosongkan `login_attempts`.
- Penerimaan: Given database ada, When perintah dijalankan dengan dua input sama dan valid, Then login dengan password baru berhasil dan sesi lama ditolak.
- Edge: database belum ada menampilkan "Belum ada data, jalankan aplikasi dulu"; input tidak sama atau kurang dari 10 karakter diminta ulang maksimal 3 kali.

### Grup B - Pengaturan & Model

#### FR-04 Pengaturan gateway dan API key terenkripsi - Must
- Deskripsi: halaman `/settings` bagian "Gateway": nama gateway (label), Base URL (contoh `https://host/v1`), API key (kolom password). API key dienkripsi AES-256-GCM dengan kunci turunan dari `APP_SECRET` (HKDF), disimpan sebagai `iv.tag.ciphertext` base64, dan tidak pernah dikirim ke browser (UI hanya menerima `hasApiKey` dan 4 karakter terakhir).
- Penerimaan:
  - Given Base URL valid (http atau https), When disimpan, Then tersimpan dan cache model dikosongkan.
  - Given kolom API key dikosongkan saat edit, Then key lama dipertahankan; tombol "Hapus key" menghapusnya.
- Edge: Base URL tanpa skema atau berisi spasi ditolak (422). Trailing slash dinormalkan. Base URL `localhost` diizinkan (untuk gateway lokal). API key tidak pernah muncul di log atau pesan error.

#### FR-05 Tes koneksi gateway - Must
- Deskripsi: tombol "Tes koneksi" memanggil `GET {base}/models` (timeout 10 detik). Tombol "Tes model" mengirim satu permintaan chat singkat (`max_tokens` 5) ke model aktif.
- Penerimaan: Given gateway benar, Then tampil "Terhubung, N model ditemukan". Given salah, Then pesan spesifik: URL tidak valid, host tidak terjangkau atau timeout, 401/403 (key salah), 404 (saran: tambahkan `/v1`), respons bukan JSON.
- Edge: gateway lambat (lebih dari 10 detik) menampilkan "Timeout"; tombol dinonaktifkan selama proses berjalan.

#### FR-06 Daftar model, pencarian, dan kemampuan model - Must
- Deskripsi: daftar model diambil dari `GET {base}/models` dan disimpan di `models_cache`. Kemampuan `image` dideteksi dari metadata bila ada (mis. `architecture.input_modalities` memuat `image`, atau `capabilities`/`modalities`), jika tidak ada dianggap teks saja. Di Pengaturan > Model, tiap model dapat diubah manual ("Mendukung gambar" on/off) dan diberi harga per 1 juta token (masuk dan keluar, opsional). Tombol "Muat ulang daftar".
- Penerimaan:
  - Given gateway mengembalikan 40 model, When halaman dibuka, Then 40 model tampil dengan pencarian cepat di Pengaturan.
  - Given pengguna menyalakan "Mendukung gambar" untuk model X, Then pilihan itu menang atas deteksi otomatis, bertahan saat daftar dimuat ulang, dan menu lampiran gambar aktif saat X dipilih.
- Edge: model yang hilang dari daftar tetap tersimpan sebagai "tidak tersedia" dan tidak bisa dipilih. Endpoint `/models` gagal: tampilkan daftar cache terakhir dengan peringatan. Model aktif terakhir disimpan di `settings.default_model_id`.

#### FR-07 Pengaturan pencarian web - Should
- Deskripsi: bagian "Pencarian web" di Pengaturan: saklar aktif, API key Tavily (terenkripsi seperti FR-04), tombol "Tes pencarian", dan pemberitahuan bahwa kueri pencarian dikirim ke Tavily. Antarmuka `SearchProvider` dibuat agar penyedia lain dapat ditambah kemudian; v1.0 hanya Tavily.
- Penerimaan: Given saklar mati atau key kosong, Then FR-37 tidak melakukan pencarian dan alur tetap berjalan.
- Edge: kegagalan pencarian tidak menggagalkan tahap AI (dilewati dengan catatan di log run).

#### FR-08 Pengaturan umum - Should
- Deskripsi: bahasa pengenalan suara (default `id-ID`), model transkripsi gateway (teks, contoh `whisper-1`, kosong berarti fitur FR-14 mati), jumlah frame video default (4-24, default 12), anggaran konteks input per panggilan (default 24000 token, 4000-200000), saklar "Tinjau dokumen otomatis" (default aktif), saklar "Tampilkan perkiraan biaya" (default mati), ubah password (FR-02), cadangan dan pemulihan (FR-40).
- Penerimaan: Given nilai di luar rentang, Then ditolak 422 dengan pesan rentang. Perubahan berlaku pada permintaan berikutnya tanpa muat ulang halaman.
- Edge: kolom model transkripsi kosong menonaktifkan FR-14 tanpa error. Menurunkan anggaran konteks di bawah 4000 ditolak. Saklar "Tinjau dokumen otomatis" yang dimatikan hanya melewati peran Peninjau; pemeriksa kelengkapan berbasis kode tetap selalu berjalan.

### Grup C - Beranda & Input

#### FR-09 Beranda dan prompt box - Must
- Deskripsi: halaman `/` berlatar polos. Sapaan "Mau bikin apa?" di atas prompt box (lebar maksimal 720px) di tengah halaman. Prompt box persegi panjang dengan radius 16px. Susunan: area teks di bagian atas; baris bawah berisi tombol plus (kiri), dropdown model (di sebelah plus), tombol mikrofon dan tombol kirim (kanan). Logo dan nama aplikasi di kiri atas, tombol garis tiga di kanan atas.
- Penerimaan:
  - Given teks tidak kosong atau ada lampiran, model dipilih, dan gateway terkonfigurasi, When menekan Enter (desktop) atau tombol kirim, Then proyek baru dibuat, pengguna dipindah ke `/project/:id`, dan analisis (FR-19) mulai mengalir.
  - Given gateway belum dikonfigurasi, Then banner "Atur gateway dulu" dengan tautan ke `/settings` tampil dan tombol kirim nonaktif.
- Edge: Shift+Enter membuat baris baru; di layar sentuh Enter selalu baris baru. Judul proyek dibuat otomatis (maksimal 6 kata) oleh AI secara asinkron, cadangan: 40 karakter pertama prompt. Teks maksimal 20.000 karakter. Area teks tumbuh sampai tinggi 40% viewport lalu menggulir.

#### FR-10 Dropdown model custom - Must
- Deskripsi: komponen combobox buatan sendiri (Radix popover dan cmdk), bukan elemen bawaan browser. Bagian atas popover berisi kolom cari. Setiap item menampilkan nama model, lencana "Gambar" bila mendukung, dan tanda centang pada model aktif.
- Penerimaan:
  - Given 200 model, When mengetik "gpt", Then daftar tersaring tanpa jeda terasa (di bawah 100 ms) dan item pertama tersorot.
  - Given popover terbuka, When menekan panah atas/bawah, Enter, atau Esc, Then navigasi, memilih, dan menutup berjalan; fokus kembali ke tombol pemicu.
- Edge: kondisi memuat (skeleton), kosong ("Model tidak ditemukan"), dan error (pesan dengan tombol "Coba lagi"). Lebar popover = maksimal(lebar pemicu, 320px) dan dibatasi viewport; tinggi maksimal 60% viewport.

#### FR-11 Lampiran dan ekstraksi - Must
- Deskripsi: tombol plus membuka menu: "Gambar atau screenshot", "Dokumen (md, txt, html, pdf, json, csv)", "Rekaman layar" (FR-12). Lampiran juga dapat ditambahkan lewat seret-lepas dan tempel gambar dari papan klip. Item gambar dan rekaman layar nonaktif bila model aktif tidak mendukung gambar (tooltip "Model ini hanya mendukung teks"). Batas: 20 MB per gambar, 25 MB per dokumen, 10 lampiran per pesan.
- Pemrosesan di server: gambar diperkecil (sisi terpanjang maksimal 1600px), dikonversi WebP kualitas 85, dan metadata EXIF dibuang (sharp); PDF diekstrak teksnya (unpdf); HTML dikonversi ke markdown tanpa skrip dan gaya (turndown); md, txt, json, csv dibaca sebagai teks UTF-8. Teks hasil ekstraksi maksimal 200.000 karakter (lebih dari itu dipotong dengan catatan "dipotong"). Lampiran tampil sebagai chip dengan pratinjau, status, ukuran, perkiraan token (FR-38), dan tombol hapus.
- Penerimaan:
  - Given model mendukung gambar, When mengunggah screenshot 8 MB, Then chip muncul dengan thumbnail, file tersimpan terkompresi (di `data/uploads/_draft/` selama draf, dipindah ke `data/uploads/<projectId>/` saat pesan dikirim), dan gambar dikirim ke model sebagai bagian gambar.
  - Given model teks saja dan ada gambar terlampir (karena model diganti), When menekan kirim, Then pengiriman diblok dengan pesan "Hapus gambar atau pilih model yang mendukung gambar".
- Edge: PDF tanpa teks (hasil pindai) ditolak dengan saran "Unggah halaman sebagai gambar". Berkas bukan UTF-8 ditolak dengan pesan encoding. Tipe di luar daftar ditolak 415. Teks lampiran dikirim ke model dalam pembungkus `<lampiran nama="...">...</lampiran>` dan diperlakukan sebagai data, bukan instruksi.

#### FR-12 Rekaman layar menjadi frame - Should
- Deskripsi: file video (mp4, webm, mov) diproses di browser: elemen video dan canvas mengambil N frame berjarak merata (default dari FR-08; dialog dapat mengubah 4-24), JPEG kualitas 0,8, sisi terpanjang maksimal 1280px. Hanya frame yang diunggah (video asli tidak disimpan). Setiap frame diberi label "frame i/N (mm:ss)" dan dikirim sebagai gambar.
- Penerimaan: Given video MP4 H.264 berdurasi 2 menit dan N=12, When diproses, Then 12 frame bertanda waktu muncul sebagai satu grup lampiran, dengan indikator progres dan tombol batal.
- Edge: codec tidak didukung browser menampilkan "Format video tidak didukung browser, gunakan MP4 (H.264) atau WebM". Model teks saja: item menu nonaktif (FR-11).

#### FR-13 Voice-to-text lewat browser - Must
- Deskripsi: tombol mikrofon menyalakan Web Speech API (`SpeechRecognition` atau `webkitSpeechRecognition`) dengan bahasa dari FR-08. Hasil sementara dan final disisipkan di posisi kursor area teks. Klik lagi untuk berhenti. Saat merekam, ikon berdenyut dengan warna aksen (statis bila reduced motion).
- Penerimaan: Given browser mendukung dan izin mikrofon diberikan, When pengguna bicara lalu klik berhenti, Then teks final tersisip tanpa menghapus teks yang sudah ada.
- Edge: izin ditolak menampilkan toast panduan mengaktifkan izin. Konteks tidak aman (HTTP selain localhost) atau API tidak ada: tombol beralih ke FR-14 bila model transkripsi diatur, jika tidak dinonaktifkan dengan tooltip ("Butuh HTTPS atau localhost" / "Browser tidak mendukung").

#### FR-14 Transkripsi lewat gateway - Should
- Deskripsi: cadangan FR-13. MediaRecorder merekam (webm/opus, maksimal 120 detik), mengunggah ke `POST /api/transcribe`, server meneruskan ke `POST {base}/audio/transcriptions` dengan model dari FR-08. Hasil teks disisipkan ke area teks.
- Penerimaan: Given model transkripsi diatur dan gateway mendukung, When pengguna merekam 10 detik, Then teks hasil tersisip dalam waktu wajar dan indikator "Mentranskripsi..." tampil.
- Edge: gateway 404/501 menampilkan toast "Gateway tidak mendukung transkripsi". Rekaman lebih dari 25 MB ditolak. Rekaman tidak disimpan di server setelah selesai.

### Grup D - Proyek & Ruang Kerja

#### FR-15 Sidebar proyek dan tema - Must
- Deskripsi: tombol garis tiga (kanan atas) membuka sidebar dari sisi kiri sebagai overlay dengan scrim. Isi: tombol "Proyek baru" (atas), daftar proyek dari yang terbaru diperbarui (judul, chip tahap, waktu relatif), menu per proyek (Ganti nama, Hapus dengan dialog konfirmasi), serta di bagian bawah: toggle tema terang/gelap dan tombol Pengaturan di sebelahnya. Tema disimpan di cookie `theme` dan dibaca server agar tidak berkedip; kunjungan pertama mengikuti preferensi sistem.
- Penerimaan:
  - Given 30 proyek, When sidebar dibuka, Then daftar tampil terurut `updated_at` menurun dan klik membuka `/project/:id` dengan sidebar menutup.
  - Given pengguna menekan Esc atau klik scrim, Then sidebar menutup dan fokus kembali ke tombol garis tiga.
- Edge: tanpa proyek tampil keadaan kosong "Belum ada proyek". Hapus proyek menghapus baris database dan folder lampirannya, dan bila proyek yang dihapus sedang dibuka pengguna diarahkan ke `/`. Menghapus proyek yang sedang menjalankan AI membatalkan run terlebih dahulu.

#### FR-16 Ruang kerja proyek dan indikator tahap - Must
- Deskripsi: `/project/:id` berisi header (logo, nama proyek yang dapat diganti, tombol garis tiga), indikator tahap, kolom chat, dan panel dokumen. Indikator tahap menampilkan sembilan langkah (Analisis, Fitur, Stack, Verifikasi, Style, PRD, PLAN, DESIGN, Prompt) dengan status selesai, sedang berjalan, atau terkunci; klik langkah selesai menggulir chat ke kartunya (tidak mengubah tahap). Sebelum tahap PRD, kolom chat berada di tengah (lebar maksimal 760px). Saat PRD mulai dibuat, chat bergeser ke kiri dan panel dokumen muncul di kanan (default 60% lebar, dapat digeser, minimal chat 360px dan panel 420px, lebar disimpan di localStorage). Di bawah 1024px panel menjadi lapisan layar penuh dengan tombol "Dokumen" dan "Kembali ke chat".
- Penerimaan: Given proyek di tahap PRD, When halaman dibuka, Then panel tampil di kanan dengan tab PRD aktif dan prompt box tetap menempel di dasar kolom chat.
- Edge: tab dokumen yang belum tersedia terkunci (ikon gembok) dengan tooltip syarat pembukaan. Chat menggulir otomatis ke pesan baru kecuali pengguna sedang menggulir ke atas (tombol "Ke bawah" muncul).

#### FR-17 Streaming, Stop, dan Coba lagi - Must
- Deskripsi: jawaban AI mengalir (streaming). Selama berjalan, tombol kirim berubah menjadi tombol "Stop". Stop membatalkan permintaan klien dan server membatalkan permintaan ke gateway; teks yang sudah diterima disimpan dengan penanda `interrupted`. Tombol "Coba lagi" muncul pada pesan error dan pada jawaban terakhir.
- Penerimaan:
  - Given jawaban sedang mengalir, When Stop ditekan, Then aliran berhenti dalam 1 detik dan pesan tersimpan dengan label "Dihentikan".
  - Given error gateway, When "Coba lagi" ditekan, Then langkah yang gagal dijalankan ulang dengan konteks yang sama.
- Edge: hanya satu run aktif per proyek; permintaan kedua mendapat 409 `RUN_IN_PROGRESS`. Koneksi klien putus tanpa Stop membatalkan run di server.

#### FR-18 Simpan otomatis - Must
- Deskripsi: draf prompt per proyek disimpan di localStorage (debounce 500 ms). Keadaan kartu interaktif (centang fitur, jawaban wizard, fitur tambahan, catatan) disimpan ke server lewat `PATCH /api/projects/:id/cards/:messageId/state` (debounce 600 ms) sehingga dapat dilanjutkan setelah refresh atau dari perangkat lain. Indikator kecil "Tersimpan" muncul di kartu.
- Penerimaan: Given 12 fitur dicentang dan halaman di-refresh, Then centang sama persis kembali.
- Edge: gagal menyimpan menampilkan "Belum tersimpan, mencoba lagi" dengan percobaan ulang otomatis hingga 3 kali.

### Grup E - Alur AI Bertahap

Mesin tahap proyek (`projects.stage`): `analisis` -> `fitur` -> `stack` -> `verifikasi` -> `style` -> `prd` -> `plan` -> `design` -> `prompts`. Perpindahan maju hanya terjadi lewat persetujuan eksplisit (tombol di kartu, tombol "Setujui" di panel dokumen, atau pesan yang diklasifikasi `proceed` oleh peran Router, FR-35). Tahap tidak dapat dilewati.

#### FR-19 Analisis dan saran (tahap Analisis) - Must
- Deskripsi: setelah prompt pertama dikirim, AI (peran Analis) membalas teks biasa berisi: pemahaman ide, perkiraan skala, celah yang belum ada, saran dan tips agar pengguna menimbang sebelum lanjut, serta daftar referensi bila pencarian web aktif (FR-37). Jawaban ditutup dengan ajakan membalas. Di bawah jawaban terakhir tampil tombol cadangan "Lanjut ke daftar fitur".
- Penerimaan:
  - Given prompt dan lampiran valid, When dikirim, Then jawaban teks mengalir tanpa kartu.
  - Given pengguna membalas (setuju, mengubah, atau menambah), Then Router mengklasifikasi `proceed`/`revise` dan tahap Fitur dimulai dengan balasan itu sebagai masukan; bila klasifikasi `discuss` (pertanyaan), AI menjawab dan tetap di tahap Analisis.
- Edge: ide terlalu kosong untuk dianalisis, AI mengajukan tepat satu pertanyaan penjelas. Gagal mengklasifikasi diperlakukan `discuss` (tombol cadangan tetap tersedia).

#### FR-20 Daftar fitur dan checklist (tahap Fitur) - Must
- Deskripsi: AI (peran Perencana Fitur) menghasilkan 20 sampai 150 fitur yang diambil dari deskripsi pengguna dan ditambah rekomendasi AI. Jumlah target mengikuti skala: Kecil 20-40, Sedang 40-90, Besar 90-150. Pembuatan dilakukan per kategori (maksimal 25 item per panggilan) lalu digabung dan dideduplikasi (nama ternormalisasi). Tiap fitur: kode `F-001` (diberikan kode, bukan AI), nama (maksimal 60 karakter), deskripsi (maksimal 200 karakter), tingkat `MVP` atau `Lanjutan`, usaha R/S/T, sumber (`user` atau `ai`), kategori. Kartu menampilkan: daftar dikelompokkan per kategori, tiap baris memiliki satu checkbox, kode, nama, deskripsi, lencana MVP atau Lanjutan, dan usaha; tombol pilih semua/kosongkan per kategori; penghitung "N dipilih"; di bawah daftar ada bagian "Fitur tambahan" (baris checkbox dengan input teks, tombol "Tambah baris"), lalu kolom "Catatan untuk AI" (mis. "No 7 ubah sedikit jadi begini"), lalu tombol "Kirim" di pojok kanan bawah kartu.
- Penerimaan:
  - Given kartu muncul, Then fitur MVP dan semua fitur sumber `user` tercentang, fitur Lanjutan tidak.
  - Given minimal satu fitur dicentang, When "Kirim" ditekan, Then pilihan, fitur tambahan, dan catatan tersimpan dan AI memproses (FR-21).
  - Given tidak ada fitur dicentang, Then tombol Kirim nonaktif dengan petunjuk.
- Edge: baris fitur tambahan kosong diabaikan; teks fitur tambahan maksimal 200 karakter. Prompt box tetap dapat dipakai; teks yang dikirim saat kartu belum disubmit diperlakukan sebagai instruksi, AI membuat kartu baru, dan kartu lama ditandai "Digantikan" (hanya baca). Kode fitur tidak pernah dipakai ulang walau fitur dihapus.

#### FR-21 Konfirmasi fitur final - Must
- Deskripsi: setelah kartu disubmit, AI menerapkan catatan (mengubah nama atau deskripsi fitur yang disebut, menambah fitur tambahan dengan kode baru berlanjut) lalu menampilkan kartu "Ringkasan fitur final" (daftar fitur terpilih per kategori, perubahan yang dilakukan) dengan tombol "Konfirmasi fitur" dan "Ubah lagi".
- Penerimaan: Given ringkasan tampil, When "Konfirmasi fitur" ditekan, Then fitur terkunci sebagai keputusan, tahap berpindah ke `stack`, dan wizard FR-22 dimulai. Given "Ubah lagi" atau pesan perubahan, Then ringkasan baru dibuat dan yang lama digantikan.
- Edge: catatan yang merujuk kode yang tidak ada (mis. `F-999`) membuat AI menanyakan klarifikasi, bukan menebak.

#### FR-22 Wizard pertanyaan stack (tahap Stack) - Must
- Deskripsi: AI (peran Arsitek) mengembalikan satu kartu berisi 4-8 pertanyaan relevan dengan fitur (mis. "Apa stack utama aplikasi?", "Stack frontend?", "Database?", "Autentikasi?", "Hosting dan anggaran?", "Bahasa?", "Agent coding?") dan melewati hal yang sudah diputuskan pengguna. Tiap pertanyaan: judul, penjelasan singkat, 2-5 pilihan (nilai, label, deskripsi, penanda rekomendasi), dan satu pilihan "Lainnya" dengan input teks. Wizard menampilkan satu pertanyaan sekali waktu: pilihan radio, penghitung "2 dari 6", tombol "Kembali", "Berikutnya" (nonaktif sampai ada jawaban), dan pada pertanyaan terakhir tombol "Kirim jawaban".
- Penerimaan:
  - Given pertanyaan ke-3 belum dijawab, Then "Berikutnya" nonaktif.
  - Given semua terjawab, When "Kirim jawaban" ditekan, Then jawaban disimpan di `decisions` dan tahap `verifikasi` berjalan.
- Edge: "Lainnya" dengan teks kosong tidak dihitung sebagai jawaban. Jawaban dapat diubah selama kartu belum dikirim; setelah dikirim kartu menjadi hanya baca.

#### FR-23 Verifikasi stack dan versi (tahap Verifikasi) - Must
- Deskripsi: dari jawaban, AI mengusulkan paket kandidat (lapisan, nama, ekosistem `npm`/`pypi`/`lain`, alasan). Server memverifikasi tiap paket ke registry: versi terbaru, status deprecated, tanggal rilis terakhir, `engines`, dan `peerDependencies`. Pemeriksaan kompatibilitas memakai `semver`: setiap peer dependency harus dipenuhi oleh versi paket lain dalam kandidat, dan `engines.node` semua paket harus dipenuhi versi runtime LTS yang dipilih (dari `nodejs.org/dist/index.json`). Konflik diselesaikan dengan mencoba versi sebelumnya paket terkait (maksimal 3 iterasi, maksimal 50 kombinasi); bila tetap konflik, hasil dikembalikan ke AI untuk mengusulkan pengganti. Paket deprecated ditolak; paket tanpa rilis lebih dari 12 bulan diberi peringatan. Teknologi di luar npm dan PyPI diverifikasi lewat pencarian web (FR-37) atau ditandai "tidak terverifikasi". Setelah semua cocok, AI menampilkan kartu konfirmasi: tabel (Lapisan, Pilihan, Versi, Alasan), versi runtime, package manager, daftar rute halaman, perintah instalasi dengan versi tepat (`npm install -E`), dan catatan kompatibilitas. Tombol "Setuju dan lanjut"; perubahan disampaikan lewat prompt box dan hanya paket yang berubah diverifikasi ulang.
- Penerimaan:
  - Given kandidat memuat paket A (peer `react ^19`) dan React 18, Then konflik terdeteksi dan solusi atau pengganti ditawarkan sebelum kartu konfirmasi tampil.
  - Given pengguna menyetujui, Then `stack_items` tersimpan dengan `verified_at` dan tahap berpindah ke `style`.
- Edge: registry tidak terjangkau: tampil "Registry tidak terjangkau" dengan opsi Coba lagi atau lanjut dengan penanda "tidak terverifikasi" (diberi label jelas di PRD). Nama paket yang tidak ada di registry ditolak dan dikembalikan ke AI.

#### FR-24 Pilihan style dan spesifikasi (tahap Style) - Must
- Deskripsi: AI (peran Desainer) menampilkan kartu 3-4 opsi style: nama, suasana, palet (primer, sekunder, latar, teks, aksen, beserta varian gelap), pasangan font, dan gaya layout atau navigasi satu baris, ditambah opsi "Deskripsikan sendiri" (textarea). Setelah dipilih, AI menghasilkan spesifikasi lengkap (token warna terang dan gelap, skala tipografi, radius, jarak, bayangan, gerak, daftar halaman dan layout tiap halaman, komponen utama, state) dengan tombol "Setuju dan lanjut". Kode memvalidasi kontras semua pasangan teks dan latar (WCAG, minimal 4,5:1 untuk teks normal); yang gagal dikembalikan ke AI untuk diperbaiki.
- Penerimaan: Given opsi dipilih, Then spesifikasi lengkap tampil dan semua pasangan warna lolos kontras. Given "Setuju dan lanjut", Then `decisions.style` tersimpan dan kartu ajakan PRD muncul.
- Edge: font di luar Google Fonts hanya diterima bila ada tumpukan font cadangan generik. Pilihan "Deskripsikan sendiri" dengan teks kosong tidak dapat dikirim.

#### FR-25 Kartu ajakan dan pembuatan PRD (tahap PRD) - Must
- Deskripsi: kartu "Siap membuat PRD" dengan tombol "Buat PRD". Prompt box tetap dapat dipakai untuk instruksi tambahan yang kompleks, disimpan sebagai `prd_extra_instructions` dan dibawa ke pembuatan. Saat tombol ditekan, panel dokumen terbuka, chat bergeser ke kiri, dan tab PRD menampilkan daftar bagian (15 bagian sesuai template) dengan status menunggu, menulis, memeriksa, selesai; teks tiap bagian muncul setelah bagian itu selesai. PRD yang dihasilkan memakai kode fitur `F-xxx` apa adanya sebagai ID persyaratan fungsional, ditambah `NFR-xx` dan `DM-xx`, dan hanya dari keputusan yang sudah disetujui; hal yang belum diputuskan menjadi asumsi tertulis di bagian Risiko, Asumsi.
- Penerimaan: Given semua keputusan tahap sebelumnya ada, When "Buat PRD" ditekan, Then 15 bagian dihasilkan dan lolos pemeriksa kelengkapan (FR-33) sebelum status berubah menjadi "Draf siap ditinjau".
- Edge: pembuatan gagal di tengah dapat dilanjutkan dari bagian yang belum selesai (tidak mengulang semua). Tombol "Setujui PRD" tersedia di toolbar setelah semua bagian lolos atau ditandai "Perlu ditinjau".

#### FR-26 Panel dokumen dan revisi - Must
- Deskripsi: panel kanan memiliki tab PRD, PLAN, DESIGN, PROMPTS; tab yang belum boleh dibuka terkunci sampai dokumen sebelumnya disetujui. Toolbar: lencana status (Draf, Disetujui, Perlu diperbarui), Unduh `.md`, Salin, dan Setujui. Penampil markdown mendukung tabel GFM, blok kode dengan tombol salin, jangkar heading, dan daftar isi yang dapat dilipat (bila lebih dari 5 heading); HTML mentah dalam markdown tidak dirender. Revisi dengan dua cara: (a) instruksi di prompt box, AI mengembalikan daftar edit `{old, new}` yang divalidasi (setiap `old` harus muncul tepat satu kali) lalu diterapkan, dan bila validasi gagal bagian terkait dibuat ulang; (b) revisi per bagian: pengguna menyeleksi teks atau menekan ikon "Revisi" pada heading, chip "Bagian terpilih: ..." menempel di atas prompt box, lalu instruksi hanya mengubah bagian itu.
- Penerimaan:
  - Given PRD disetujui, When direvisi, Then status kembali ke Draf dan dokumen turunan ditandai Perlu diperbarui (FR-32).
  - Given instruksi "tambahkan bagian X di bagian 7", Then hanya bagian 7 berubah dan bagian lain tidak berubah (diverifikasi dengan perbandingan teks).
- Edge: revisi yang gagal validasi dua kali menampilkan error dan dokumen tidak berubah. Tidak ada riwayat versi (di luar lingkup); pengguna disarankan membuat cadangan (FR-40) sebelum revisi besar.

#### FR-27 Pembuatan PLAN dan tiga mode tampilan (tahap PLAN) - Must
- Deskripsi: setelah PRD disetujui muncul kartu "Buat PLAN". AI (peran Perencana) menghasilkan langkah terstruktur dengan urutan: fondasi (scaffold, konfigurasi, struktur), data, irisan fitur vertikal terkecil yang berjalan, fitur berikutnya menurut prioritas, polesan, pengujian, dan operasional. Tiap langkah (`S-01`, `S-02`, ...): judul, tujuan, deliverable, dependensi, referensi PRD (kode `F-xxx` atau bagian), kriteria selesai yang dapat dicek, estimasi R/S/T, dan status. Kode memvalidasi: semua fitur Must muncul di minimal satu langkah; dependensi tidak membentuk siklus; setiap langkah memiliki minimal satu kriteria selesai; jumlah langkah 8-60; aplikasi tetap berjalan di akhir tiap langkah (dinyatakan di kriteria).
- Tampilan (toggle segmen "Markdown | Graph | Task"):
  - **Markdown**: `PLAN.md` dirender deterministik dari data terstruktur (bukan tulisan bebas AI), termasuk kotak centang status. Unduhan selalu berformat markdown ini.
  - **Graph (mind map)**: empat level kiri ke kanan: node utama (nama aplikasi), task (langkah plan), fitur yang dikerjakan di task itu, deskripsi fitur. Tata letak otomatis (dagre), pan dan zoom, tombol "Fit", ekspansi atau lipat per node (default sampai level fitur, deskripsi terlipat), warna node task mengikuti status, klik node membuka laci rincian (tujuan, deliverable, kriteria, tautan ke bagian PRD), saklar "Tampilkan dependensi" (garis putus-putus antar task). Node dapat difokus dengan keyboard; Enter melipat atau membuka.
  - **Task**: tabel berurutan seluruh langkah: ID, judul, dependensi, estimasi, referensi PRD, status; filter status; bilah progres "N dari M selesai".
- Penerimaan: Given plan dihasilkan, Then ketiga mode menampilkan data yang sama dan perubahan status di Task langsung terlihat di Graph dan Markdown.
- Edge: plan lebih dari 300 node pada Graph: level deskripsi dilipat otomatis. Plan yang gagal validasi dibuat ulang dengan daftar masalah (maksimal 2 kali), lalu ditandai Perlu ditinjau.

#### FR-28 Status task - Must
- Deskripsi: status tiap langkah: `menunggu`, `proses`, `selesai`. Dapat diubah manual lewat dropdown di mode Task. Otomatis: menekan "Salin" pada prompt sebuah langkah mengubah `menunggu` menjadi `proses`; tombol "Tandai selesai" pada blok prompt mengubah menjadi `selesai`. Blok perbaikan (FR-31) tidak mengubah status.
- Penerimaan: Given status `menunggu`, When pengguna menyalin prompt Step 3, Then status S-03 menjadi `proses` di semua mode.
- Edge: mengubah status langkah yang dependensinya belum selesai diizinkan dengan toast peringatan. Mengembalikan ke `menunggu` diizinkan.

#### FR-29 DESIGN.md dan dua mode tampilan (tahap DESIGN) - Must
- Deskripsi: setelah PLAN disetujui muncul kartu "Buat DESIGN.md". Alur: AI menghasilkan token desain terstruktur (JSON tervalidasi zod: warna terang dan gelap, font, skala tipografi, radius, jarak, bayangan, gerak, breakpoint, aturan komponen) dari keputusan style; tabel token pada markdown dirender oleh kode dari JSON yang sama (menjamin konsistensi), lalu AI menulis bagian naratif. Struktur `DESIGN.md`: 1 Prinsip desain, 2 Warna (token dan aturan pewarnaan objek), 3 Tipografi, 4 Jarak dan grid, 5 Layout dan proporsi (per halaman), 6 Radius, border, bayangan, 7 Ikon dan ilustrasi, 8 Komponen (varian dan state), 9 Animasi dan gerak, 10 Responsif, 11 Aksesibilitas, 12 Aturan wajib dan larangan untuk agent.
- Mode (toggle "Markdown | Visual"): **Markdown** menampilkan pratinjau dokumen yang akan dibaca agent. **Visual** menampilkan satu halaman Style Guide dan UI Kit: swatch palet terang dan gelap (nama peran, hex, lencana kontras), contoh tipografi per skala, batang skala jarak, contoh radius dan bayangan, daftar durasi gerak, kerangka proporsi layout per halaman, dan komponen (tombol semua varian dan state, input, checkbox, radio, dropdown, kartu, lencana, tabel, tab, dialog, toast) dirender dengan variabel CSS dari token di dalam wadah terisolasi (tidak memengaruhi tema aplikasi), dengan saklar terang/gelap khusus pratinjau.
- Penerimaan: Given token berubah lewat revisi, Then mode Markdown dan Visual sama-sama berubah dan nilai hex di keduanya identik.
- Edge: font pratinjau dimuat dari Google Fonts bila online (CSP mengizinkan hanya untuk wadah pratinjau), bila offline memakai tumpukan font cadangan dan menampilkan catatan. Token yang tidak lolos validasi zod atau kontras diperbaiki otomatis maksimal 2 kali.

#### FR-30 Prompt per step (tahap Prompts) - Must
- Deskripsi: setelah DESIGN disetujui muncul kartu "Buat prompt". Hasil: `Step 0` (menyiapkan repo: membuat proyek, memasang paket dengan versi tepat, menaruh `PRD.md`, `PLAN.md`, `DESIGN.md`, `AGENTS.md`, inisialisasi git) dan satu prompt untuk setiap langkah plan. Format blok (dibungkus code block): `Konteks` (baca PRD.md bagian x dan kode fitur, PLAN.md Step N, DESIGN.md bagian yang relevan untuk langkah UI; langkah sebelumnya sudah selesai), `Tugas`, `Yang harus dibuat/diubah`, `Aturan` (patuhi stack, versi, struktur folder PRD; tidak menambah dependensi tanpa bertanya; hanya lingkup step ini), `Selesai jika`, `Setelah selesai` (perintah build/test/lint konkret sesuai stack, ringkasan maksimal 5 baris, pesan commit). Prompt merujuk dokumen, tidak menyalin isinya. Tiap blok memiliki judul dan penjelasan singkat (1-2 kalimat), tombol "Salin" (umpan balik "Tersalin" 2 detik), tombol "Tandai selesai", lencana status (Belum, Berjalan, Selesai, Bermasalah), dan tombol "Ada masalah?" (FR-31). Bagian "File konteks agent" menampilkan `AGENTS.md` yang dihasilkan (aturan stack, konvensi, perintah) dengan tombol salin. Unduhan `PROMPTS.md` dirender dari data blok.
- Penerimaan: Given plan 20 langkah, Then terdapat 21 blok (Step 0 sampai Step 20) berurutan, masing-masing memuat semua label wajib; panjang blok maksimal 6000 karakter (lebih panjang dibuat ulang dengan instruksi meringkas).
- Edge: perintah verifikasi harus sesuai stack yang disetujui (mis. `npm run lint`, `npm run typecheck`, `npm test`); pemeriksa kelengkapan menolak perintah yang tidak ada di `package.json` rancangan.

#### FR-31 Prompt perbaikan bercabang - Must
- Deskripsi: tombol "Ada masalah?" di bawah blok prompt menempelkan chip konteks di atas area teks prompt box ("Terkait: Step 3 - Judul", dapat ditutup dengan tombol x). Pengguna menempel screenshot log, teks error, atau menjelaskan bug lalu mengirim. AI (peran Debugger) menerima prompt asli, rujukan PRD yang relevan, rantai perbaikan sebelumnya beserta laporannya, dan laporan baru, lalu mengembalikan penjelasan singkat penyebab yang mungkin dan satu prompt perbaikan (format sama dengan FR-30, fokus perubahan minimal, dengan perintah verifikasi). Prompt perbaikan disimpan sebagai blok `fix` dengan `parent_id` blok yang dilaporkan, ditampilkan menjorok di bawah induknya dengan garis cabang dan ringkasan laporan (dapat dilipat). Siklus berulang tanpa batas sampai pengguna menekan "Tandai selesai" pada step (cabang dilipat).
- Penerimaan:
  - Given blok Step 3 bermasalah, When pengguna melapor dua kali berturut-turut, Then terbentuk rantai Step 3 -> Perbaikan 1 -> Perbaikan 2, masing-masing cabang di bawah sebelumnya.
  - Given chip konteks ditutup, Then prompt box kembali normal.
- Edge: kirim tanpa teks dan tanpa lampiran dinonaktifkan. Lampiran gambar mengikuti kemampuan model (FR-11). Laporan yang menyiratkan masalah di plan atau PRD (bukan di kode) membuat AI menyarankan merevisi dokumen terkait, bukan sekadar membuat prompt perbaikan.

#### FR-32 Penanda perlu diperbarui - Must
- Deskripsi: bila dokumen induk berubah setelah dokumen turunan dibuat, turunan ditandai `stale` dengan alasan. Aturan: perubahan keputusan stack atau style menandai PRD; PRD menandai PLAN, DESIGN, PROMPTS, AGENTS; PLAN menandai PROMPTS; DESIGN menandai PROMPTS. UI: lencana kuning "Perlu diperbarui" pada tab, spanduk di dokumen dengan tombol "Perbarui otomatis" (membuat ulang dokumen dengan dialog konfirmasi) dan "Abaikan" (menghapus penanda).
- Penerimaan: Given PLAN ada, When PRD direvisi, Then tab PLAN, DESIGN, dan PROMPTS menampilkan lencana Perlu diperbarui dengan alasan "PRD diubah pada <waktu>".
- Edge: dokumen yang belum pernah dibuat tidak ditandai. Ekspor ZIP dengan dokumen stale menampilkan peringatan (FR-39).

### Grup F - Infrastruktur AI

#### FR-33 Pembuatan dokumen per bagian dan pemeriksa kelengkapan - Must
- Deskripsi: dokumen panjang (PRD, DESIGN, PROMPTS) dibuat per bagian atau per blok, bukan sekali panggil, lalu digabung. Bila gateway melaporkan `finish_reason` = `length`, server melanjutkan ("lanjutkan tepat dari kalimat terakhir") maksimal 3 kali. Setelah semua bagian selesai, pemeriksa kelengkapan berbasis kode memeriksa:
  1. Semua heading wajib ada dan berurutan.
  2. Tiap bagian melebihi panjang minimum (default 120 karakter; bagian ringkas ditetapkan per template).
  3. Tidak ada penanda placeholder: `TBD`, `TODO`, `[isi`, `lorem`, `<placeholder>`, "nanti diputuskan", baris berakhir `...`.
  4. Pagar kode seimbang dan tabel markdown memiliki jumlah kolom konsisten.
  5. PRD: setiap fitur Must terpilih memiliki bagian persyaratan dengan minimal satu kriteria Given/When/Then; versi paket di bagian Arsitektur sama persis dengan `stack_items`; nilai hex di bagian UI sama dengan token style; setiap kode `F-xxx` terpilih muncul.
  6. PLAN: aturan validasi FR-27.
  7. DESIGN: semua token pada JSON muncul di tabel markdown dan lolos kontras.
  8. PROMPTS: jumlah blok sama dengan langkah plan ditambah Step 0, semua label wajib ada, panjang maksimal 6000 karakter.
- Kebijakan gagal: bagian yang tidak lolos dibuat ulang hanya untuk bagian itu, dengan daftar masalah sebagai umpan balik, maksimal 2 kali. Bila tetap gagal, bagian ditandai "Perlu ditinjau" dengan laporan masalah dan pengguna tetap dapat melanjutkan atau meminta revisi.
- Penerimaan: Given model menghasilkan bagian 8 yang terpotong, Then bagian itu dilanjutkan otomatis sampai kalimat selesai dan tidak muncul di dokumen akhir dalam keadaan terpotong.
- Edge: bila peran Peninjau aktif (FR-08, FR-35), satu putaran tinjauan tambahan dijalankan setelah pemeriksa berbasis kode lolos; masalah yang dilaporkan memicu satu kali pembuatan ulang bagian terkait.

#### FR-34 Output terstruktur tervalidasi dan ID fitur konsisten - Must
- Deskripsi: semua keluaran AI yang menjadi kartu atau data (daftar fitur, pertanyaan stack, kandidat paket, opsi style, token desain, langkah plan, blok prompt, klasifikasi Router, daftar edit) didefinisikan dengan skema zod (lihat bagian 9.3) dan divalidasi. Strategi pemanggilan: pertama memakai mode keluaran terstruktur bawaan gateway bila didukung; bila gagal, status `structured_output` gateway disimpan sebagai `prompted` dan seterusnya memakai instruksi "keluarkan hanya JSON", ekstraksi JSON seimbang pertama (membuang pagar kode), validasi zod, dan maksimal 2 percobaan perbaikan dengan pesan galat zod sebagai umpan balik. ID fitur (`F-001`...) diberikan oleh kode secara berurutan per proyek, stabil lintas revisi, dan tidak pernah dipakai ulang.
- Penerimaan: Given model membalas JSON berpagar kode dengan satu field hilang, Then percobaan perbaikan dilakukan otomatis dan kartu tampil benar; Given 3 kegagalan berturut-turut, Then kartu error "Gagal memproses jawaban AI" dengan tombol Coba lagi (UI tidak rusak).
- Edge: JSON valid tetapi melanggar batas (mis. 12 fitur padahal minimal 20) diperlakukan gagal validasi dan diperbaiki sama.

#### FR-35 Peran AI terpisah - Should
- Deskripsi: satu model (model aktif) menjalankan beberapa peran dengan instruksi sistem berbeda, masing-masing berupa modul di `src/server/ai/roles/`: Router (klasifikasi `proceed`/`discuss`/`revise`), Analis, Perencana Fitur, Arsitek, Desainer, Penulis PRD, Perencana, Debugger, dan Peninjau (menilai dokumen terhadap keputusan yang disetujui dan mengembalikan daftar masalah). Tiap peran hanya menerima konteks yang diperlukan (FR-36). Peran tidak memiliki alat atau efek samping; semuanya hanya menghasilkan teks atau JSON.
- Penerimaan: Given pesan "oke lanjut", When Router dipanggil, Then hasil `proceed` dengan keyakinan; pesan "kenapa tidak pakai Prisma?" menghasilkan `discuss`.
- Edge: panggilan Router memakai batas keluaran kecil (maksimal 100 token) agar murah.

#### FR-36 Ringkasan konteks per tahap - Must
- Deskripsi: tiap panggilan AI menyusun konteks dari: instruksi peran, keputusan terkunci (`decisions` dan fitur final dalam bentuk ringkas), dokumen induk yang relevan (PLAN memakai PRD; prompt hanya memakai bagian PRD yang dirujuk `prd_refs` langkah itu ditambah PLAN dan ringkasan DESIGN), 10 pesan terakhir, dan ringkasan percakapan lama. Teks mentah lampiran hanya dikirim pada pesan tempat lampiran itu dikirim dan pada tahap Analisis dan Fitur; setelahnya diganti `attachments.summary` yang dibuat sekali. Bila perkiraan token (FR-38) melebihi anggaran konteks (FR-08), pesan tertua diringkas (peran Peringkas) sampai muat.
- Penerimaan: Given percakapan 200 pesan, When panggilan baru dibuat, Then total token input perkiraan tidak melebihi anggaran dan keputusan terkunci tetap utuh.
- Edge: bila dokumen induk saja melebihi anggaran, pembuatan dibagi per bagian (FR-33) dengan hanya heading dokumen induk dan bagian relevan disertakan.

#### FR-37 Pencarian web referensi - Should
- Deskripsi: bila FR-07 aktif, server membuat 1-3 kueri singkat (panggilan murah) lalu memanggil Tavily dan menyisipkan maksimal 5 hasil per kueri (judul, URL, cuplikan) sebagai blok `<referensi>` di konteks tahap Analisis, Style, dan Verifikasi (teknologi non-registry). Hasil dicantumkan sebagai daftar referensi di akhir jawaban AI.
- Penerimaan: Given pencarian aktif, When tahap Analisis berjalan, Then jawaban memuat bagian "Referensi" berisi URL yang benar-benar dikembalikan penyedia (tidak ada URL karangan AI yang tidak ada di hasil).
- Edge: URL di jawaban AI yang tidak ada di hasil pencarian dibuang oleh kode sebelum disimpan.

#### FR-38 Penghitung token dan perkiraan biaya - Could
- Deskripsi: perkiraan token (gpt-tokenizer, diberi label "perkiraan" karena model non-OpenAI berbeda) ditampilkan pada chip lampiran dan pada kolom teks (muncul setelah lebih dari 500 token). Tiap run dicatat di `ai_runs` (token masuk dan keluar dari `usage` gateway bila ada, jika tidak perkiraan). Header proyek menampilkan total token proyek; bila "Tampilkan perkiraan biaya" aktif dan model memiliki harga (FR-06), tampil perkiraan biaya.
- Penerimaan: Given model berharga 1 USD per juta token masuk dan 3 per juta token keluar, Then biaya proyek dihitung dari total token tiap arah dan ditampilkan dengan 4 angka penting.
- Edge: model tanpa harga: tampil token saja. Gateway tanpa `usage`: label "perkiraan".

### Grup G - Data & Operasional

#### FR-39 Ekspor ZIP - Must
- Deskripsi: tombol "Ekspor" di header proyek mengunduh `<slug>-rencanaku-YYYYMMDD.zip` (fflate) berisi `PRD.md`, `PLAN.md`, `DESIGN.md`, `PROMPTS.md`, dan `AGENTS.md` (hanya yang sudah ada).
- Penerimaan: Given semua dokumen ada, Then ZIP berisi lima berkas yang isinya identik dengan unduhan per tab. Given ada dokumen stale, Then dialog peringatan menawarkan "Perbarui dulu" atau "Ekspor tetap".
- Edge: proyek belum memiliki dokumen: tombol nonaktif dengan tooltip.

#### FR-40 Cadangan dan pemulihan - Should
- Deskripsi: Pengaturan > Cadangan: "Unduh cadangan" membuat ZIP berisi snapshot database konsisten (backup API better-sqlite3), seluruh `data/uploads/`, dan `manifest.json` (versi aplikasi, versi skema, waktu, `secretsIncluded: false`). Rahasia (`APP_SECRET`, API key) tidak masuk cadangan. "Pulihkan" menerima ZIP, memvalidasi manifest dan versi skema (tidak boleh lebih baru dari aplikasi), meminta konfirmasi (menimpa semua data), membuat cadangan otomatis ke `data/backups/pre-restore-<waktu>.zip`, lalu mengganti database dan lampiran secara atomik (koneksi ditutup lalu dibuka kembali).
- Penerimaan: Given cadangan dari komputer A dipulihkan di komputer B, Then proyek, dokumen, dan lampiran muncul, pengguna diminta login ulang (password dari cadangan), dan API key gateway kosong dengan banner "Masukkan ulang API key".
- Edge: ZIP rusak atau bukan cadangan Rencanaku ditolak sebelum ada perubahan apa pun. Gagal di tengah pemulihan mengembalikan data semula dari cadangan otomatis.

#### FR-41 Jalankan dengan satu perintah - Must
- Deskripsi: `npm run app` (alias `npm start`) menjalankan `scripts/run.mjs`: memeriksa Node (sesuai `engines`), membuat `DATA_DIR` dan berkas rahasia `data/.secret` (32 byte acak, izin 600) bila belum ada, menjalankan migrasi database, melakukan `next build` bila `.next` belum ada atau flag `--rebuild` diberikan, lalu menjalankan server di `APP_HOST` (default `127.0.0.1`) dan `APP_PORT` (default `3000`) serta mencetak URL dan petunjuk Tailscale Serve.
- Penerimaan: Given repo baru setelah `npm ci`, When `npm run app` dijalankan, Then aplikasi dapat dibuka di `http://127.0.0.1:3000` tanpa langkah manual lain.
- Edge: port terpakai mencetak "Port 3000 dipakai, gunakan APP_PORT=xxxx". Versi Node terlalu rendah mencetak versi yang dibutuhkan lalu keluar dengan kode 1. Skrip berjalan di Windows, macOS, dan Linux (tanpa bash).

## 5. Alur Pengguna

**5.1 Pemakaian pertama**
1. Jalankan `npm run app`, buka alamat yang dicetak.
2. Buat password (FR-01).
3. Buka Pengaturan, isi Base URL dan API key, tekan Tes koneksi (FR-04, FR-05).
4. Periksa daftar model dan kemampuan gambar (FR-06), kembali ke beranda.

**5.2 Alur utama perancangan**
1. Di beranda, tulis deskripsi ide, lampirkan screenshot atau catatan, pilih model, kirim (FR-09, FR-11).
2. Baca analisis dan saran AI, balas dengan keputusan atau ubahan (FR-19).
3. Pada kartu fitur, centang fitur, isi fitur tambahan dan catatan, kirim (FR-20).
4. Tinjau ringkasan fitur final, konfirmasi (FR-21).
5. Jawab wizard pertanyaan stack satu per satu, kirim jawaban (FR-22).
6. Tinjau tabel stack berversi terverifikasi, setuju atau minta perubahan (FR-23).
7. Pilih style atau deskripsikan sendiri, tinjau spesifikasi, setuju (FR-24).
8. Tekan "Buat PRD", baca di panel kanan, revisi bila perlu, Setujui (FR-25, FR-26).
9. Tekan "Buat PLAN", lihat dalam mode Markdown, Graph, atau Task, Setujui (FR-27).
10. Tekan "Buat DESIGN.md", tinjau mode Markdown dan Visual, Setujui (FR-29).
11. Tekan "Buat prompt", salin Step 0 dan ikuti urutan (FR-30).
12. Ekspor ZIP dan taruh dokumen di repo target (FR-39).

**5.3 Menjalankan prompt dan memperbaiki error**
1. Salin prompt Step N, tempel ke OpenCode; status Step N menjadi `proses` (FR-28).
2. Bila berhasil dan diuji, tekan "Tandai selesai", lanjut Step N+1.
3. Bila error: tekan "Ada masalah?", tempel log atau screenshot, kirim (FR-31).
4. Salin prompt perbaikan dari blok cabang, jalankan; ulangi langkah 3 bila masih error.
5. Setelah berhasil, tekan "Tandai selesai" pada Step N.

**5.4 Merevisi dokumen**
1. Instruksi lewat prompt box atau seleksi teks (FR-26).
2. Dokumen induk berubah menjadi Draf; turunan ditandai Perlu diperbarui (FR-32).
3. Setujui ulang, lalu "Perbarui otomatis" pada dokumen turunan.

**5.5 Diagram tahap**

```mermaid
flowchart LR
  A[Analisis] --> B[Fitur] --> C[Stack] --> D[Verifikasi] --> E[Style] --> F[PRD] --> G[PLAN] --> H[DESIGN] --> I[Prompts]
  I -. laporan error .-> J[Prompt perbaikan bercabang]
  J -. selesai .-> I
```

## 6. Arsitektur & Stack

### 6.1 Stack (versi dipasang persis dengan `npm install -E`)

| # | Lapisan | Teknologi | Versi (pin) | Alasan |
|---|---|---|---|---|
| 1 | Runtime | Node.js LTS | 22.x (`engines`: `>=22.0.0 <25`) | Disesuaikan dengan runtime lingkungan (v22.24.0); memenuhi syarat minimum semua paket |
| 2 | Package manager | npm | bawaan Node 22 (10.x) | Pilihan pengguna |
| 3 | Framework | Next.js (App Router) | 16.5.3 | Frontend dan API dalam satu proyek |
| 4 | UI | react, react-dom | 19.3.1 (keduanya sama persis) | Pasangan Next.js 16 |
| 5 | Bahasa | TypeScript | 6.0.3 | Versi 7 belum didukung konfigurasi lint Next |
| 6 | Styling | tailwindcss, @tailwindcss/postcss | 4.3.5 | Token desain dan tema terang/gelap |
| 7 | Komponen | radix-ui, cmdk | 1.9.0, 1.1.1 | Dropdown custom dengan pencarian dan keyboard |
| 8 | Ikon | lucide-react | 1.94.0 | Ringan, konsisten |
| 9 | Font | geist | 1.10.0 | Font Geist dan Geist Mono lokal tanpa unduhan saat build |
| 10 | Database | better-sqlite3 | 13.2.0 | Satu berkas SQLite |
| 11 | ORM | drizzle-orm, drizzle-kit | 0.45.4, 0.31.11 | Skema dan migrasi bertipe |
| 12 | Login | iron-session, @node-rs/argon2 | 9.1.1, 2.2.2 | Cookie sesi terenkripsi, hash password |
| 13 | AI | ai, @ai-sdk/openai-compatible, @ai-sdk/react | 7.1.10, 3.0.107, 4.0.206 | Gateway kompatibel OpenAI dengan streaming |
| 14 | Validasi | zod | 4.6.7 | Skema keluaran AI dan input API |
| 15 | Mind map | @xyflow/react, @dagrejs/dagre | 13.1.0, 3.1.5 | Node interaktif dengan tata letak otomatis |
| 16 | Markdown | react-markdown, remark-gfm | 10.1.0, 4.0.1 | Penampil dokumen dan tabel |
| 17 | Lampiran | unpdf, sharp, turndown | 3.1.0, 0.35.6, 7.2.5 | Teks PDF, kompresi gambar, HTML ke markdown |
| 18 | ZIP | fflate | 0.8.4 | Ekspor dan cadangan |
| 19 | Token | gpt-tokenizer | 4.1.2 | Perkiraan token |
| 20 | Versi paket | semver | 7.8.6 | Pemeriksaan peer dependency dan engines |
| 21 | Testing | vitest, @playwright/test | 5.1.2, 1.66.0 | Unit, integrasi, e2e |
| 22 | Lint | eslint, eslint-config-next | 9.39.5, 16.5.3 | ESLint 10 belum didukung plugin bawaan config |
| 23 | Tipe | @types/node 24.19.5, @types/react 19.3.4, @types/react-dom 19.3.0, @types/better-sqlite3 9.6.0, @types/semver 7.8.0, @types/turndown 5.0.6 | (devDependencies) | Tipe untuk paket tanpa tipe bawaan |
| 24 | Akses jarak jauh | Tailscale Serve | terpasang di komputer | HTTPS privat, mikrofon dapat dipakai |

Tanpa paket tambahan: enkripsi memakai `node:crypto`, UUID memakai `crypto.randomUUID()`, frame video memakai canvas browser, suara memakai Web Speech API, pencarian web memakai `fetch` ke REST Tavily, tema memakai kode sendiri (cookie dan atribut `data-theme`).

Perintah instalasi (dijalankan di Step 0 dan Step scaffold):

```bash
npm install -E next@16.5.3 react@19.3.1 react-dom@19.3.1 radix-ui@1.9.0 cmdk@1.1.1 lucide-react@1.94.0 geist@1.10.0 better-sqlite3@13.2.0 drizzle-orm@0.45.4 iron-session@9.1.1 @node-rs/argon2@2.2.2 ai@7.1.10 @ai-sdk/openai-compatible@3.0.107 @ai-sdk/react@4.0.206 zod@4.6.7 @xyflow/react@13.1.0 @dagrejs/dagre@3.1.5 react-markdown@10.1.0 remark-gfm@4.0.1 unpdf@3.1.0 sharp@0.35.6 turndown@7.2.5 fflate@0.8.4 gpt-tokenizer@4.1.2 semver@7.8.6
npm install -E -D typescript@6.0.3 tailwindcss@4.3.5 @tailwindcss/postcss@4.3.5 drizzle-kit@0.31.11 vitest@5.1.2 @playwright/test@1.66.0 eslint@9.39.5 eslint-config-next@16.5.3 @types/node@24.19.5 @types/react@19.3.4 @types/react-dom@19.3.0 @types/better-sqlite3@9.6.0 @types/semver@7.8.0 @types/turndown@5.0.6
```

### 6.2 Catatan kompatibilitas
- Node 22 (`>=22.0.0 <25`) memenuhi `engines` iron-session, vitest, ai, dan better-sqlite3 (semuanya meminta Node 22 ke atas). Sesuaikan versi `@types/node` ke mayor yang sama dengan runtime (`22.x` untuk Node 22) saat instalasi.
- TypeScript harus 6.0.x (bukan 7.x) karena `typescript-eslint` yang dipakai `eslint-config-next@16.5.3` mensyaratkan versi di bawah 6.1.0. ESLint harus 9.x karena plugin bawaan `eslint-config-next` belum mendukung ESLint 10.
- `react` dan `react-dom` harus identik (19.3.1). `@ai-sdk/react` mensyaratkan React 19.2.1 atau lebih baru.
- Tailwind 4 memakai konfigurasi berbasis CSS (`@import "tailwindcss";` di `src/app/globals.css`), tanpa `tailwind.config.js`; `postcss.config.mjs` hanya berisi plugin `@tailwindcss/postcss`.
- Paket native (`better-sqlite3`, `sharp`, `@node-rs/argon2`) harus ada di `serverExternalPackages` pada `next.config.ts`. Dengan npm 11 skrip instalasi berjalan normal; bila npm di-upgrade ke versi 12, skrip instalasi diblokir secara default sehingga `better-sqlite3` dan `sharp` harus diizinkan lewat `npm approve-scripts`.
- Dilarang memakai `--force` atau `--legacy-peer-deps`; `npm install` harus bersih dari `ERESOLVE`.
- Nama dan bentuk API paket yang cepat berubah (`ai`, `@ai-sdk/react`, `@xyflow/react`, `drizzle-orm`, `iron-session`, Next.js 16) harus diperiksa pada dokumentasi atau tipe versi terpasang sebelum menulis kode; jangan menulis dari ingatan.
- Fitur Next.js 16 untuk penjaga akses (middleware atau proxy) dipilih sesuai dokumentasi 16.5.3, dan otorisasi tetap ditegakkan juga di setiap route handler lewat `requireSession()` (pertahanan berlapis).

### 6.3 Diagram komponen

```mermaid
flowchart TB
  subgraph Browser
    UI[Next.js UI: prompt box, chat, kartu, panel dokumen]
    SR[Web Speech API]
    VF[Ekstraksi frame video: video + canvas]
  end
  subgraph Server[Server Next.js di komputer pengguna]
    API[Route handlers /api/*]
    AUTH[Auth: iron-session + argon2id]
    PIPE[Pipeline tahap + peran AI]
    VAL[Validator: zod + pemeriksa kelengkapan]
    FILES[Pemroses lampiran: sharp, unpdf, turndown]
    REG[Verifikator paket: npm/PyPI/semver]
    DB[(SQLite via Drizzle)]
    FS[(data/uploads)]
  end
  GW[(AI gateway pengguna)]
  NPM[(registry npm / PyPI / nodejs.org)]
  TAV[(Tavily, opsional)]
  UI --> API
  SR --> UI
  VF --> UI
  API --> AUTH
  API --> PIPE
  PIPE --> VAL
  PIPE --> GW
  PIPE --> TAV
  API --> FILES --> FS
  PIPE --> REG --> NPM
  API --> DB
```

## 7. Struktur Proyek & Konvensi

### 7.1 Pohon folder

```
rencanaku/
├─ AGENTS.md
├─ README.md
├─ package.json                 # engines, scripts, versi dipin
├─ tsconfig.json
├─ next.config.ts
├─ postcss.config.mjs
├─ drizzle.config.ts
├─ eslint.config.mjs
├─ vitest.config.ts
├─ playwright.config.ts
├─ docs/                        # PRD.md, PLAN.md, DESIGN.md, PROMPTS.md
├─ drizzle/                     # migrasi SQL hasil drizzle-kit
├─ scripts/
│  ├─ run.mjs                   # npm run app (FR-41)
│  ├─ migrate.mjs               # menjalankan migrasi
│  ├─ reset-password.mjs        # FR-03
│  └─ mock-gateway.mjs          # gateway tiruan untuk tes dan e2e
├─ data/                        # diabaikan git: rencanaku.db, uploads/, backups/, .secret
├─ src/
│  ├─ app/
│  │  ├─ layout.tsx
│  │  ├─ globals.css            # @import "tailwindcss", token CSS, varian dark
│  │  ├─ page.tsx               # beranda
│  │  ├─ login/page.tsx
│  │  ├─ settings/page.tsx
│  │  ├─ project/[id]/page.tsx
│  │  └─ api/**/route.ts        # semua endpoint (bagian 9)
│  ├─ components/
│  │  ├─ ui/                    # tombol, input, dialog, toast, tabs, badge
│  │  ├─ prompt-box/            # PromptBox, ModelCombobox, AttachMenu, MicButton, ContextChip
│  │  ├─ chat/                  # ChatThread, MessageView, StageIndicator
│  │  ├─ cards/                 # FeatureChecklistCard, StackWizardCard, StackConfirmCard, StyleOptionsCard, CtaCard
│  │  ├─ docs/                  # DocPanel, MarkdownView, StaleBanner
│  │  ├─ plan/                  # PlanGraphView, PlanTaskTable
│  │  ├─ design/                # DesignVisualGuide
│  │  ├─ prompts/               # PromptBlock, FixBranch
│  │  └─ sidebar/               # Sidebar, ProjectList
│  ├─ server/                   # kode server saja (tidak boleh diimpor komponen klien)
│  │  ├─ db/                    # client.ts, schema.ts
│  │  ├─ auth/                  # session.ts, password.ts, rate-limit.ts, crypto.ts
│  │  ├─ ai/
│  │  │  ├─ gateway.ts          # klien OpenAI-compatible, deteksi mode terstruktur
│  │  │  ├─ roles/              # router.ts, analis.ts, fitur.ts, arsitek.ts, desainer.ts, prd.ts, perencana.ts, debugger.ts, peninjau.ts, peringkas.ts
│  │  │  ├─ pipeline/           # satu modul per tahap + state machine
│  │  │  ├─ schemas.ts          # semua skema zod keluaran AI
│  │  │  ├─ context.ts          # penyusun konteks + anggaran token
│  │  │  └─ completeness.ts     # pemeriksa kelengkapan (FR-33)
│  │  ├─ registry/              # npm.ts, pypi.ts, node-lts.ts, compat.ts, search.ts
│  │  ├─ files/                 # extract.ts, compress.ts
│  │  ├─ docs/                  # render-plan.ts, render-design.ts, render-prompts.ts, stale.ts
│  │  └─ export/                # zip.ts, backup.ts
│  ├─ lib/                      # utils, tokens.ts, theme.ts, api-client.ts, strings.ts (semua teks UI)
│  └─ types/
└─ tests/
   ├─ unit/
   ├─ integration/
   ├─ e2e/
   └─ fixtures/                 # respons gateway tiruan
```

### 7.2 Konvensi
- **Penamaan**: berkas `kebab-case`; komponen React `PascalCase` (satu komponen utama per berkas); fungsi `camelCase`; konstanta `SCREAMING_SNAKE_CASE`; tabel dan kolom database `snake_case`; ID persyaratan `F-001`, `S-01` (langkah plan), `NFR-01`.
- **Kode**: TypeScript `strict`, tanpa `any` (gunakan `unknown` lalu persempit), alias impor `@/*` ke `src/*`, ekspor bernama kecuali `page.tsx`, `layout.tsx`, dan `route.ts`. Fungsi di bawah 60 baris, berkas di bawah 400 baris bila memungkinkan.
- **Aturan impor**: ESLint `no-restricted-imports` melarang impor `@/server/*` dari berkas dengan `"use client"` dan dari `src/components/**`. Komponen klien hanya berbicara ke server lewat `src/lib/api-client.ts`.
- **State**: data server diambil dengan `fetch` dan hook sendiri; state lokal dengan `useState`/`useReducer`; tidak menambah pustaka state global. Streaming chat memakai `@ai-sdk/react` dengan transport ke endpoint chat; kartu terstruktur dikirim sebagai data part.
- **Penanganan error**: route handler selalu membalas `{ "error": { "code", "message", "fieldErrors"? } }` dengan kode status benar (bagian 9.1). Server tidak pernah mengirim stack trace atau API key. Error tak terduga dicatat dengan `console.error` (setelah redaksi) dan klien menerima `INTERNAL`.
- **Validasi**: setiap body, query, dan keluaran AI diparse dengan zod di batas sistem.
- **Waktu**: disimpan sebagai ISO 8601 UTC (TEXT); ditampilkan sesuai zona waktu browser.
- **Teks UI**: seluruhnya Bahasa Indonesia dan dikumpulkan di `src/lib/strings.ts`.
- **Git**: Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`, `docs:`); satu commit per step plan.
- **Keamanan kode**: tidak ada `dangerouslySetInnerHTML` kecuali kode terpusat yang disanitasi dan disetujui; `rehype-raw` tidak boleh dipasang.

### 7.3 Variabel lingkungan (nama saja)

| Nama | Wajib | Default | Fungsi |
|---|---|---|---|
| `DATA_DIR` | tidak | `./data` | Lokasi database, lampiran, cadangan, rahasia |
| `APP_HOST` | tidak | `127.0.0.1` | Alamat bind server |
| `APP_PORT` | tidak | `3000` | Port server |
| `APP_SECRET` | tidak | dibuat otomatis di `DATA_DIR/.secret` | Sumber kunci enkripsi API key dan sesi |
| `LOG_LEVEL` | tidak | `info` | `error`, `warn`, `info`, `debug` |
| `NEXT_TELEMETRY_DISABLED` | tidak | `1` (diset skrip run) | Mematikan telemetri Next.js |

Tidak ada API key atau rahasia lain di variabel lingkungan; key gateway dan pencarian hanya disimpan lewat Pengaturan.

### 7.4 Skrip npm
`dev`, `build`, `start` (sama dengan `app`), `app`, `lint`, `typecheck` (`tsc --noEmit`), `test` (vitest), `test:e2e` (playwright), `db:generate`, `db:migrate`, `reset-password`, `mock-gateway`.

## 8. Model Data

Database `data/rencanaku.db` (SQLite, mode WAL, `busy_timeout` 5000 ms, `foreign_keys=ON`). ID bertipe TEXT (UUID v4) kecuali disebutkan. Seluruh kolom waktu TEXT ISO UTC. Skema ditulis di `src/server/db/schema.ts` dan migrasi di folder `drizzle/`.

**auth** (satu baris)
- `id` INTEGER PK (selalu 1), `password_hash` TEXT NOT NULL, `session_epoch` INTEGER NOT NULL DEFAULT 1, `created_at`, `updated_at`.

**login_attempts**
- `id` INTEGER PK AUTOINCREMENT, `ip` TEXT, `success` INTEGER (0/1), `at` TEXT. Indeks: `(at)`, `(ip, at)`. Baris lebih tua dari 24 jam dihapus saat startup dan tiap 100 login.

**settings** (key-value)
- `key` TEXT PK, `value_json` TEXT NOT NULL, `updated_at`. Kunci: `gateway` (`{name, baseUrl, apiKeyEnc, structuredOutput: "native"|"prompted"|"unknown"}`), `search` (`{enabled, provider, apiKeyEnc}`), `general` (`{speechLang, transcriptionModel, frameCount, contextBudget, autoReview, showCost}`), `default_model_id`.

**models_cache**
- `id` TEXT PK (nama model), `label` TEXT, `supports_image` INTEGER, `capability_source` TEXT (`auto`|`manual`), `price_in` REAL NULL, `price_out` REAL NULL (USD per 1 juta token), `available` INTEGER, `fetched_at`.

**projects**
- `id` PK, `title` TEXT NOT NULL, `stage` TEXT NOT NULL (`analisis|fitur|stack|verifikasi|style|prd|plan|design|prompts`), `agent` TEXT NOT NULL DEFAULT `opencode`, `model_id` TEXT NULL, `prd_extra_instructions` TEXT NULL, `running_run_id` TEXT NULL, `created_at`, `updated_at`. Indeks: `(updated_at DESC)`.

**messages**
- `id` PK, `project_id` FK (CASCADE), `role` TEXT (`user|assistant`), `kind` TEXT (`text|card`), `card_type` TEXT NULL (`fitur|fitur_final|stack_wizard|stack_confirm|style_options|style_spec|cta_prd|cta_plan|cta_design|cta_prompts|error`), `content_md` TEXT, `payload_json` TEXT NULL, `state_json` TEXT NULL (keadaan interaktif kartu, FR-18), `superseded` INTEGER DEFAULT 0, `interrupted` INTEGER DEFAULT 0, `context_prompt_id` TEXT NULL (blok prompt yang dilaporkan, FR-31), `model_id` TEXT NULL, `seq` INTEGER NOT NULL, `created_at`. Indeks: `(project_id, seq)`. Unik: `(project_id, seq)`.

**attachments**
- `id` PK, `project_id` FK NULL (CASCADE; NULL selama draf sebelum proyek atau pesan dibuat, mis. unggahan dari beranda), `message_id` FK NULL, `kind` TEXT (`image|document|frame`), `filename` TEXT, `mime` TEXT, `size_bytes` INTEGER, `path` TEXT (relatif ke `DATA_DIR`), `extracted_text` TEXT NULL, `truncated` INTEGER DEFAULT 0, `summary` TEXT NULL, `frame_group` TEXT NULL, `frame_label` TEXT NULL, `token_estimate` INTEGER, `created_at`. Indeks: `(project_id)`, `(message_id)`.

**features**
- PK `(project_id, code)`; `code` TEXT (`F-001`), `name` TEXT, `description` TEXT, `category` TEXT, `tier` TEXT (`MVP|Lanjutan`), `effort` TEXT (`R|S|T`), `source` TEXT (`user|ai`), `selected` INTEGER, `locked` INTEGER (setelah konfirmasi, FR-21), `position` INTEGER, `created_at`. Kode berikutnya = nomor kode tertinggi yang pernah ada ditambah 1; kode fitur yang dihapus dicatat di `decisions` (kunci `deleted_feature_codes`) agar tidak pernah dipakai ulang.

**decisions**
- PK `(project_id, key)`; `key` TEXT (`description`, `stack_answers`, `stack_final`, `style_choice`, `style_spec`, `deleted_feature_codes`, `summary_<tahap>`), `value_json` TEXT, `updated_at`.

**stack_items**
- `id` PK, `project_id` FK (CASCADE), `layer` TEXT, `name` TEXT (nama paket atau teknologi), `ecosystem` TEXT (`npm|pypi|runtime|lain`), `version` TEXT, `reason` TEXT, `verified` INTEGER, `verified_at` TEXT NULL, `meta_json` TEXT (engines, peer, deprecated, rilis terakhir), `position` INTEGER. Indeks: `(project_id)`.

**documents**
- `id` PK, `project_id` FK (CASCADE), `type` TEXT (`prd|plan|design|agents`), `content_md` TEXT, `tokens_json` TEXT NULL (token desain untuk `design`), `status` TEXT (`draf|disetujui`), `stale` INTEGER DEFAULT 0, `stale_reason` TEXT NULL, `review_flags_json` TEXT NULL (bagian "Perlu ditinjau"), `generated_at`, `approved_at` NULL, `updated_at`. Unik: `(project_id, type)`. Untuk `plan`, `content_md` dirender dari `plan_steps` saat dibaca.

**plan_steps**
- `id` PK, `project_id` FK (CASCADE), `code` TEXT (`S-01`), `phase` TEXT, `title` TEXT, `goal` TEXT, `deliverable` TEXT, `depends_on_json` TEXT (daftar kode), `prd_refs_json` TEXT (kode fitur dan bagian), `done_criteria_json` TEXT (daftar), `effort` TEXT (`R|S|T`), `status` TEXT (`menunggu|proses|selesai`) DEFAULT `menunggu`, `position` INTEGER. Unik: `(project_id, code)`.

**plan_step_features**
- PK `(plan_step_id, feature_code)`; menghubungkan langkah ke fitur untuk mode Graph.

**prompt_blocks**
- `id` PK, `project_id` FK (CASCADE), `plan_step_id` FK NULL (NULL untuk Step 0), `parent_id` FK NULL (blok induk bila `kind = fix`), `kind` TEXT (`step|fix`), `step_no` INTEGER, `fix_no` INTEGER NULL, `title` TEXT, `description` TEXT, `content` TEXT, `report_summary` TEXT NULL, `status` TEXT (`belum|berjalan|selesai|bermasalah`), `position` INTEGER, `created_at`. Indeks: `(project_id, position)`, `(parent_id)`.

**ai_runs**
- `id` PK, `project_id` FK (CASCADE), `role` TEXT, `stage` TEXT, `model_id` TEXT, `status` TEXT (`berjalan|selesai|gagal|dibatalkan`), `tokens_in` INTEGER, `tokens_out` INTEGER, `usage_estimated` INTEGER, `cost_estimate` REAL NULL, `error_code` TEXT NULL, `started_at`, `finished_at` NULL. Indeks: `(project_id)`.

Aturan validasi dan integritas: judul proyek 1-120 karakter; hapus proyek menghapus semua baris anak (CASCADE) dan folder `uploads/<projectId>`; `selected` hanya bernilai 0/1; semua JSON diparse dengan zod saat dibaca; migrasi hanya maju (tidak ada down-migration); versi skema dicatat di `PRAGMA user_version` dan pada manifest cadangan.

## 9. API / Antarmuka

### 9.1 Konvensi
- Semua endpoint berada di `/api`, memakai JSON (kecuali unggahan multipart, unduhan, dan aliran SSE), dan mewajibkan sesi login kecuali `GET /api/health`, `GET /api/auth/session`, `POST /api/auth/setup`, dan `POST /api/auth/login`.
- Permintaan yang mengubah data (POST, PUT, PATCH, DELETE) wajib lolos pemeriksaan `Origin`: host pada `Origin` harus sama dengan `Host` (atau `x-forwarded-host`); bila tidak, 403 `FORBIDDEN_ORIGIN`.
- Format error: `{ "error": { "code": "...", "message": "...", "fieldErrors": { "field": ["pesan"] } } }`.

| Kode | HTTP | Arti |
|---|---|---|
| `UNAUTHENTICATED` | 401 | Sesi tidak ada atau tidak valid |
| `INVALID_CREDENTIALS` | 401 | Password salah |
| `FORBIDDEN_ORIGIN` | 403 | Origin tidak cocok |
| `NOT_FOUND` | 404 | Sumber daya tidak ada |
| `ALREADY_CONFIGURED` | 409 | Password sudah dibuat |
| `RUN_IN_PROGRESS` | 409 | Masih ada run AI aktif di proyek |
| `GATEWAY_NOT_CONFIGURED` | 409 | Gateway belum diatur |
| `CONFLICT` | 409 | Konflik keadaan (mis. tahap tidak sesuai aksi) |
| `UNSUPPORTED_MEDIA` | 415 | Tipe berkas tidak didukung |
| `VALIDATION` | 422 | Input tidak valid |
| `MODEL_UNSUPPORTED_INPUT` | 422 | Lampiran tidak didukung model aktif |
| `RATE_LIMITED` | 429 | Terlalu banyak percobaan login |
| `GATEWAY_ERROR` | 502 | Gateway mengembalikan error (pesan diringkas, tanpa key) |
| `OUTPUT_INCOMPLETE` | 502 | Keluaran AI gagal validasi setelah percobaan ulang |
| `INTERNAL` | 500 | Error tak terduga |

### 9.2 Endpoint

| Metode | Jalur | Input | Output | Error utama |
|---|---|---|---|---|
| GET | `/api/health` | - | `{status:"ok", version}` | - |
| POST | `/api/auth/setup` | `{password, confirm}` | 201 `{ok:true}` | 409, 422 |
| POST | `/api/auth/login` | `{password, next?}` | `{ok:true, next}` | 401, 429 |
| POST | `/api/auth/logout` | - | 204 | - |
| GET | `/api/auth/session` | - | `{authenticated, configured}` | - |
| POST | `/api/auth/change-password` | `{current, next, confirm}` | 204 | 401, 422 |
| GET | `/api/settings` | - | pengaturan tanpa rahasia (`hasApiKey`, `apiKeyLast4`) | 401 |
| PUT | `/api/settings` | bagian pengaturan, `apiKey?`, `clearApiKey?` | pengaturan terbaru | 422 |
| POST | `/api/settings/test-connection` | - | `{ok, modelCount}` atau error terperinci | 502 |
| POST | `/api/settings/test-model` | `{modelId}` | `{ok, latencyMs}` | 502 |
| POST | `/api/settings/test-search` | - | `{ok, resultCount}` | 502 |
| GET | `/api/models` | - | `{models[], fromCache}` | 409 |
| POST | `/api/models/refresh` | - | `{models[]}` | 502 |
| PUT | `/api/models/:id` | `{supportsImage?, priceIn?, priceOut?}` | model terbaru | 422 |
| GET | `/api/projects` | - | daftar proyek (id, title, stage, updated_at) | - |
| POST | `/api/projects` | `{text, attachmentIds[], modelId}` | 201 `{projectId}` | 422, 409 |
| GET | `/api/projects/:id` | - | proyek, pesan, fitur, stack, dokumen (metadata), total token | 404 |
| PATCH | `/api/projects/:id` | `{title?}` | proyek | 422 |
| DELETE | `/api/projects/:id` | - | 204 | 404 |
| POST | `/api/projects/:id/chat` | `{text?, attachmentIds?, modelId, context?:{promptBlockId?, sectionRef?}, resume?}` | SSE (9.4) | 409, 422 |
| POST | `/api/projects/:id/actions` | union `action` (di bawah) | SSE (9.4) | 409, 422 |
| POST | `/api/projects/:id/runs/cancel` | - | 204 | - |
| PATCH | `/api/projects/:id/cards/:messageId/state` | `{state}` | 204 | 404 |
| POST | `/api/attachments` | multipart `file`, `modelId`, `frameGroup?`, `frameLabel?` | 201 `{attachment}` | 415, 422 |
| GET | `/api/attachments/:id` | `?thumb=1` opsional | berkas (gambar) | 404 |
| DELETE | `/api/attachments/:id` | - | 204 | 404 |
| POST | `/api/transcribe` | multipart `audio` | `{text}` | 409, 502 |
| GET | `/api/projects/:id/documents/:type` | `type` = prd, plan, design, agents | `{document, content_md, tokens?}` | 404 |
| GET | `/api/projects/:id/documents/:type/download` | - | berkas markdown | 404 |
| POST | `/api/projects/:id/documents/:type/revise` | `{instruction, selection?:{section, text}}` | SSE (9.4) | 409, 422 |
| POST | `/api/projects/:id/documents/:type/ignore-stale` | - | 204 | 404 |
| GET | `/api/projects/:id/plan` | - | `{steps[], featureLinks[]}` | 404 |
| PATCH | `/api/projects/:id/plan-steps/:code` | `{status}` | langkah | 422 |
| GET | `/api/projects/:id/prompts` | - | blok prompt (pohon) dan `agents` | 404 |
| PATCH | `/api/projects/:id/prompts/:blockId` | `{status}` | blok | 422 |
| POST | `/api/projects/:id/prompts/:blockId/copied` | - | blok dan langkah terbaru | 404 |
| GET | `/api/projects/:id/export` | - | ZIP | 404 |
| GET | `/api/backup` | - | ZIP cadangan | - |
| POST | `/api/restore` | multipart `file`, `confirm=true` | `{ok:true}` | 422 |

Aksi `POST /api/projects/:id/actions` (`action`):
- `proceed`: pindah dari Analisis ke Fitur (tombol cadangan FR-19).
- `submit_features` `{messageId, selections:{[code]:boolean}, extras:[{text, checked}], note}`.
- `confirm_features`: mengunci fitur final dan memulai wizard stack.
- `submit_stack_answers` `{messageId, answers:{[questionId]:{value, custom?}}}`: menjalankan verifikasi.
- `approve_stack`: menyimpan `stack_items` dan memulai tahap Style.
- `select_style` `{messageId, optionId?, custom?}` dan `approve_style`.
- `generate_document` `{type}` (prd, plan, design), `approve_document` `{type}`, `refresh_document` `{type}`.
- `generate_prompts`: membuat Step 0, blok per langkah, dan `AGENTS.md`.

Aksi dan endpoint yang tidak sesuai tahap proyek dibalas 409 `CONFLICT`.

### 9.3 Skema keluaran AI (zod, di `src/server/ai/schemas.ts`)
- **RouterResult**: `{ intent: "proceed" | "discuss" | "revise", reason?: string (maks 120) }`.
- **FeatureBatch**: `{ features: [{ name (maks 60), description (maks 200), category, tier: "MVP" | "Lanjutan", effort: "R" | "S" | "T", source: "user" | "ai" }] }` (1-25 item per batch).
- **StackQuestions**: `{ questions: [{ id, title, help?, options: [{ value, label, description?, recommended? }] (2-5), allowCustom: true }] }` (4-8 pertanyaan).
- **StackCandidates**: `{ items: [{ layer, name, ecosystem: "npm" | "pypi" | "runtime" | "lain", purpose, reason }] }`.
- **StackPlan**: `{ runtime, packageManager, rows: [{ layer, choice, version, reason }], routes: [{ path, purpose }], installCommand, notes: string[] }`.
- **StyleOptions**: `{ options: [{ id, name, mood, palette: { primary, secondary, background, text, accent, dark: { background, text, primary, accent? } }, fonts: { heading, body, mono? }, layout }] }` (3-4 opsi; semua warna hex 6 digit).
- **DesignTokens**: `{ colors: { light: Record<role, hex>, dark: Record<role, hex> }, fonts: { sans, mono?, fallbacks }, typeScale: [{ name, size, lineHeight, weight }], radius: Record<name, number>, spacing: number[], shadows: { light, dark }, motion: { durations, easing }, breakpoints: Record<name, number>, components: [{ name, rules: string[] }] }`.
- **PlanOutput**: `{ steps: [{ code?, phase, title, goal, deliverable, dependsOn: string[], prdRefs: string[], doneCriteria: string[] (min 1), effort }] }` (8-60 langkah).
- **PromptBlockOut**: `{ title, description, content }`.
- **DocEdits**: `{ edits: [{ old, new }] }` (1-20 edit; `old` harus muncul tepat sekali).
- **FixResult**: `{ explanation, prompt: PromptBlockOut }`.

### 9.4 Protokol aliran (SSE)
Respons `text/event-stream` dengan event: `meta` `{runId}`, `delta` `{text}`, `card` `{messageId, cardType, payload}`, `progress` `{step, total, label}`, `doc` `{type, section, status}`, `usage` `{in, out, estimated}`, `done` `{messageId?}`, `error` `{code, message}`. Aliran selalu diakhiri `done` atau `error`. Pembatalan klien (abort) membatalkan permintaan ke gateway.

## 10. Desain UI/UX

Gaya terpilih: **Monokrom Fokus** (minimalis hitam-putih, aksen hijau, banyak ruang kosong, border tipis). Dokumen `DESIGN.md` Rencanaku.ai sendiri diturunkan dari bagian ini.

### 10.1 Design token

Warna (variabel CSS di `:root` dan `[data-theme="dark"]`):

| Token | Terang | Gelap |
|---|---|---|
| `--background` | `#FFFFFF` | `#0D0D0D` |
| `--surface` (kartu, input) | `#FFFFFF` | `#141414` |
| `--secondary` (hover, chip, blok kode) | `#F2F2F2` | `#1F1F1F` |
| `--border` | `#E5E5E5` | `#2A2A2A` |
| `--text` | `#171717` | `#EDEDED` |
| `--text-muted` | `#6B6B6B` | `#A3A3A3` |
| `--primary` | `#111111` | `#F5F5F5` |
| `--primary-foreground` | `#FFFFFF` | `#0D0D0D` |
| `--accent` (sukses, selesai, fokus) | `#15803D` | `#4ADE80` |
| `--warning` | `#B45309` | `#FBBF24` |
| `--danger` | `#DC2626` | `#F87171` |

Aturan pewarnaan: tombol utama memakai `--primary` dengan teks `--primary-foreground`; tombol sekunder `--secondary`; status selesai dan centang memakai `--accent`; penanda "Perlu diperbarui" memakai `--warning`; galat memakai `--danger`; warna tidak pernah menjadi satu-satunya penanda status (selalu disertai ikon atau teks). Cincin fokus: `--accent` setebal 2px dengan offset 2px.

Tipografi (paket `geist`, variabel `--font-geist-sans` dan `--font-geist-mono`):

| Peran | Ukuran / tinggi baris | Bobot |
|---|---|---|
| Sapaan beranda | 44/52 (32/40 di mobile) | 600 |
| Judul halaman | 24/32 | 600 |
| Subjudul | 20/28 | 600 |
| Isi besar | 16/24 | 400 |
| Isi | 14/21 | 400 |
| Label | 13/18 | 500 |
| Keterangan | 12/16 | 500 |
| Kode (Geist Mono) | 13/20 | 400 |

Radius: prompt box 16px, kartu dan panel 12px, tombol, input, dan dropdown 8px, chip dan lencana 999px. Jarak berbasis 4px: 4, 8, 12, 16, 24, 32, 48, 64. Bayangan: terang hanya `0 1px 2px rgba(0,0,0,0.06)` pada prompt box; gelap tanpa bayangan (cukup border). Gerak: 150ms ease-out untuk hover dan popover, 200ms ease-out untuk sidebar dan pergeseran panel; semuanya dimatikan bila `prefers-reduced-motion`. Breakpoint: `sm` 640, `md` 768, `lg` 1024, `xl` 1280. Ikon: lucide-react, ukuran 16 atau 20px, garis 1,5. Varian Tailwind `dark` didefinisikan berbasis atribut `data-theme="dark"` (bukan media query) agar sesuai toggle.

### 10.2 Halaman dan layout

| Halaman | Rute | Layout dan elemen |
|---|---|---|
| Login | `/login` | Kolom tengah sempit (maks 360px): logo, judul ("Masuk" atau "Buat password"), kolom password (dan konfirmasi pada setup), tombol utama, pesan error di bawah kolom |
| Beranda | `/` | Latar polos `--background`. Logo dan nama kiri atas, tombol garis tiga kanan atas. Sapaan "Mau bikin apa?" di atas prompt box (maks 720px) di tengah vertikal dan horizontal. Prompt box: area teks atas; baris bawah: plus, dropdown model (kiri); mikrofon, kirim (kanan). Chip lampiran muncul di atas area teks |
| Ruang kerja | `/project/[id]` | Header: logo, nama proyek, total token (opsional), tombol Ekspor, tombol garis tiga. Di bawahnya indikator tahap. Kolom chat (maks 760px saat sendiri, 40% saat ada panel) dengan prompt box menempel di dasar. Panel dokumen (60%): tab PRD, PLAN, DESIGN, PROMPTS; toolbar (status, unduh, salin, setujui); konten. Pembatas dapat digeser |
| Pengaturan | `/settings` | Satu kolom (maks 720px) dengan bagian: Gateway, Model, Pencarian web, Umum, Keamanan (ubah password), Cadangan; tiap bagian kartu dengan tombol simpan sendiri |
| Sidebar | overlay semua halaman | Lebar 300px dari kiri, scrim 40% hitam. Atas: "Proyek baru". Tengah: daftar proyek menggulir. Bawah: toggle tema dan tombol Pengaturan |

Tombol garis tiga berada di kanan atas sementara sidebar muncul dari kiri (sesuai permintaan pengguna); ini tetap sesuai desain, dan tombol menutup tersedia di dalam sidebar.

### 10.3 Komponen utama
`PromptBox`, `ModelCombobox`, `AttachMenu`, `AttachmentChip`, `MicButton`, `ContextChip`, `Sidebar`, `StageIndicator`, `ChatThread`, `MessageView`, `FeatureChecklistCard`, `FeatureFinalCard`, `StackWizardCard`, `StackConfirmCard`, `StyleOptionsCard`, `CtaCard`, `DocPanel`, `MarkdownView`, `StaleBanner`, `PlanGraphView`, `PlanTaskTable`, `DesignVisualGuide`, `PromptBlock`, `FixBranch`, `SettingsSection`, `ConfirmDialog`, `Toast`, `Skeleton`.

### 10.4 State antarmuka

| Komponen | Memuat | Kosong | Error | Lainnya |
|---|---|---|---|---|
| Daftar proyek | Skeleton 5 baris | "Belum ada proyek" | Pesan dengan "Coba lagi" | - |
| Dropdown model | Skeleton | "Model tidak ditemukan" | Pesan dengan "Coba lagi" | Model tidak tersedia ditampilkan redup |
| Chat | Skeleton pesan | Hanya prompt box | Kartu error dengan kode, pesan, "Coba lagi" | "Menulis..." saat streaming, "Dihentikan" bila interupsi |
| Kartu fitur | Skeleton daftar saat dibuat per kategori (dengan progres kategori) | - | "Gagal memproses jawaban AI" | "Digantikan" (hanya baca), "Tersimpan" |
| Panel dokumen | Daftar bagian dengan status menunggu, menulis, memeriksa, selesai | Tab terkunci dengan tooltip syarat | Banner bagian "Perlu ditinjau" | Lencana Draf, Disetujui, Perlu diperbarui |
| Graph | Skeleton kanvas | Pesan "Plan belum dibuat" | Pesan dengan "Coba lagi" | Node terfokus bercincin aksen |
| Visual DESIGN | Skeleton | Pesan "DESIGN belum dibuat" | Pesan | Catatan font offline |
| Blok prompt | - | - | - | Status Belum, Berjalan, Selesai, Bermasalah; cabang perbaikan dapat dilipat |

### 10.5 Responsif
- Di bawah 640px: sapaan 32px, prompt box lebar penuh dengan jarak 16px, dropdown model berlebar penuh, sidebar 85% lebar layar.
- Di bawah 1024px: panel dokumen menjadi lapisan layar penuh dengan tombol "Dokumen" mengambang; pembatas geser tidak ada.
- Tabel lebar dibungkus kontainer `overflow-x: auto`; halaman tidak boleh menggulir ke samping.
- Target sentuh minimal 40x40px.

### 10.6 Aksesibilitas
- Dropdown model memakai pola combobox (`role="combobox"`, `aria-expanded`, `aria-activedescendant`); dialog dan popover Radix mengelola fokus (jebakan fokus, kembali ke pemicu).
- Setiap checkbox fitur memiliki label yang terhubung (nama fitur); kelompok kategori memakai `fieldset` dan `legend`.
- Wizard stack: `role="radiogroup"` dengan label pertanyaan; perubahan pertanyaan diumumkan lewat `aria-live="polite"`.
- Graph: node dapat difokus, Enter melipat atau membuka, Esc menutup laci; tersedia alternatif mode Task sebagai padanan non-visual.
- Kontras teks minimal 4,5:1; kontras komponen UI minimal 3:1; reduced motion dihormati.

### 10.7 Teks utama antarmuka (Bahasa Indonesia)
Sapaan: "Mau bikin apa?". Placeholder: "Jelaskan aplikasi yang ingin kamu bangun...". Tombol: "Proyek baru", "Kirim", "Stop", "Coba lagi", "Salin", "Tersalin", "Setujui", "Tandai selesai", "Ada masalah?", "Buat PRD", "Buat PLAN", "Buat DESIGN.md", "Buat prompt", "Ekspor", "Perbarui otomatis", "Abaikan". Seluruh teks di `src/lib/strings.ts`.

## 11. Persyaratan Non-Fungsional

| ID | Kategori | Persyaratan (terukur) |
|---|---|---|
| NFR-01 | Performa | Pada build produksi di localhost: beranda interaktif di bawah 1,5 detik; overhead aplikasi sebelum token pertama tampil di bawah 1 detik (di luar latensi gateway); sidebar dengan 500 proyek tampil di bawah 200 ms; dokumen markdown 100 KB dirender di bawah 300 ms; pencarian dropdown 500 model di bawah 100 ms; Graph 300 node tetap lancar (minimal 50 fps) saat pan dan zoom; pemrosesan gambar 10 MB di bawah 3 detik |
| NFR-02 | Keamanan | Password di-hash argon2id (memori minimal 19 MiB, time cost 2, parallelism 1). Cookie sesi httpOnly, SameSite=Lax, `secure` pada HTTPS. Pemeriksaan Origin untuk semua permintaan pengubah. Pembatasan login (FR-02). API key dan token pencarian dienkripsi AES-256-GCM, tidak pernah dikirim ke browser, dan diredaksi dari log. Nama berkas unggahan tidak dipakai di path (hanya UUID); tipe berkas divalidasi dari ekstensi dan isi. Markdown tidak merender HTML mentah. Lampiran dan hasil pencarian diperlakukan sebagai data (AI tidak memiliki alat atau efek samping). Header: `Content-Security-Policy` (`default-src 'self'`; `img-src 'self' data: blob:`; `media-src 'self' blob:`; `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`; `font-src 'self' https://fonts.gstatic.com`; `script-src 'self' 'unsafe-inline'` (ditambah `'unsafe-eval'` hanya saat pengembangan); `connect-src 'self'`; `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`. Aplikasi bind ke `127.0.0.1` secara default |
| NFR-03 | Privasi | Tanpa telemetri atau analitik (`NEXT_TELEMETRY_DISABLED=1`). Data keluar hanya ke: gateway pengguna (isi percakapan dan lampiran yang dikirim), registry npm, PyPI, dan nodejs.org (hanya nama paket dan versi), Tavily (kueri singkat, bila diaktifkan), Google Fonts (hanya pratinjau DESIGN Visual). Lampiran tidak pernah dikirim ke registry atau Tavily |
| NFR-04 | Aksesibilitas | WCAG 2.2 AA. Semua alur utama (dropdown model, sidebar, checklist, wizard, panel dokumen, blok prompt, Graph) dapat dioperasikan hanya dengan keyboard; urutan fokus logis; fokus terlihat; pengumuman `aria-live` untuk perubahan tahap dan hasil pembuatan dokumen |
| NFR-05 | Kompatibilitas | Chrome, Edge, Firefox, dan Safari (dua versi stabil terakhir) di desktop; Safari iOS 17+ dan Chrome Android terbaru. Lebar layar minimal 360px. Firefox tidak memiliki Web Speech API sehingga memakai FR-14 bila tersedia |
| NFR-06 | Jaringan dan offline | Aplikasi berjalan lokal; membaca proyek yang ada tidak membutuhkan internet; fungsi AI membutuhkan akses ke gateway. Tidak ada PWA |
| NFR-07 | Bahasa | UI Bahasa Indonesia; seluruh teks UI di `src/lib/strings.ts`. Bahasa keluaran AI dan dokumen mengikuti bahasa prompt pertama pengguna |
| NFR-08 | Keandalan | SQLite WAL dengan transaksi untuk operasi multi-tabel; penulisan berkas atomik (tulis ke berkas sementara lalu rename). Saat startup, run berstatus `berjalan` diubah menjadi `gagal` dan `running_run_id` dikosongkan. Lampiran draf tanpa pesan lebih dari 24 jam dihapus saat startup dan tiap jam |
| NFR-09 | Observabilitas | Log stdout satu baris JSON (`level`, `time`, `msg`, `runId?`); redaksi `apiKey`, `authorization`, `password`, `cookie`; isi prompt dan lampiran tidak dicatat pada level `info`. `GET /api/health` mengembalikan status dan versi |
| NFR-10 | Kualitas kode | `npm run lint`, `npm run typecheck`, dan `npm test` lulus tanpa peringatan pada akhir setiap step; tidak ada `console.log` di kode produksi di luar logger |
| NFR-11 | Batas sumber daya | Body JSON maksimal 2 MB; batas unggahan sesuai FR-11 dan FR-14; satu run aktif per proyek |

## 12. Pengujian

**Strategi**
- **Unit (Vitest)**: enkripsi AES-GCM bolak-balik; hash dan verifikasi argon2id; pembatas login; ekstraktor JSON dan skema zod (termasuk perbaikan); pemeriksa kelengkapan (setiap aturan FR-33); penyelesai kompatibilitas semver dan `engines`; penghitung kontras WCAG; validator plan (siklus dependensi, cakupan fitur Must); penerap edit dokumen (`old` harus unik); pengalokasi kode fitur (tidak memakai ulang); propagasi stale (FR-32); pemotongan teks ekstraksi; pembuat cookie tema.
- **Integrasi (Vitest, DATA_DIR sementara dan gateway tiruan)**: alur auth penuh; `GET /api/settings` tidak pernah memuat API key; pipeline lampiran (kompresi gambar, teks PDF, HTML ke markdown, penolakan PDF tanpa teks); streaming dan pembatalan SSE; aksi yang tidak sesuai tahap dibalas 409; ekspor ZIP berisi dokumen yang sama dengan unduhan; cadangan dan pemulihan bolak-balik (termasuk kegagalan di tengah pemulihan); migrasi dari kosong.
- **End-to-end (Playwright, gateway tiruan)**:
  - E2E-01 setup password dan login, logout, kunci setelah 5 kegagalan.
  - E2E-02 pengaturan gateway, daftar model, ubah kemampuan gambar.
  - E2E-03 alur penuh dari prompt sampai prompt per step.
  - E2E-04 revisi PRD dan propagasi Perlu diperbarui lalu perbarui otomatis.
  - E2E-05 rantai prompt perbaikan dua tingkat dan tandai selesai.
  - E2E-06 viewport 390px: sidebar, dropdown, panel dokumen layar penuh.
  - E2E-07 toggle tema bertahan tanpa kedipan setelah muat ulang.
  - E2E-08 Stop saat streaming dan Coba lagi.
  - E2E-09 operasi hanya dengan keyboard: dropdown model, checklist fitur, wizard stack.
- **Gateway tiruan** (`scripts/mock-gateway.mjs`): server HTTP kompatibel OpenAI (`GET /v1/models`, `POST /v1/chat/completions` dengan dan tanpa stream, `POST /v1/audio/transcriptions`) yang memilih respons deterministik dari `tests/fixtures/` berdasarkan penanda peran dan tahap di instruksi sistem. Skenario wajib: normal, keluaran terpotong (`finish_reason` = `length`), JSON tidak valid lalu valid pada percobaan ulang, 401, timeout, aliran lambat untuk uji Stop. Tes tidak boleh memanggil API sungguhan.

**Cakupan minimum**: `src/server/**` minimal 80% baris; modul logika murni (kelengkapan, kompatibilitas, skema, crypto, rate-limit) minimal 90%. Semua skenario E2E lulus dengan `npm run test:e2e`.

**Skenario kritis (harus ada tesnya)**: API key tidak bocor ke klien maupun log; pembatas login dan kunci global; Origin salah ditolak; dokumen terpotong dilanjutkan dan tidak pernah disimpan terpotong; versi di PRD sama dengan stack terverifikasi; fitur Must tanpa kriteria penerimaan ditolak pemeriksa; plan bersiklus ditolak; revisi dengan `old` tidak unik ditolak; pemulihan gagal tidak merusak data.

## 13. Deploy & Operasional

- **Hosting**: komputer pengguna. Tidak ada hosting cloud.
- **Menjalankan**: `npm run app` (produksi lokal), `npm run dev` (pengembangan, `DATA_DIR` terpisah dianjurkan).
- **Akses jarak jauh**: aplikasi tetap bind `127.0.0.1`; pengguna menjalankan `tailscale serve --bg 3000` (periksa `tailscale serve --help` untuk sintaks versi terpasang) agar tersedia lewat HTTPS pada jaringan Tailscale. **Tailscale Funnel dilarang** karena membuka aplikasi ke internet publik. IP klien dibaca dari `x-forwarded-for` hanya bila koneksi berasal dari loopback; `secure` cookie ditentukan dari `x-forwarded-proto`.
- **CI/CD**: tidak ada. `npm run lint && npm run typecheck && npm test` dijalankan di akhir setiap step prompt.
- **Environment**: variabel di 7.3. Berkas rahasia `data/.secret` dibuat otomatis dan tidak boleh masuk git (`.gitignore` memuat `data/`, `.next/`, `node_modules/`).
- **Pemantauan**: `GET /api/health`, log stdout, versi aplikasi di footer Pengaturan.
- **Cadangan**: FR-40; disarankan mengunduh cadangan sebelum pembaruan aplikasi atau revisi dokumen besar.
- **Pembaruan aplikasi**: unduh cadangan, `git pull`, `npm ci`, `npm run app -- --rebuild`; migrasi berjalan otomatis.
- **README.md** memuat: prasyarat (Node 22/24, npm), instalasi, menjalankan, Tailscale Serve, reset password, cadangan, mulai otomatis (systemd, Task Scheduler, atau launchd, dijelaskan saja, bukan bagian kode), dan pemecahan masalah (port terpakai, versi Node, kegagalan build paket native).

## 14. Risiko, Asumsi, Pertanyaan Terbuka

### 14.1 Risiko

| ID | Risiko | Dampak | Mitigasi |
|---|---|---|---|
| R-01 | Gateway tidak mendukung keluaran terstruktur bawaan | Kartu gagal dirender | Mode `prompted` dengan ekstraksi JSON, validasi zod, dan perbaikan otomatis (FR-34) |
| R-02 | Model kecil menghasilkan dokumen terpotong atau tidak lengkap | PRD, PLAN, atau prompt cacat | Pembuatan per bagian, lanjutan otomatis, pemeriksa kelengkapan, peran Peninjau (FR-33, FR-35) |
| R-03 | Konteks melebihi batas model | Error gateway atau kualitas turun | Ringkasan konteks dan anggaran token (FR-36) |
| R-04 | Biaya token tinggi pada proyek besar | Biaya tak terduga | Pembuatan per bagian, konteks ringkas, perkiraan biaya (FR-38) |
| R-05 | API key bocor | Penyalahgunaan gateway | Enkripsi, tidak pernah ke klien, redaksi log, cadangan tanpa rahasia (NFR-02, FR-40) |
| R-06 | Serangan tebak password lewat tunnel | Akses tak sah | Password minimal 10 karakter, pembatas login per IP dan global, hanya Tailscale Serve, bukan Funnel |
| R-07 | Kehilangan data atau database rusak | Proyek hilang | WAL, penulisan atomik, cadangan, cadangan otomatis sebelum pemulihan |
| R-08 | Versi paket cepat usang setelah verifikasi | Konflik saat pembangunan | Versi dipin persis, tanggal verifikasi tersimpan dan tampil pada tabel stack |
| R-09 | Web Speech API tidak tersedia atau butuh internet vendor browser | Mic tidak berfungsi | Cadangan lewat gateway (FR-14), tombol dinonaktifkan dengan penjelasan |
| R-10 | Paket native gagal terpasang (`better-sqlite3`, `sharp`) atau diblokir npm 12 | Aplikasi tidak jalan | Catatan di 6.2 dan README, `serverExternalPackages`, `npm approve-scripts` |
| R-11 | Browser tidak dapat mendekode video | Frame gagal diambil | Pesan format yang didukung; pengguna dapat mengunggah screenshot |
| R-12 | Revisi AI merusak dokumen dan tidak ada riwayat versi | Isi dokumen hilang | Validasi edit (`old` unik), dokumen tidak berubah bila gagal, saran cadangan; riwayat versi masuk rencana lanjutan |
| R-13 | Instruksi tersembunyi di lampiran memengaruhi AI | Keluaran menyimpang | Lampiran dibungkus sebagai data, AI tanpa alat, keluaran divalidasi dan diperiksa |

### 14.2 Asumsi

- A-01. Satu password bersama (minimal 10 karakter) untuk semua pengguna; tidak ada akun per anggota.
- A-02. Gateway kompatibel OpenAI (`/models`, `/chat/completions`, opsional `/audio/transcriptions`). Gateway dengan format asli lain tidak didukung.
- A-03. Agent coding default adalah OpenCode dengan file konteks `AGENTS.md`; kolom `projects.agent` disediakan untuk agent lain di masa depan, tanpa dukungan UI di v1.0.
- A-04. Pada kartu fitur, fitur MVP dan fitur sumber `user` tercentang secara default; fitur Lanjutan tidak.
- A-05. UI hanya Bahasa Indonesia; bahasa keluaran AI mengikuti bahasa prompt pertama.
- A-06. Penyedia pencarian web v1.0 hanya Tavily.
- A-07. PDF hasil pindai tidak didukung (tanpa OCR lokal); pengguna mengunggah gambar ke model yang mendukung gambar.
- A-08. Model dianggap teks saja bila metadata tidak menyebut dukungan gambar; pengguna dapat menimpa manual.
- A-09. CSP memakai `script-src 'self' 'unsafe-inline'` karena aplikasi lokal satu pengguna dan Next.js menyisipkan skrip inline; nonce tidak diwajibkan.
- A-10. Penyuntingan bersamaan dari banyak tab atau perangkat memakai prinsip tulis terakhir menang; tidak ada penguncian dokumen selain satu run aktif per proyek.
- A-11. Penghapusan proyek permanen (tidak ada tempat sampah).
- A-12. Anggaran konteks input default 24.000 token per panggilan dan dapat diubah di Pengaturan.
- A-13. Akses jarak jauh memakai Tailscale Serve yang dipasang dan dikonfigurasi pengguna di luar aplikasi.
- A-14. Tidak ada pembatas jumlah panggilan AI; biaya dikendalikan pengguna dan dipantau lewat FR-38.
- A-15. Memperbarui dokumen turunan berarti membuat ulang seluruh dokumen dari induk terbaru (bukan diff).
- A-16. Zona waktu tampilan mengikuti browser.
- A-17. Versi runtime target Node 22.x (`>=22.0.0 <25`); Node 25 ke atas belum diuji.
- A-18. Teks hasil pencarian dan lampiran dibatasi pada ukuran konteks; kehilangan detail akibat ringkasan diterima.

### 14.3 Pertanyaan terbuka
Tidak ada. Semua hal yang belum diputuskan pengguna dicatat sebagai asumsi di atas.

## 15. Definisi Selesai (rilis MVP)

- [ ] `npm run app` pada instalasi bersih (`npm ci`) menjalankan aplikasi tanpa langkah manual tambahan.
- [ ] Pengaturan password pertama, login, logout, ubah password, dan reset lewat terminal bekerja; pembatas login teruji.
- [ ] Gateway dapat diatur, dites, dan daftar model beserta kemampuan gambar tampil; API key terbukti tidak bocor ke klien dan log.
- [ ] Beranda, prompt box, dropdown model custom dengan pencarian, lampiran, dan mikrofon sesuai FR-09 sampai FR-14.
- [ ] Sidebar proyek, toggle tema tanpa kedipan, dan tombol Pengaturan bekerja di desktop dan mobile.
- [ ] Alur sembilan tahap berjalan dari prompt sampai prompt per step dengan gateway tiruan (E2E-03) dan dengan gateway sungguhan.
- [ ] Setiap dokumen dan keluaran lolos pemeriksa kelengkapan; tidak ada dokumen terpotong atau berisi placeholder.
- [ ] Versi pada PRD yang dihasilkan sama persis dengan stack terverifikasi.
- [ ] Panel dokumen, revisi (instruksi dan per bagian), persetujuan, dan penanda Perlu diperbarui bekerja.
- [ ] PLAN tampil dalam mode Markdown, Graph, dan Task dengan status sinkron; unduhan berformat markdown.
- [ ] DESIGN tampil dalam mode Markdown dan Visual dengan nilai token identik.
- [ ] Blok prompt dengan tombol Salin, status, dan cabang prompt perbaikan bekerja.
- [ ] Ekspor ZIP, cadangan, dan pemulihan teruji (termasuk kegagalan di tengah pemulihan).
- [ ] Peran AI terpisah, ringkasan konteks, pencarian web opsional, dan penghitung token berfungsi atau gagal dengan anggun.
- [ ] Semua skenario E2E-01 sampai E2E-09 lulus; `npm run lint`, `typecheck`, dan `test` bersih; cakupan memenuhi bagian 12.
- [ ] Semua alur utama dapat dioperasikan dengan keyboard dan kontras memenuhi WCAG 2.2 AA.
- [ ] README.md dan AGENTS.md ada dan akurat.
