# DESIGN - Rencanaku.ai
Versi: 1.0 | Tanggal: 19 Desember 2026 | Status: Draf | Berdasarkan: PRD.md v1.0 (bagian 10) dan PLAN.md v1.0

Dokumen ini adalah acuan tunggal tampilan aplikasi. Agent wajib mengikutinya pada setiap step yang menyentuh UI. Bila ada selisih dengan PRD bagian 10, token inti di PRD tetap berlaku; dokumen ini hanya **menambah** token turunan (ditandai "tambahan") dan tidak mengubah nilai yang sudah ada.

## 1. Prinsip Desain

| # | Prinsip | Artinya dalam praktik |
|---|---|---|
| 1 | Monokrom dulu, warna sebagai makna | Antarmuka hitam, putih, dan abu. Hanya aksen hijau, kuning, dan merah yang membawa makna (sukses/fokus, peringatan, bahaya). Tidak ada warna dekoratif |
| 2 | Konten adalah bintang | Dokumen, kartu, dan prompt yang dihasilkan AI tidak boleh bersaing dengan hiasan aplikasi. Tanpa gradien, tanpa ilustrasi dekoratif, tanpa bayangan berat |
| 3 | Ruang kosong lega | Jarak antar bagian besar, kolom teks sempit, satu fokus per layar |
| 4 | Satu pola, banyak tempat | Satu set komponen dipakai ulang di seluruh halaman; tidak membuat varian baru tanpa alasan |
| 5 | Sama di semua perangkat | Komponen interaktif (dropdown, dialog, tab) buatan sendiri dengan perilaku identik, bukan elemen bawaan browser |
| 6 | Dapat diakses sejak awal | Kontras WCAG 2.2 AA, fokus selalu terlihat, seluruh alur utama dapat dioperasikan dengan keyboard |
| 7 | Tenang saat bekerja | Gerak singkat dan halus; tidak ada animasi yang menarik perhatian saat pengguna membaca atau menulis |

## 2. Warna

### 2.1 Token inti (dari PRD 10.1)

| Token | Peran | Terang | Gelap |
|---|---|---|---|
| `--background` | Latar halaman | `#FFFFFF` | `#0D0D0D` |
| `--surface` | Kartu, input, popover, panel | `#FFFFFF` | `#141414` |
| `--secondary` | Hover, chip, blok kode, bubble pengguna | `#F2F2F2` | `#1F1F1F` |
| `--border` | Garis dekoratif (pemisah, tepi kartu) | `#E5E5E5` | `#2A2A2A` |
| `--text` | Teks utama | `#171717` | `#EDEDED` |
| `--text-muted` | Teks pendukung | `#6B6B6B` | `#A3A3A3` |
| `--primary` | Tombol utama, penekanan | `#111111` | `#F5F5F5` |
| `--primary-foreground` | Teks di atas primary | `#FFFFFF` | `#0D0D0D` |
| `--accent` | Sukses, selesai, fokus, aksi positif | `#15803D` | `#4ADE80` |
| `--warning` | Perlu diperbarui, peringatan | `#B45309` | `#FBBF24` |
| `--danger` | Galat, hapus | `#DC2626` | `#F87171` |

### 2.2 Token tambahan

| Token | Peran | Terang | Gelap |
|---|---|---|---|
| `--border-strong` | Tepi komponen interaktif (input, checkbox, radio, tombol sekunder) agar terlihat minimal 3:1 | `#8C8C8C` | `#737373` |
| `--accent-subtle` | Latar banner dan chip sukses | `#ECFDF3` | `#0F2A1A` |
| `--warning-subtle` | Latar banner Perlu diperbarui | `#FEF3C7` | `#2A2005` |
| `--danger-subtle` | Latar banner galat | `#FEE2E2` | `#2E1212` |
| `--overlay` | Scrim sidebar dan dialog | `rgba(0,0,0,0.40)` | `rgba(0,0,0,0.60)` |
| `--focus-ring` | Cincin fokus (sama dengan `--accent`) | `#15803D` | `#4ADE80` |

### 2.3 Aturan pewarnaan objek

| Objek | Latar | Teks | Tepi | Catatan |
|---|---|---|---|---|
| Halaman | `--background` | `--text` | - | Polos, tanpa pola |
| Kartu, panel, popover, dialog | `--surface` | `--text` | `--border` 1px | Tanpa bayangan (kecuali prompt box terang) |
| Prompt box | `--surface` | `--text` | `--border-strong` 1px | Fokus: tepi `--accent` |
| Input, textarea | `--surface` | `--text` | `--border-strong` 1px | Placeholder `--text-muted` |
| Tombol utama | `--primary` | `--primary-foreground` | - | Satu per area pandang |
| Tombol sekunder | `--secondary` | `--text` | `--border-strong` 1px | |
| Tombol ghost | transparan; hover `--secondary` | `--text` | - | Untuk ikon dan aksi tersier |
| Tombol bahaya | `--danger` | `#FFFFFF` (terang) / `#0D0D0D` (gelap) | - | Hanya untuk hapus permanen |
| Teks pendukung dan keterangan | - | `--text-muted` | - | Tidak untuk teks interaktif utama |
| Tautan | - | `--text` bergaris bawah | - | Hover: garis bawah tebal |
| Chip MVP | `--accent-subtle` | `--text` | `--accent` 1px | Ikon centang kecil mendampingi |
| Chip Lanjutan | `--secondary` | `--text` | `--border-strong` 1px | |
| Status Menunggu | `--secondary` | `--text` | `--border-strong` | Ikon lingkaran kosong |
| Status Proses | `--warning-subtle` | `--text` | `--warning` 1px | Ikon jam |
| Status Selesai | `--accent-subtle` | `--text` | `--accent` 1px | Ikon centang |
| Banner Perlu diperbarui | `--warning-subtle` | `--text` | `--warning` kiri 3px | Ikon segitiga `--warning` |
| Banner galat | `--danger-subtle` | `--text` | `--danger` kiri 3px | Ikon `--danger` |
| Pemilihan teks | `--accent-subtle` | `--text` | - | |

Aturan: (1) warna tidak pernah menjadi satu-satunya penanda, selalu ada ikon atau teks; (2) teks berwarna `--accent`, `--warning`, atau `--danger` hanya di atas `--background` atau `--surface`, tidak di atas `--secondary` atau latar subtle (gunakan `--text` di sana dan biarkan ikon atau tepi yang berwarna); (3) tidak ada warna di luar tabel ini; (4) nilai hex tidak boleh muncul di komponen, hanya variabel.

### 2.4 Kontras (dihitung WCAG)

| Pasangan | Terang | Gelap | Syarat |
|---|---|---|---|
| `--text` di `--background` | 17,93:1 | 16,60:1 | 4,5:1 |
| `--text` di `--surface` | 17,93:1 | 15,74:1 | 4,5:1 |
| `--text` di `--secondary` | 16,01:1 | 14,08:1 | 4,5:1 |
| `--text-muted` di `--background` | 5,33:1 | 7,70:1 | 4,5:1 |
| `--text-muted` di `--surface` | 5,33:1 | 7,30:1 | 4,5:1 |
| `--text-muted` di `--secondary` | 4,76:1 | 6,53:1 | 4,5:1 |
| `--primary-foreground` di `--primary` | 18,88:1 | 17,83:1 | 4,5:1 |
| `--accent` di `--background` | 5,02:1 | 11,15:1 | 4,5:1 |
| `--warning` di `--background` | 5,02:1 | 11,64:1 | 4,5:1 |
| `--danger` di `--background` | 4,83:1 | 7,03:1 | 4,5:1 |
| `--border-strong` di `--background` | 3,36:1 | 4,10:1 | 3:1 (komponen UI) |
| `--border-strong` di `--surface` | 3,36:1 | 3,89:1 | 3:1 (komponen UI) |
| `--text` di `--accent-subtle` | 17,00:1 | 13,13:1 | 4,5:1 |
| `--text` di `--warning-subtle` | 16,10:1 | 13,72:1 | 4,5:1 |
| `--text` di `--danger-subtle` | 14,68:1 | 14,81:1 | 4,5:1 |
| `--accent` di `--secondary` (dilarang) | 4,48:1 | 9,46:1 | Tidak dipakai pada teks |
| `--danger` di `--danger-subtle` (dilarang) | 3,95:1 | 6,27:1 | Tidak dipakai pada teks |

`--border` (dekoratif) sengaja bernilai rendah (1,26:1 terang, 1,35:1 gelap) karena hanya pemisah visual; tepi komponen interaktif selalu memakai `--border-strong`.

## 3. Tipografi

Font: **Geist** (teks) dan **Geist Mono** (kode), dari paket `geist`, di-host lokal.

| Peran | Tumpukan font |
|---|---|
| Sans | `var(--font-geist-sans), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` |
| Mono | `var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` |

### 3.1 Skala

| Peran | Ukuran / tinggi baris | Bobot | Spasi huruf | Pemakaian |
|---|---|---|---|---|
| Sapaan beranda | 44/52 (mobile 32/40) | 600 | -0,02em | "Mau bikin apa?" |
| Judul halaman | 24/32 | 600 | -0,01em | Judul Pengaturan, judul dokumen (H1) |
| Subjudul | 20/28 | 600 | -0,01em | Judul kartu, H2 dokumen |
| Isi besar | 16/24 | 400 | 0 | Input prompt, isi chat, paragraf dokumen |
| Isi | 14/21 | 400 | 0 | Teks UI umum, tabel, daftar |
| Label | 13/18 | 500 | 0 | Label form, tab, tombol, lencana |
| Keterangan | 12/16 | 500 | 0 | Waktu relatif, hitungan, petunjuk |
| Kode | 13/20 | 400 (Mono) | 0 | Blok kode, ID (`F-001`, `S-01`), nama paket |

### 3.2 Aturan
- Hanya bobot 400, 500, dan 600. Dilarang huruf miring untuk penekanan UI dan huruf kapital semua (kecuali lencana pendek seperti "MVP").
- Panjang baris teks dokumen dan chat maksimal 72 karakter (`max-width: 72ch` pada paragraf dokumen).
- Angka pada tabel, penghitung, dan token memakai `font-variant-numeric: tabular-nums`.
- Heading dokumen: H1 24/32, H2 20/28, H3 16/24 bobot 600, H4 14/21 bobot 600; jarak atas heading 32px (H2) dan 24px (H3), jarak bawah 12px.
- Ukuran teks tidak boleh di bawah 12px dan harus tetap terbaca pada pembesaran 200%.

## 4. Jarak dan Grid

Basis 4px. Skala jarak: `4, 8, 12, 16, 24, 32, 48, 64` (token `--space-1` sampai `--space-8`). Dilarang nilai jarak di luar skala.

| Konteks | Nilai |
|---|---|
| Padding halaman | 16 (di bawah 640), 24 (640-1023), 32 (1024 ke atas) |
| Padding kartu | 16 (mobile), 24 (desktop) |
| Padding tombol md | 0 16 (tinggi 40) |
| Padding input | 10 12 (tinggi 40) |
| Padding prompt box | 16, baris bawah 8 12 |
| Jarak antar elemen satu kelompok | 8 |
| Jarak antar kelompok dalam kartu | 16 |
| Jarak antar kartu di chat | 16 |
| Jarak antar bagian halaman | 32 |
| Gutter kolom (chat dan panel) | 0 (dipisahkan garis `--border` 1px) |

Grid: tidak memakai grid 12 kolom. Layout memakai flex dan satu atau dua kolom bernilai tetap sesuai bagian 5. Lebar konten maksimal: login 360, prompt box 720, chat sendirian 760, Pengaturan 720, teks dokumen 72ch.

## 5. Layout dan Proporsi

### 5.1 Dimensi tetap

| Elemen | Nilai |
|---|---|
| Tinggi header | 56px (border bawah `--border`) |
| Tinggi indikator tahap | 44px (border bawah `--border`) |
| Lebar sidebar | 300px (maksimal 85% lebar layar di bawah 640px) |
| Prompt box (beranda) | lebar maks 720px; tinggi minimal 112px; maksimal 40% viewport lalu menggulir |
| Prompt box (ruang kerja) | lebar penuh kolom chat; tinggi minimal 88px |
| Baris bawah prompt box | tinggi 48px; tombol 40x40 |
| Kolom chat sendirian | lebar maks 760px, rata tengah |
| Chat dan panel dokumen | 40% dan 60% (default), minimal chat 360px dan panel 420px, pembatas 1px `--border` dengan area geser 8px |
| Toolbar panel dokumen | tinggi 48px |
| Halaman login | kolom maks 360px, rata tengah vertikal dan horizontal |
| Halaman Pengaturan | kolom maks 720px, kartu per bagian berjarak 24px |
| Target sentuh | minimal 40x40px |

### 5.2 Urutan lapisan (z-index)

| Lapisan | Nilai |
|---|---|
| Konten | 0 |
| Header dan toolbar lengket | 10 |
| Panel dokumen layar penuh (mobile) | 20 |
| Scrim | 40 |
| Sidebar | 50 |
| Popover (dropdown model) | 60 |
| Dialog | 70 |
| Toast | 80 |

### 5.3 Kerangka halaman

Beranda:

```
+--------------------------------------------------------------+
| [R] Rencanaku.ai                                        [≡]  |
|                                                              |
|                                                              |
|                      Mau bikin apa?                          |
|            +----------------------------------+              |
|            | Jelaskan aplikasi yang ingin...  |              |
|            |                                  |              |
|            | [+] [Model v]            [mic] [^]|              |
|            +----------------------------------+              |
|                                                              |
+--------------------------------------------------------------+
```

Ruang kerja (panel terbuka):

```
+--------------------------------------------------------------+
| [R] Rencanaku.ai   Nama proyek   [token]  [Ekspor]      [≡]  |
+--------------------------------------------------------------+
| (1)Analisis (2)Fitur (3)Stack ... (9)Prompt                  |
+-----------------------------+--------------------------------+
| Chat (40%)                  | [PRD][PLAN][DESIGN][PROMPTS]   |
|                             | Draf  [Unduh][Salin][Setujui]  |
|  pesan / kartu              |--------------------------------|
|                             |                                |
|                             |  Konten dokumen (60%)          |
| +-------------------------+ |                                |
| | prompt box              | |                                |
| +-------------------------+ |                                |
+-----------------------------+--------------------------------+
```

Ruang kerja sebelum tahap PRD: chat satu kolom (maks 760px) di tengah, tanpa panel.

Login: logo di atas, judul 24/32, kolom password, tombol utama lebar penuh (tinggi 48), pesan galat di bawah kolom.

Pengaturan: judul halaman, lalu kartu berurutan: Gateway, Model, Pencarian web, Umum, Keamanan, Cadangan; tiap kartu memiliki tombol Simpan sendiri di kanan bawah.

Sidebar (overlay dari kiri):

```
+---------------------+
| [+ Proyek baru]     |
|---------------------|
| Judul proyek    [⋯] |
| Fitur · 2 jam lalu  |
| ...                 |
|---------------------|
| [☼]  [⚙ Pengaturan] |
+---------------------+
```

## 6. Radius, Border, dan Bayangan

| Elemen | Radius |
|---|---|
| Prompt box | 16px |
| Kartu, panel, dialog, popover | 12px |
| Tombol, input, dropdown, blok kode, node graph | 8px |
| Checkbox | 4px |
| Chip, lencana, tombol kirim, avatar logo | penuh (999px), kecuali logo mark 6px |

Border: 1px `--border` untuk pemisah dan tepi kartu; 1px `--border-strong` untuk komponen interaktif; 2px hanya untuk status terpilih (opsi wizard) dan cincin fokus. Bayangan: hanya `0 1px 2px rgba(0,0,0,0.06)` pada prompt box tema terang; semua elemen lain, termasuk popover dan dialog, tanpa bayangan (dipisahkan border dan scrim). Tema gelap tidak memakai bayangan sama sekali.

## 7. Ikon dan Ilustrasi

- Pustaka: `lucide-react`; ukuran 16px (dalam teks dan chip) atau 20px (tombol); garis 1,5; warna `currentColor`. Ikon dekoratif diberi `aria-hidden`; ikon tombol tanpa teks wajib memiliki `aria-label`.
- Pemetaan: menu `Menu`, tambah `Plus`, mikrofon `Mic`, kirim `ArrowUp`, stop `Square`, centang `Check`, salin `Copy`, unduh `Download`, hapus `Trash2`, ganti nama `Pencil`, pengaturan `Settings`, terang `Sun`, gelap `Moon`, cari `Search`, panah dropdown `ChevronDown`, tutup `X`, peringatan `TriangleAlert`, galat `CircleAlert`, dokumen `FileText`, gambar `Image`, video `Video`, cabang perbaikan `GitBranch`, gembok `Lock`, menunggu `Circle`, proses `Clock`, selesai `CircleCheck`, ekspor `Package`, ke bawah `ArrowDown`.
- Logo: tanda 24x24 berbentuk persegi radius 6 berisi huruf "R" (Geist 600, 14px) berwarna `--primary-foreground` di atas `--primary`; di sebelahnya teks "Rencanaku.ai" (Geist 600, 16/24, `--text`).
- Ilustrasi: tidak ada. Keadaan kosong memakai satu ikon 32px `--text-muted`, judul 16/24 bobot 600, satu kalimat 14/21 `--text-muted`, dan satu tombol bila ada aksi.
- Avatar, foto, dan gambar dekoratif tidak dipakai.

## 8. Komponen

Keadaan umum: **hover** (kursor), **active** (ditekan), **focus-visible** (cincin 2px `--focus-ring` dengan offset 2px), **disabled** (opasitas 40%, `cursor: not-allowed`, tidak dapat difokus kecuali tertulis lain), **loading** (ikon berputar atau skeleton), **error** (`--danger`). Hover tombol utama: opasitas 90%; active: 80%.

### 8.1 Tombol

| Varian | Latar | Teks | Tepi | Hover |
|---|---|---|---|---|
| Utama | `--primary` | `--primary-foreground` | - | opasitas 90% |
| Sekunder | `--secondary` | `--text` | `--border-strong` | latar `--border` |
| Ghost | transparan | `--text` | - | latar `--secondary` |
| Bahaya | `--danger` | lihat 2.3 | - | opasitas 90% |

Ukuran: sm tinggi 32 (hanya di toolbar desktop), md tinggi 40 (default), lg tinggi 48 (login). Tombol ikon 40x40 (ghost). Label 13/18 bobot 500, radius 8, ikon 16px berjarak 8 dari label. Loading: ikon `Loader` berputar menggantikan ikon dan label tetap.

### 8.2 Kolom isian

| Komponen | Spesifikasi |
|---|---|
| Input dan textarea | Tinggi 40 (textarea minimal 80), radius 8, tepi `--border-strong`, latar `--surface`, teks 14/21; placeholder `--text-muted`; fokus: cincin `--focus-ring`; error: tepi `--danger` dan pesan 12/16 `--danger` dengan ikon di bawah kolom; disabled: latar `--secondary` |
| Checkbox | 18x18, radius 4, tepi `--border-strong`; tercentang: latar `--primary` dengan ikon `Check` `--primary-foreground`; area klik 40 tinggi (seluruh baris label) |
| Radio | 18x18 bulat, tepi `--border-strong`; terpilih: tepi `--primary` dan titik 8px `--primary` |
| Toggle tema | Tombol ikon 40x40; ikon `Sun` pada tema gelap dan `Moon` pada tema terang; `aria-label` "Ganti ke tema terang/gelap" |
| Segmented control | Wadah `--secondary` radius 8 padding 2; item tinggi 32 radius 6; item aktif latar `--surface` dengan tepi `--border`; dipakai untuk Markdown, Graph, Task dan Markdown, Visual |

### 8.3 Prompt box dan input terkait

| Komponen | Spesifikasi |
|---|---|
| PromptBox | Latar `--surface`, radius 16, tepi `--border-strong` (fokus-dalam: tepi `--accent`), bayangan sesuai bagian 6. Area teks 16/24 tanpa tepi, padding 16. Baris bawah (tinggi 48): kiri plus lalu dropdown model; kanan mikrofon lalu kirim |
| Tombol kirim | 40x40 bulat, `--primary`, ikon `ArrowUp`; saat run berjalan berubah menjadi ikon `Square` (Stop); nonaktif bila belum valid |
| Tombol mikrofon | Ghost 40x40; merekam: latar `--accent-subtle`, ikon `--accent`, cincin berdenyut 1,2 detik (statis bila reduced motion) |
| Tombol plus | Ghost 40x40; membuka menu popover (gambar, dokumen, rekaman layar) dengan item 40 tinggi dan ikon; item nonaktif memiliki tooltip |
| ContextChip | Strip menempel di atas prompt box: tinggi 36, latar `--secondary`, radius atas 16, tepi `--border-strong` tanpa tepi bawah, teks 13/18 "Terkait: Step 3 - Judul" (terpotong), tombol `X` ghost 24; saat ada, radius atas prompt box menjadi 0 sehingga keduanya terlihat satu kesatuan |
| AttachmentChip | Di dalam prompt box, di atas area teks, padding 12 12 0, baris yang dapat digulir ke samping; chip tinggi 56, radius 8, tepi `--border`, miniatur 40x40 radius 6, nama 13/18 terpotong, keterangan 12/16 `--text-muted` (ukuran, perkiraan token), tombol hapus 24 |
| ModelCombobox | Pemicu: tombol ghost tinggi 40, nama model terpotong maks 180px, ikon `ChevronDown`. Popover: lebar maks(pemicu, 320) dibatasi viewport minus 32, radius 12, tepi `--border`, tinggi maks 60% viewport. Kolom cari di atas: tinggi 44, ikon `Search`, garis bawah `--border`. Item: tinggi 40, padding 0 12, nama 14/21, lencana "Gambar" (chip 12/16 `--secondary`), centang di kanan untuk model aktif; item aktif keyboard latar `--secondary`; model tidak tersedia redup. Keadaan kosong "Model tidak ditemukan". Animasi buka: opasitas dan geser Y 4px selama 150ms |

### 8.4 Navigasi dan wadah

| Komponen | Spesifikasi |
|---|---|
| Header | Tinggi 56, latar `--background`, padding horizontal sesuai bagian 4; kiri logo, tengah-kiri nama proyek (14/21 bobot 500, dapat diganti), kanan tombol Ekspor (sekunder sm) dan tombol garis tiga (ghost 40) |
| Sidebar | Lebar 300, latar `--surface`, border kanan `--border`, scrim `--overlay`. Tombol "Proyek baru" sekunder penuh lebar tinggi 40. Item proyek tinggi 48, padding 8 12: judul 14/21 bobot 500 (terpotong), baris kedua 12/16 `--text-muted` berisi chip tahap dan waktu relatif; hover latar `--secondary`; aktif latar `--secondary` dengan batang kiri 2px `--primary`; menu titik tiga (ghost 32) muncul saat hover atau fokus. Footer: border atas `--border`, padding 12, toggle tema dan tombol Pengaturan (ghost dengan ikon dan label) berdampingan |
| StageIndicator | Tinggi 44, sembilan langkah horizontal: lingkaran 20px (selesai: isi `--primary` dengan ikon `Check`; sedang berjalan: tepi 2px `--primary` dengan nomor; terkunci: tepi `--border-strong` dengan nomor `--text-muted`) dan label 12/16 di kanan; garis penghubung 1px `--border`. Di bawah 1024px hanya label langkah aktif yang tampil dan baris dapat digulir ke samping |
| Tab | Tinggi 40, label 13/18 bobot 500; aktif: teks `--text` dan garis bawah 2px `--primary`; tidak aktif: `--text-muted`, hover `--text`; tab terkunci: ikon `Lock` 14px, `aria-disabled`; tab berstatus usang memiliki titik 8px `--warning` |
| Kartu | Latar `--surface`, tepi `--border`, radius 12, padding 24 (mobile 16). Judul 20/28, subjudul 14/21 `--text-muted`, aksi di kanan bawah. Keadaan "Digantikan": opasitas 60% dan chip "Digantikan" |
| Dialog | Latar `--surface`, tepi `--border`, radius 12, lebar maks 440, padding 24, scrim `--overlay`; judul 20/28, isi 14/21, tombol di kanan (sekunder lalu utama atau bahaya); fokus terjebak di dalam dan kembali ke pemicu saat ditutup |
| Toast | Kanan bawah (desktop) atau tengah bawah (mobile), jarak 16 dari tepi, lebar maks 360, latar `--surface`, tepi `--border`, radius 8, ikon berwarna sesuai jenis dan teks `--text`; hilang otomatis 5 detik (galat 8 detik, dengan tombol tutup); `aria-live` polite (galat assertive) |
| Chip dan lencana | Tinggi 24, padding 0 8, radius penuh, label 12/16 bobot 500, tepi 1px; warna sesuai tabel 2.3 |
| Banner (StaleBanner dan galat) | Padding 12 16, radius 8, tepi kiri 3px, ikon 16px, teks 14/21, tombol aksi di kanan; warna sesuai tabel 2.3 |
| Skeleton | Latar `--secondary`, radius sama dengan elemen yang digantikan, denyut opasitas 1,5 detik (mati bila reduced motion) |
| Keadaan kosong | Lihat bagian 7 |

### 8.5 Konten chat dan kartu alur

| Komponen | Spesifikasi |
|---|---|
| Pesan pengguna | Rata kanan, gelembung `--secondary`, radius 12, padding 12 16, lebar maks 85%, teks 16/24 |
| Pesan AI | Tanpa gelembung, lebar penuh kolom, teks 16/24 dengan gaya markdown bagian 8.6; saat streaming tampil keterangan "Menulis..." 12/16 `--text-muted` |
| Kartu error | Banner galat (8.4) dengan kode, pesan, dan tombol "Coba lagi" |
| FeatureChecklistCard | Judul kartu dan penghitung "N dipilih". Kelompok kategori: judul 13/18 bobot 600 dengan jumlah, tombol pilih semua dan kosongkan (ghost sm). Baris fitur: tinggi minimal 56, padding 12, garis bawah `--border`, grid: checkbox, lalu blok teks (kode 12/16 Mono `--text-muted`, nama 14/21 bobot 600, deskripsi 13/18 `--text-muted`), lalu chip tier dan usaha di kanan; hover latar `--secondary`. Bagian Fitur tambahan: baris checkbox dan input; tombol "Tambah baris" ghost. Kolom catatan: textarea minimal 80. Tombol Kirim utama di kanan bawah kartu |
| StackWizardCard | Penghitung "2 dari 6" 12/16 `--text-muted`; judul 20/28; penjelasan 14/21 `--text-muted`; opsi berupa radio dalam baris berpadding 12 16 radius 8 tepi `--border-strong` (terpilih: tepi 2px `--primary` dan latar `--secondary`; rekomendasi: chip "Disarankan"); opsi "Lainnya" menampilkan input di bawahnya; footer: Kembali (ghost), Berikutnya atau Kirim jawaban (utama) |
| StackConfirmCard | Tabel 8.6 untuk Lapisan, Pilihan, Versi, Alasan; versi dalam Mono 13/20; catatan kompatibilitas sebagai daftar; blok kode perintah instalasi dengan tombol salin; tombol "Setuju dan lanjut" utama |
| StyleOptionsCard | Grid satu kolom (mobile) atau dua kolom (desktop) kartu opsi; tiap opsi: nama 16/24 bobot 600, suasana 13/18, baris swatch 6 kotak 24x24 radius 4 dengan tepi `--border`, pasangan font, layout; opsi terpilih tepi 2px `--primary`; opsi terakhir "Deskripsikan sendiri" berisi textarea |
| CtaCard | Kartu dengan judul, satu kalimat penjelas, dan satu tombol utama |

### 8.6 Panel dokumen dan visual

| Komponen | Spesifikasi |
|---|---|
| Toolbar dokumen | Tinggi 48, border bawah `--border`, padding 0 16; kiri tab, kanan: chip status (Draf `--secondary`, Disetujui `--accent-subtle`, Perlu diperbarui `--warning-subtle`), tombol ikon Salin dan Unduh, tombol "Setujui" utama sm |
| MarkdownView | Padding 24 32 (mobile 16); H1 24/32, H2 20/28, H3 16/24, H4 14/21 (bobot 600); paragraf 16/24 maks 72ch; daftar jarak 4 antar item, indentasi 24; tautan sesuai 2.3; kutipan dengan garis kiri 2px `--border-strong` dan teks `--text-muted`; kode inline Mono 13/20 latar `--secondary` radius 4 padding 2 6; blok kode latar `--secondary` tepi `--border` radius 8 padding 16 dapat digulir ke samping dengan tombol salin ghost 32 di kanan atas; tabel: tepi `--border`, header latar `--secondary` bobot 600, sel padding 8 12, dibungkus kontainer `overflow-x: auto`; daftar isi: kolom 200px di kanan pada lebar panel di atas 720px, lipat di bawahnya |
| Tabel Task | Header tinggi 40 latar `--secondary` label 13/18 bobot 600; baris tinggi 48 dengan garis bawah `--border`; kolom status berisi dropdown chip; ID dalam Mono 13/20; bilah progres tinggi 8 radius penuh latar `--secondary` dengan isi `--accent` dan teks "N dari M selesai" 13/18 |
| Node Graph | Node utama: latar `--primary`, teks `--primary-foreground`, lebar 240. Node task: latar `--surface`, tepi `--border-strong`, radius 8, lebar 220, batang kiri 4px sesuai status (menunggu `--border-strong`, proses `--warning`, selesai `--accent`). Node fitur: latar `--secondary`, lebar 200. Node deskripsi: latar `--surface`, tepi putus-putus `--border-strong`, lebar 260, teks 12/16. Garis: 1,5px `--border-strong`; garis dependensi putus-putus `--text-muted`. Node terfokus atau terpilih: cincin fokus. Kanvas polos `--background` tanpa pola grid; kontrol zoom tombol 40x40. Laci rincian: lebar 360 dari kanan, gaya kartu |
| DesignVisualGuide | Halaman satu kolom (maks 960) berisi bagian berjudul 20/28: Palet (grid swatch 96x72 radius 8 dengan tepi `--border`, nama token 13/18, hex Mono 12/16, lencana kontras), Tipografi (contoh tiap skala), Jarak (batang lebar sesuai nilai), Radius, Bayangan, Gerak, Layout per halaman (kerangka kotak), UI kit (komponen bagian 8). Dirender dalam wadah terisolasi dengan variabel CSS token proyek target, dengan saklar terang/gelap sendiri |
| PromptBlock | Kartu. Kepala: "Step N - Judul" 16/24 bobot 600 dan chip status (Belum `--secondary`, Berjalan `--warning-subtle`, Selesai `--accent-subtle`, Bermasalah `--danger-subtle`). Penjelasan 14/21 `--text-muted`. Blok kode Mono 13/20 latar `--secondary` radius 8 padding 16 tinggi maks 360 dapat digulir; tombol Salin sekunder sm di kanan atas blok (setelah salin berubah menjadi "Tersalin" dengan ikon `Check` selama 2 detik). Baris aksi di bawah: "Ada masalah?" (sekunder sm) dan "Tandai selesai" (ghost sm) |
| FixBranch | Menjorok 24px dari induk dengan garis siku 1px `--border-strong` (vertikal dan horizontal) menuju kartu; kartu memakai gaya PromptBlock dengan chip "Perbaikan N" dan ikon `GitBranch`; ringkasan laporan dapat dilipat (teks 13/18 `--text-muted`) |

## 9. Animasi dan Gerak

| Gerak | Durasi | Easing | Properti |
|---|---|---|---|
| Hover dan perubahan warna | 150ms | ease-out | warna latar, tepi, opasitas |
| Popover dan menu buka | 150ms | ease-out | opasitas, translateY 4px ke 0 |
| Sidebar masuk atau keluar | 200ms | ease-out | translateX dari -100% |
| Scrim | 200ms | ease-out | opasitas |
| Chat bergeser saat panel muncul | 200ms | ease-out | lebar |
| Toast masuk dan keluar | 200ms | ease-out | opasitas, translateY 8px |
| Skeleton | 1500ms berulang | ease-in-out | opasitas 100% ke 60% |
| Cincin mikrofon | 1200ms berulang | ease-out | skala 1 ke 1,6 dan opasitas 40% ke 0 |
| Spinner tombol | 800ms berulang | linear | rotasi |

Easing ease-out = `cubic-bezier(0, 0, 0.2, 1)`. Dilarang: animasi pantul, animasi yang bergerak lebih dari 24px, animasi otomatis pada teks yang sedang dibaca, dan efek paralaks. Dengan `prefers-reduced-motion: reduce`: semua transisi menjadi 0ms (kecuali perubahan warna fokus), animasi berulang dimatikan (skeleton statis, cincin mikrofon statis, spinner diganti teks "Memuat...").

## 10. Responsif

| Breakpoint | Lebar | Perilaku |
|---|---|---|
| Dasar | di bawah 640 | Padding halaman 16; sapaan 32/40; prompt box lebar penuh; dropdown model berlebar penuh (bawah pemicu, dibatasi viewport minus 32); sidebar 85% lebar layar; toast tengah bawah; kartu padding 16; indikator tahap menampilkan label langkah aktif saja |
| `sm` | 640 ke atas | Padding halaman 24; sapaan 44/52 |
| `md` | 768 ke atas | Kartu padding 24; tabel plan dan task tampil dengan semua kolom |
| `lg` | 1024 ke atas | Panel dokumen berdampingan dengan chat (40/60) dan pembatas geser aktif; padding halaman 32; semua label indikator tahap tampil |
| `xl` | 1280 ke atas | Daftar isi dokumen tampil di kolom kanan bila lebar panel di atas 720 |

Di bawah 1024: panel dokumen menjadi lapisan layar penuh (z-index 20) dengan tombol "Dokumen" mengambang di kanan bawah kolom chat dan tombol "Kembali ke chat" di toolbar; pembatas geser tidak ada. Tabel dan blok kode lebar dibungkus kontainer `overflow-x: auto`; halaman tidak pernah menggulir ke samping dari 360px sampai 1920px. Gambar dan lampiran memakai `max-width: 100%`. Area aman perangkat (`env(safe-area-inset-*)`) dihormati pada header dan prompt box yang menempel di dasar.

## 11. Aksesibilitas

### 11.1 Aturan
- Standar: WCAG 2.2 AA. Kontras sesuai tabel 2.4; komponen UI dan tepi interaktif minimal 3:1.
- Fokus: selalu terlihat (cincin 2px `--focus-ring`, offset 2px). Dilarang `outline: none` tanpa pengganti. Urutan fokus mengikuti urutan visual; jebakan fokus hanya di dialog dan popover yang terbuka; fokus kembali ke pemicu saat ditutup.
- Atribut dokumen: `<html lang="id">`; satu `<h1>` per halaman; landmark `header`, `main`, `nav` (sidebar), `aside` (panel dokumen).
- Formulir: setiap kolom memiliki `<label>` terhubung; pesan galat dikaitkan dengan `aria-describedby` dan `aria-invalid`.
- Pembesaran teks sampai 200% tanpa kehilangan konten; target sentuh minimal 40x40.
- Warna bukan satu-satunya penanda; setiap status memiliki ikon atau teks.
- Reduced motion: lihat bagian 9.

### 11.2 Pola ARIA

| Komponen | Pola |
|---|---|
| ModelCombobox | `role="combobox"` pada pemicu dengan `aria-expanded`, `aria-controls`, `aria-activedescendant`; daftar `role="listbox"`, item `role="option"` dengan `aria-selected` |
| Sidebar | `nav` dengan `aria-label="Proyek"`; tombol garis tiga `aria-expanded` dan `aria-controls` |
| StageIndicator | `ol` dengan `aria-label="Tahap proyek"`; langkah aktif `aria-current="step"`; langkah terkunci `aria-disabled` |
| Tab dokumen | `role="tablist"`, `role="tab"`, `role="tabpanel"`; tab terkunci `aria-disabled` dengan deskripsi syarat |
| Segmented control | `role="radiogroup"` dengan `role="radio"` |
| Checklist fitur | Kelompok kategori `fieldset` dan `legend`; checkbox berlabel nama fitur |
| Wizard stack | `role="radiogroup"` berlabel pertanyaan; perubahan pertanyaan dan penghitung diumumkan lewat `aria-live="polite"` |
| Graph | Node `tabindex="0"` dengan `aria-label` (jenis, judul, status); Enter melipat atau membuka; Esc menutup laci; mode Task sebagai padanan non-visual |
| Toast | `role="status"` (informasi) dan `role="alert"` (galat) |
| Streaming dan pembuatan dokumen | Wilayah `aria-live="polite"` mengumumkan "Menulis...", "Selesai", dan hasil pemeriksa kelengkapan (bukan setiap token) |

### 11.3 Peta keyboard

| Tombol | Aksi |
|---|---|
| Tab / Shift+Tab | Pindah fokus maju atau mundur |
| Enter | Kirim prompt (desktop); aktifkan tombol; pilih item dropdown; lipat atau buka node graph |
| Shift+Enter | Baris baru di prompt box |
| Esc | Tutup popover, dialog, sidebar, atau laci; hentikan seleksi |
| Panah atas/bawah | Navigasi item dropdown, opsi wizard, dan opsi menu |
| Panah kiri/kanan | Pindah tab dan segmented control; pan antar node graph terfokus |
| Spasi | Centang atau hapus centang checkbox dan pilih radio |
| Home / End | Item pertama atau terakhir dalam daftar dropdown |

## 12. Aturan Wajib dan Larangan untuk Agent

### 12.1 Wajib
1. Semua warna, radius, jarak, ukuran font, dan durasi diambil dari token di dokumen ini lewat variabel CSS dan utilitas Tailwind yang dipetakan (bagian 12.3). Tidak ada nilai hex, piksel bebas, atau durasi bebas di komponen.
2. Tema ditentukan atribut `data-theme` pada `<html>` ("light" atau "dark"). Server membaca cookie `theme`; bila cookie belum ada, skrip inline kecil di `<head>` menetapkan atribut dari `prefers-color-scheme` dan menulis cookie sehingga tidak ada kedipan.
3. Setiap komponen interaktif mengimplementasikan seluruh keadaan: default, hover, active, focus-visible, disabled, loading (bila berlaku), dan error (bila berlaku).
4. Setiap komponen yang memuat data memiliki keadaan memuat (skeleton), kosong, dan error sesuai PRD 10.4.
5. Dropdown, popover, dialog, tab, dan menu memakai `radix-ui` dan `cmdk` yang distyling sesuai bagian 8; tidak memakai elemen `<select>` atau dialog bawaan browser.
6. Ikon hanya dari `lucide-react` sesuai bagian 7.
7. Semua teks UI berasal dari `src/lib/strings.ts` (Bahasa Indonesia).
8. Semua struktur halaman mengikuti kerangka bagian 5; lebar dan tinggi tetap sesuai tabel 5.1.
9. Setiap halaman diuji pada 360px, 768px, 1280px, dengan tema terang dan gelap.
10. Setiap pasangan warna baru yang muncul wajib lolos kontras bagian 2.4 sebelum dipakai.

### 12.2 Dilarang
1. Gradien, bayangan di luar yang ditetapkan bagian 6, efek blur latar, dan ilustrasi dekoratif.
2. Warna di luar token (termasuk biru tautan bawaan browser, abu acak, dan warna merek pihak ketiga).
3. Teks `--accent`, `--warning`, atau `--danger` di atas `--secondary` atau latar subtle.
4. Mengandalkan warna saja untuk menyampaikan status.
5. Elemen `<select>`, `alert()`, `confirm()`, `prompt()`, dan tooltip bawaan `title` untuk informasi penting.
6. `outline: none` tanpa pengganti fokus yang setara.
7. Animasi pantul, paralaks, atau yang bergerak lebih dari 24px; animasi otomatis pada teks yang sedang dibaca.
8. Ukuran teks di bawah 12px, bobot di luar 400, 500, 600, huruf miring dan kapital semua untuk penekanan.
9. Menambah token, komponen, atau font baru tanpa persetujuan pengguna.
10. Merender HTML mentah dari dokumen atau jawaban AI; menyisipkan gaya inline dengan nilai tetap.

### 12.3 Penerapan token (`src/app/globals.css`)

Periksa dokumentasi Tailwind CSS 4.3.5 untuk sintaks `@custom-variant` dan `@theme inline` sebelum menulis; bentuk akhir harus memetakan semua token berikut.

```css
@import "tailwindcss";

@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));

:root {
  color-scheme: light;
  --background: #FFFFFF;
  --surface: #FFFFFF;
  --secondary: #F2F2F2;
  --border: #E5E5E5;
  --border-strong: #8C8C8C;
  --text: #171717;
  --text-muted: #6B6B6B;
  --primary: #111111;
  --primary-foreground: #FFFFFF;
  --accent: #15803D;
  --accent-subtle: #ECFDF3;
  --warning: #B45309;
  --warning-subtle: #FEF3C7;
  --danger: #DC2626;
  --danger-subtle: #FEE2E2;
  --overlay: rgba(0, 0, 0, 0.40);
  --focus-ring: #15803D;
  --shadow-prompt: 0 1px 2px rgba(0, 0, 0, 0.06);
}

[data-theme="dark"] {
  color-scheme: dark;
  --background: #0D0D0D;
  --surface: #141414;
  --secondary: #1F1F1F;
  --border: #2A2A2A;
  --border-strong: #737373;
  --text: #EDEDED;
  --text-muted: #A3A3A3;
  --primary: #F5F5F5;
  --primary-foreground: #0D0D0D;
  --accent: #4ADE80;
  --accent-subtle: #0F2A1A;
  --warning: #FBBF24;
  --warning-subtle: #2A2005;
  --danger: #F87171;
  --danger-subtle: #2E1212;
  --overlay: rgba(0, 0, 0, 0.60);
  --focus-ring: #4ADE80;
  --shadow-prompt: none;
}

@theme inline {
  --color-background: var(--background);
  --color-surface: var(--surface);
  --color-secondary: var(--secondary);
  --color-border: var(--border);
  --color-border-strong: var(--border-strong);
  --color-text: var(--text);
  --color-text-muted: var(--text-muted);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-accent: var(--accent);
  --color-accent-subtle: var(--accent-subtle);
  --color-warning: var(--warning);
  --color-warning-subtle: var(--warning-subtle);
  --color-danger: var(--danger);
  --color-danger-subtle: var(--danger-subtle);
  --color-overlay: var(--overlay);
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --font-sans: var(--font-geist-sans), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --ease-out: cubic-bezier(0, 0, 0.2, 1);
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

Utilitas jarak yang diizinkan (basis 4px): `1` (4), `2` (8), `3` (12), `4` (16), `6` (24), `8` (32), `12` (48), `16` (64). Radius: `rounded-sm` (checkbox), `rounded-md` (tombol, input, blok kode), `rounded-lg` (kartu, dialog, popover), `rounded-xl` (prompt box), `rounded-full` (chip, tombol kirim). Tema gelap memakai varian `dark:` hanya bila ada perbedaan di luar token.

### 12.4 Daftar periksa UI per step
- [ ] Hanya token dan utilitas yang dipetakan; tidak ada hex atau piksel bebas di komponen.
- [ ] Semua keadaan komponen dan keadaan memuat, kosong, error tersedia.
- [ ] Tema terang dan gelap sama baiknya; tidak ada kedipan saat muat.
- [ ] 360px, 768px, 1280px tanpa gulir samping; target sentuh minimal 40x40.
- [ ] Alur dapat diselesaikan dengan keyboard; fokus terlihat; ARIA sesuai bagian 11.2.
- [ ] Kontras pasangan baru memenuhi bagian 2.4.
- [ ] Reduced motion mematikan semua animasi berulang.
