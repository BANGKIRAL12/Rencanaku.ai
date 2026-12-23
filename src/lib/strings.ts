export const STRINGS = {
  app: {
    name: "Rencanaku.ai",
    logoMark: "R",
    description:
      "Aplikasi web lokal untuk merancang aplikasi dari ide hingga PRD.md, PLAN.md, DESIGN.md, dan prompt untuk AI agent.",
    homeAriaLabel: "Kembali ke beranda Rencanaku.ai",
  },
  common: {
    loading: "Memuat...",
    close: "Tutup",
    cancel: "Batal",
    confirm: "Konfirmasi",
    save: "Simpan",
    delete: "Hapus",
    rename: "Ganti nama",
    back: "Kembali",
    settings: "Pengaturan",
    optional: "Opsional",
  },
  theme: {
    switchToDark: "Ganti ke tema gelap",
    switchToLight: "Ganti ke tema terang",
    lightLabel: "Terang",
    darkLabel: "Gelap",
  },
  header: {
    openSidebar: "Buka sidebar proyek",
    closeSidebar: "Tutup sidebar proyek",
    exportDisabledHint: "Belum ada dokumen untuk diekspor",
  },
  sidebar: {
    navLabel: "Proyek",
    dialogTitle: "Daftar proyek",
    newProject: "Proyek baru",
    emptyTitle: "Belum ada proyek",
    emptyDescription: "Mulai rancang aplikasi pertama dari beranda.",
    loadingLabel: "Memuat daftar proyek",
    loadErrorTitle: "Gagal memuat proyek",
    loadErrorDescription: "Periksa koneksi ke server lokal lalu coba lagi.",
    settings: "Pengaturan",
    projectMenuLabel: (title: string) => `Menu proyek ${title}`,
    renameDialogTitle: "Ganti nama proyek",
    renameDialogDescription:
      "Masukkan nama baru untuk proyek ini (1-120 karakter).",
    renameInputLabel: "Judul proyek",
    renameInputPlaceholder: "Contoh: Aplikasi catatan harian",
    renameEmptyError: "Judul proyek wajib diisi.",
    renameTooLongError: "Judul proyek maksimal 120 karakter.",
    renameSuccess: "Nama proyek diperbarui.",
    renameError: "Gagal mengganti nama proyek.",
    deleteDialogTitle: "Hapus proyek?",
    deleteDialogDescription: (title: string) =>
      `Proyek "${title}" beserta seluruh percakapan, dokumen, dan lampirannya akan dihapus permanen.`,
    deleteSuccess: "Proyek dihapus.",
    deleteError: "Gagal menghapus proyek.",
  },
  home: {
    greeting: "Mau bikin apa?",
    placeholder: "Jelaskan aplikasi yang ingin kamu bangun...",
    gatewayBannerTitle: "Atur gateway dulu",
    gatewayBannerDescription:
      "Simpan Base URL dan API key gateway AI agar kamu bisa mulai membuat proyek.",
    gatewayBannerLink: "Buka Pengaturan",
    submitError: "Gagal membuat proyek baru. Coba lagi.",
  },
  promptBox: {
    inputLabel: "Deskripsi aplikasi",
    sendAria: "Kirim prompt",
    sendingAria: "Mengirim prompt...",
    micAria: "Mulai dikte suara",
    micDisabledTooltip: "Input suara tidak tersedia.",
    gatewayRequiredHint: "Atur gateway di Pengaturan untuk mulai mengirim.",
    maxLengthError: (max: number) =>
      `Maksimal ${max.toLocaleString("id-ID")} karakter.`,
    characterCount: (current: number, max: number) =>
      `${current.toLocaleString("id-ID")} / ${max.toLocaleString("id-ID")}`,
    tokenEstimate: (count: string) => `~${count} token (perkiraan)`,
    hintDesktop: "Enter kirim · Shift+Enter baris baru",
    hintTouch: "Enter baris baru",
  },
  voice: {
    startAria: "Mulai dikte suara",
    startGatewayAria: "Rekam suara untuk transkripsi gateway",
    stopAria: "Hentikan rekaman suara",
    stopAriaWithTime: (duration: string) =>
      `Hentikan rekaman suara (${duration})`,
    transcribingLabel: "Mentranskripsi...",
    recordingAnnouncement: "Merekam suara. Klik lagi untuk berhenti.",
    recordingStoppedAnnouncement: "Rekaman suara dihentikan.",
    insecureContextTooltip: "Butuh HTTPS atau localhost",
    unsupportedBrowserTooltip: "Browser tidak mendukung",
    gatewayModeTooltip: "Rekam suara dan transkripsi lewat gateway",
    webSpeechTooltip: "Dikte suara",
    permissionDeniedTitle: "Izin mikrofon ditolak",
    permissionDeniedDescription:
      "Aktifkan izin mikrofon pada pengaturan browser (ikon gembok di bilah alamat), lalu coba lagi.",
    audioCaptureTitle: "Mikrofon tidak tersedia",
    audioCaptureDescription:
      "Pastikan mikrofon terhubung dan tidak sedang digunakan aplikasi lain.",
    networkErrorTitle: "Koneksi pengenalan suara gagal",
    networkErrorDescription:
      "Periksa koneksi jaringan lalu coba mulai ulang dikte suara.",
    noSpeechTitle: "Tidak ada suara terdeteksi",
    noSpeechDescription: "Coba bicara lebih dekat ke mikrofon lalu ulangi.",
    genericSpeechError: "Gagal mengenali suara. Coba lagi.",
    gatewayUnsupported: "Gateway tidak mendukung transkripsi",
    mediaUnavailableTitle: "Rekaman suara tidak tersedia",
    mediaUnavailableDescription:
      "Browser ini memerlukan HTTPS atau localhost untuk mengakses mikrofon.",
    emptyRecordingError: "Tidak ada audio yang terekam.",
    tooLargeError: "Ukuran rekaman melebihi batas 25 MB.",
    maxDurationReached: "Batas rekaman 120 detik tercapai, mulai mentranskripsi...",
    transcribeFailed: "Gagal mentranskripsi rekaman suara.",
    transcribeEmpty: "Hasil transkripsi kosong.",
    transcribeSuccess: "Transkripsi suara ditambahkan.",
  },
  attachMenu: {
    triggerAria: "Tambah lampiran",
    menuLabel: "Menu lampiran",
    image: "Gambar atau screenshot",
    document: "Dokumen (md, txt, html, pdf, json, csv)",
    video: "Rekaman layar",
    textOnlyTooltip: "Model ini hanya mendukung teks",
    limitReachedTooltip: (max: number) =>
      `Maksimal ${max} lampiran per pesan.`,
    comingSoonTooltip: "Lampiran akan aktif pada langkah berikutnya.",
  },
  attachments: {
    listLabel: "Lampiran pesan",
    uploading: "Mengunggah...",
    truncatedLabel: "dipotong",
    removeAria: (filename: string) => `Hapus lampiran ${filename}`,
    dropHint: "Lepas berkas untuk melampirkan",
    maxCountError: (max: number) => `Maksimal ${max} lampiran per pesan.`,
    imageBlockedByModelError:
      "Hapus gambar atau pilih model yang mendukung gambar",
    textOnlyError: "Model ini hanya mendukung teks",
    uploadError: "Gagal mengunggah lampiran.",
    deleteError: "Gagal menghapus lampiran.",
  },
  videoFrames: {
    dialogTitle: "Ekstrak frame rekaman layar",
    dialogDescription: (filename: string) =>
      `Video "${filename}" akan diproses di browser. Hanya frame gambar yang diunggah; video asli tidak dikirim atau disimpan.`,
    frameCountLabel: "Jumlah frame",
    frameCountHint:
      "Pilih antara 4 sampai 24 frame berjarak merata (default dari Pengaturan).",
    frameCountRangeError: "Jumlah frame harus antara 4 dan 24.",
    frameSpecHint: "JPEG kualitas 0,8 · sisi terpanjang maks 1280px",
    startButton: "Ekstrak frame",
    cancelButton: "Batal",
    extractingTitle: "Memproses rekaman layar",
    extractingProgress: (current: number, total: number, label: string) =>
      `Frame ${current} dari ${total} · ${label}`,
    uploadingProgress: (current: number, total: number, label: string) =>
      `Mengunggah ${current} dari ${total} · ${label}`,
    cleaningUp: "Membatalkan dan membersihkan frame...",
    unsupportedCodecError:
      "Format video tidak didukung browser, gunakan MP4 (H.264) atau WebM",
    invalidDurationError:
      "Durasi video tidak dapat dibaca. Gunakan MP4 (H.264) atau WebM.",
    canvasError: "Gagal mengambil gambar frame dari video di browser.",
    unsupportedFileTypeError:
      "Tipe berkas video tidak didukung. Gunakan MP4, WebM, atau MOV.",
    cancelledToast: "Ekstraksi rekaman layar dibatalkan.",
    successToast: (count: number) => `${count} frame berhasil ditambahkan.`,
    errorTitle: "Gagal mengekstrak video",
    groupChipTitle: (count: number) => `Rekaman layar (${count} frame)`,
    groupListLabel: (count: number) => `Daftar ${count} frame rekaman layar`,
    groupToggleAria: (count: number, expanded: boolean) =>
      expanded
        ? `Tutup daftar ${count} frame`
        : `Lihat daftar ${count} frame`,
    groupRemoveAria: (count: number) => `Hapus grup ${count} frame`,
    frameLabel: (index: number, total: number, timestamp: string) =>
      `frame ${index}/${total} (${timestamp})`,
    removeFrameAria: (label: string) => `Hapus ${label}`,
    videoCountLabel: (count: number) => `${count} frame`,
  },
  modelCombobox: {
    triggerAria: "Pilih model AI",
    placeholder: "Pilih model",
    noGateway: "Gateway belum diatur",
    searchPlaceholder: "Cari model...",
    searchLabel: "Cari model",
    clearSearchAria: "Hapus pencarian model",
    listboxLabel: "Daftar model AI",
    loadingLabel: "Memuat daftar model",
    emptySearch: "Model tidak ditemukan",
    emptyList: "Belum ada model tersedia",
    errorTitle: "Gagal memuat daftar model",
    retryButton: "Coba lagi",
    imageBadge: "Gambar",
    unavailableLabel: "Tidak tersedia",
    activeLabel: "Aktif",
  },
  login: {
    title: "Masuk",
    subtitle: "Masukkan password bersama untuk membuka Rencanaku.ai.",
    setupTitle: "Buat password",
    setupSubtitle:
      "Buat password bersama untuk mengamankan aplikasi ini. Minimal 10 karakter.",
    passwordLabel: "Password",
    passwordPlaceholder: "Masukkan password",
    newPasswordPlaceholder: "Minimal 10 karakter",
    confirmLabel: "Konfirmasi password",
    confirmPlaceholder: "Ulangi password",
    submitLogin: "Masuk",
    submitSetup: "Buat password",
    passwordHint: "Minimal 10 karakter.",
    alreadyConfiguredNotice:
      "Password sudah dibuat di tab lain. Silakan masuk.",
    networkError: "Tidak dapat terhubung ke server. Coba lagi.",
    minLengthError: "Password minimal 10 karakter.",
    confirmMismatchError: "Konfirmasi password tidak sama.",
    passwordRequiredError: "Password wajib diisi.",
    backHome: "Kembali ke beranda",
  },
  settings: {
    title: "Pengaturan",
    subtitle: "Konfigurasi aplikasi dikelompokkan per bagian di bawah ini.",
    loadErrorTitle: "Gagal memuat pengaturan",
    loadErrorDescription: "Periksa koneksi ke server lokal lalu coba lagi.",
    loadingLabel: "Memuat pengaturan",
    sections: {
      gateway: {
        title: "Gateway",
        description: "Endpoint dan API key gateway AI kompatibel OpenAI.",
      },
      model: {
        title: "Model",
        description: "Daftar model, kemampuan gambar, dan perkiraan harga.",
      },
      search: {
        title: "Pencarian web",
        description: "Referensi web opsional untuk tahap analisis dan verifikasi.",
      },
      general: {
        title: "Umum",
        description: "Bahasa suara, frame video, anggaran konteks, dan tinjauan otomatis.",
      },
      security: {
        title: "Keamanan",
        description: "Ubah password bersama untuk mengakses aplikasi.",
      },
      backup: {
        title: "Cadangan",
        description: "Unduh dan pulihkan cadangan database serta lampiran lokal.",
      },
    },
    gateway: {
      nameLabel: "Nama gateway",
      namePlaceholder: "Contoh: Gateway Utama",
      nameHint: "Label untuk mengenali endpoint yang digunakan.",
      baseUrlLabel: "Base URL",
      baseUrlPlaceholder: "https://host/v1",
      baseUrlHint:
        "Wajib diawali http:// atau https:// (localhost diizinkan). Garis miring di akhir akan dinormalkan.",
      baseUrlRequiredError:
        "Base URL wajib diisi dengan awalan http:// atau https://.",
      apiKeyLabel: "API key",
      apiKeyPlaceholder: "Masukkan API key baru",
      apiKeyStoredPlaceholder: "Biarkan kosong untuk mempertahankan key lama",
      apiKeySavedHint: (last4: string | null) =>
        last4
          ? `Key tersimpan (berakhiran ${last4}). Kosongkan kolom untuk mempertahankan key lama.`
          : "Key tersimpan terenkripsi. Kosongkan kolom untuk mempertahankan key lama.",
      apiKeyEmptyHint:
        "Key dienkripsi di server lokal dan tidak pernah ditampilkan kembali ke browser.",
      apiKeyStatusSaved: (last4: string | null) =>
        last4 ? `Tersimpan · ••••${last4}` : "Tersimpan",
      apiKeyStatusEmpty: "Belum diatur",
      clearApiKey: "Hapus key",
      clearApiKeyTitle: "Hapus API key gateway?",
      clearApiKeyDescription:
        "API key tersimpan akan dihapus dari server dan cache daftar model akan dikosongkan.",
      clearApiKeySuccess: "API key gateway dihapus.",
      testModelLabel: "Model untuk tes",
      testModelPlaceholder: "Contoh: gpt-4o-mini",
      testModelHint:
        "Dipakai saat menekan tombol Tes model sebelum daftar model tersedia.",
      testModelRequiredError: "Masukkan ID model terlebih dahulu.",
      testConnection: "Tes koneksi",
      testModel: "Tes model",
      testConnectionSuccess: (count: number) =>
        `Terhubung, ${count} model ditemukan.`,
      testModelSuccess: (modelId: string, latencyMs: number) =>
        `Model ${modelId} merespons dalam ${latencyMs} ms.`,
      saveSuccess: "Pengaturan gateway disimpan.",
      saveSuccessCacheCleared:
        "Pengaturan gateway disimpan dan cache model dikosongkan.",
      saveError: "Gagal menyimpan pengaturan gateway.",
      testError: "Gagal menjalankan pengujian gateway.",
    },
    model: {
      refreshButton: "Muat ulang daftar",
      refreshSuccess: (count: number) =>
        `Daftar model diperbarui (${count} model).`,
      refreshWarningTitle: "Menampilkan daftar model dari cache",
      refreshError: "Gagal memuat ulang daftar model.",
      searchLabel: "Cari model",
      searchPlaceholder: "Cari nama atau ID model...",
      clearSearchAria: "Hapus pencarian model",
      countSummary: (shown: number, total: number) =>
        shown === total
          ? `${total} model`
          : `${shown} dari ${total} model`,
      availableSummary: (available: number, unavailable: number) =>
        unavailable > 0
          ? `${available} tersedia · ${unavailable} tidak tersedia`
          : `${available} tersedia`,
      fromCacheLabel: "Dari cache",
      gatewayMissingTitle: "Gateway belum diatur",
      gatewayMissingDescription:
        "Isi dan simpan Base URL pada bagian Gateway di atas untuk memuat daftar model.",
      emptyTitle: "Belum ada model",
      emptyDescription:
        "Tekan Muat ulang daftar untuk mengambil model dari gateway.",
      searchEmptyTitle: "Model tidak ditemukan",
      searchEmptyDescription: (query: string) =>
        `Tidak ada model yang cocok dengan "${query}".`,
      loadErrorTitle: "Gagal memuat daftar model",
      loadingLabel: "Memuat daftar model",
      supportsImageLabel: "Mendukung gambar",
      supportsImageAria: (name: string) =>
        `Mendukung gambar untuk model ${name}`,
      imageBadge: "Gambar",
      manualBadge: "Manual",
      autoBadge: "Otomatis",
      unavailableBadge: "Tidak tersedia",
      defaultBadge: "Default",
      setDefaultButton: "Jadikan default",
      setDefaultSuccess: (name: string) =>
        `Model default diubah ke ${name}.`,
      setDefaultError: "Gagal menyimpan model default.",
      priceInLabel: "Harga masuk (USD / 1 juta token)",
      priceOutLabel: "Harga keluar (USD / 1 juta token)",
      pricePlaceholder: "Opsional",
      priceInvalidError: "Masukkan angka 0 atau lebih (maksimal 10000).",
      savePricesButton: "Simpan harga",
      savePricesSuccess: (name: string) =>
        `Pengaturan harga ${name} disimpan.`,
      saveModelError: "Gagal menyimpan pengaturan model.",
      imageUpdateSuccess: (name: string, enabled: boolean) =>
        enabled
          ? `Model ${name} ditandai mendukung gambar (manual).`
          : `Model ${name} ditandai teks saja (manual).`,
    },
    general: {
      speechLangLabel: "Bahasa suara default",
      speechLangPlaceholder: "id-ID",
      speechLangHint: "Kode bahasa BCP-47 untuk input suara (contoh: id-ID, en-US).",
      speechLangInvalidError:
        "Format bahasa suara tidak valid (contoh: id-ID atau en-US).",
      transcriptionModelLabel: "Model transkripsi gateway",
      transcriptionModelPlaceholder: "whisper-1",
      transcriptionModelHint:
        "Kosongkan untuk menonaktifkan transkripsi audio lewat gateway.",
      frameCountLabel: "Jumlah frame video default",
      frameCountHint: "Rentang 4 sampai 24 frame per rekaman layar (default 12).",
      frameCountRangeError: "Jumlah frame harus antara 4 dan 24.",
      contextBudgetLabel: "Anggaran konteks input (token)",
      contextBudgetHint:
        "Rentang 4000 sampai 200000 token per panggilan AI (default 24000).",
      contextBudgetRangeError:
        "Anggaran konteks harus antara 4000 dan 200000 token.",
      autoReviewLabel: "Tinjau dokumen otomatis",
      autoReviewDescription:
        "Menjalankan satu putaran tinjauan tambahan setelah pemeriksa kelengkapan selesai.",
      showCostLabel: "Tampilkan perkiraan biaya",
      showCostDescription:
        "Menampilkan perkiraan biaya token pada header proyek bila harga model tersedia.",
      saveSuccess: "Pengaturan umum disimpan.",
      saveError: "Gagal menyimpan pengaturan umum.",
    },
    security: {
      currentLabel: "Password saat ini",
      currentPlaceholder: "Masukkan password saat ini",
      currentRequiredError: "Password saat ini wajib diisi.",
      nextLabel: "Password baru",
      nextPlaceholder: "Minimal 10 karakter",
      nextHint:
        "Minimal 10 karakter. Sesi perangkat lain akan otomatis berakhir setelah password diubah.",
      confirmLabel: "Konfirmasi password baru",
      confirmPlaceholder: "Ulangi password baru",
      saveSuccess: "Password berhasil diubah.",
      saveError: "Gagal mengubah password.",
    },
    sectionPending: "Formulir bagian ini disiapkan pada langkah berikutnya.",
  },
  project: {
    untitled: "Proyek tanpa judul",
    stageNavLabel: "Tahap proyek",
    stages: {
      analisis: "Analisis",
      fitur: "Fitur",
      stack: "Stack",
      verifikasi: "Verifikasi",
      style: "Style",
      prd: "PRD",
      plan: "PLAN",
      design: "DESIGN",
      prompts: "Prompt",
    },
    workspaceEmptyTitle: "Ruang kerja proyek",
    workspaceEmptyDescription:
      "Kolom percakapan, indikator tahap, dan panel dokumen disiapkan pada langkah berikutnya.",
    notFoundTitle: "Proyek tidak ditemukan",
    notFoundDescription:
      "Proyek yang kamu cari mungkin sudah dihapus atau tautannya tidak valid.",
    backToHome: "Kembali ke beranda",
    renameAria: "Ganti nama proyek",
    renameSaveAria: "Simpan nama proyek",
    renamePlaceholder: "Nama proyek",
    renameError: "Gagal mengganti nama proyek.",
    renameEmptyError: "Judul proyek wajib diisi.",
    tokenPlaceholder: (count: string, estimated: boolean) =>
      estimated ? `${count} token (perkiraan)` : `${count} token`,
    tokenWithCost: (tokensText: string, costText: string) =>
      `${tokensText} · ${costText}`,
    stageLockedHint: "Tahap belum terbuka",
    stageCompletedAria: (label: string) => `${label} (selesai)`,
    stageActiveAria: (label: string) => `${label} (sedang berjalan)`,
    stageLockedAria: (label: string) => `${label} (terkunci)`,
    stageAdvancedAnnouncement: (label: string) =>
      `Tahap berpindah ke ${label}.`,
  },
  chat: {
    threadLabel: "Percakapan proyek",
    userLabel: "Kamu",
    assistantLabel: "Rencanaku.ai",
    writing: "Menulis...",
    writingFinishedAnnouncement: "Jawaban selesai ditulis.",
    stoppedLabel: "Dihentikan",
    stoppedAnnouncement: "Jawaban dihentikan.",
    errorTitle: "Gagal memproses jawaban",
    errorAnnouncement: (message: string) => `Terjadi galat: ${message}`,
    scrollToBottom: "Ke bawah",
    retryAria: "Coba lagi",
    copyCode: "Salin kode",
    copiedCode: "Tersalin",
    placeholder: "Tulis balasan atau arahan untuk proyek ini...",
    loadingLabel: "Memuat percakapan",
    cancelError: "Gagal menghentikan proses AI.",
    actionError: "Gagal memproses aksi tahap.",
    runInProgressError: "Masih ada proses AI yang sedang berjalan pada proyek ini.",
    emptyTitle: "Mulai percakapan",
    emptyDescription: "Kirim ide atau pertanyaan pertama untuk merancang aplikasi ini.",
  },
  actions: {
    newProject: "Proyek baru",
    send: "Kirim",
    stop: "Stop",
    retry: "Coba lagi",
    copy: "Salin",
    copied: "Tersalin",
    approve: "Setujui",
    markDone: "Tandai selesai",
    reportIssue: "Ada masalah?",
    proceedToFeatures: "Lanjut ke daftar fitur",
    confirmFeatures: "Konfirmasi fitur",
    editAgain: "Ubah lagi",
    next: "Berikutnya",
    submitAnswers: "Kirim jawaban",
    approveStack: "Setuju dan lanjut",
    generatePrd: "Buat PRD",
    generatePlan: "Buat PLAN",
    generateDesign: "Buat DESIGN.md",
    generatePrompts: "Buat prompt",
    exportZip: "Ekspor",
    autoUpdate: "Perbarui otomatis",
    ignore: "Abaikan",
  },
  badges: {
    mvp: "MVP",
    advanced: "Lanjutan",
    waiting: "Menunggu",
    inProgress: "Proses",
    done: "Selesai",
    stale: "Perlu diperbarui",
    error: "Galat",
  },
  featureCard: {
    title: "Daftar fitur",
    loadingTitle: "Menyusun daftar fitur...",
    loadingDefaultLabel: "Menyiapkan kategori fitur",
    subtitle: (total: number, scaleLabel: string) =>
      `${total} fitur · Skala ${scaleLabel}`,
    selectedCount: (count: number) => `${count} dipilih`,
    categoryCount: (selected: number, total: number) => `${selected}/${total}`,
    selectAll: "Pilih semua",
    clearAll: "Kosongkan",
    selectAllAria: (category: string) => `Pilih semua fitur di ${category}`,
    clearAllAria: (category: string) => `Kosongkan pilihan fitur di ${category}`,
    sourceUserLabel: "Dari kamu",
    effortLabel: (effort: "R" | "S" | "T") => {
      if (effort === "R") return "Usaha Ringan";
      if (effort === "T") return "Usaha Tinggi";
      return "Usaha Sedang";
    },
    effortShort: (effort: "R" | "S" | "T") => `Usaha ${effort}`,
    supersededBadge: "Digantikan",
    supersededHint:
      "Kartu ini telah digantikan oleh daftar fitur terbaru dan hanya dapat dibaca.",
    submittedBadge: "Terkirim",
    submittedHint:
      "Pilihan fitur dari kartu ini sudah disimpan.",
    extrasTitle: "Fitur tambahan",
    extrasDescription:
      "Tambahkan fitur lain yang belum ada di daftar (baris kosong akan diabaikan).",
    extrasPlaceholder: "Contoh: Ekspor laporan ke format Excel",
    extrasInputAria: (index: number) => `Nama fitur tambahan ${index + 1}`,
    extrasCheckboxAria: (index: number) =>
      `Pilih fitur tambahan ${index + 1}`,
    extrasRemoveAria: (index: number) =>
      `Hapus baris fitur tambahan ${index + 1}`,
    addExtraRow: "Tambah baris",
    extraCharCount: (current: number, max: number) => `${current}/${max}`,
    noteLabel: "Catatan untuk AI",
    notePlaceholder: "Contoh: F-007 ubah sedikit jadi bisa filter per minggu...",
    noteHint:
      "Gunakan kode fitur bila ingin meminta perubahan spesifik sebelum konfirmasi akhir.",
    emptySelectionHint: "Pilih minimal 1 fitur untuk mengirim.",
    savedStatus: "Tersimpan",
    savingStatus: "Menyimpan...",
    retryingStatus: (attempt: number, max: number) =>
      `Belum tersimpan, mencoba lagi (${attempt}/${max})...`,
    saveErrorStatus: "Gagal menyimpan otomatis.",
    saveRetryButton: "Coba lagi",
    submitError: "Gagal mengirim pilihan fitur.",
    submitSuccessToast: (count: number) =>
      `${count} fitur terpilih berhasil disimpan.`,
  },
  featureFinalCard: {
    title: "Ringkasan fitur final",
    loadingTitle: "Menyusun ringkasan fitur final...",
    loadingDefaultLabel: "Menerapkan catatan pada daftar fitur",
    subtitle: (totalSelected: number, totalCategories: number) =>
      `${totalSelected} fitur terpilih · ${totalCategories} kategori`,
    categoryCount: (count: number) => `${count} fitur`,
    supersededBadge: "Digantikan",
    supersededHint:
      "Ringkasan ini telah digantikan oleh revisi terbaru dan hanya dapat dibaca.",
    confirmedBadge: "Dikonfirmasi",
    confirmedHint:
      "Fitur final sudah dikunci dan menjadi acuan tahap berikutnya.",
    changesTitle: (count: number) => `Perubahan yang diterapkan (${count})`,
    noChanges:
      "Tidak ada perubahan tambahan pada daftar fitur yang kamu pilih.",
    changeUpdatedBadge: "Diubah",
    changeAddedBadge: "Ditambahkan",
    sourceUserLabel: "Dari kamu",
    effortShort: (effort: "R" | "S" | "T") => `Usaha ${effort}`,
    noteSummaryLabel: "Ringkasan catatan",
    confirmHint:
      "Setelah dikonfirmasi, fitur akan dikunci dan tahap berpindah ke Stack.",
    editAgainHint:
      "Tulis perubahan yang diinginkan pada kolom prompt di bawah.",
    confirmError: "Gagal mengonfirmasi fitur final.",
    confirmSuccessToast: (count: number) =>
      `${count} fitur final dikonfirmasi dan dikunci.`,
  },
  stackWizard: {
    loadingTitle: "Menyusun pertanyaan stack...",
    loadingDefaultLabel: "Menyiapkan wizard pemilihan teknologi",
    counter: (current: number, total: number) => `${current} dari ${total}`,
    answeredProgress: (answered: number, total: number) =>
      `${answered}/${total} terjawab`,
    questionAnnouncement: (current: number, total: number, title: string) =>
      `Pertanyaan ${current} dari ${total}: ${title}`,
    recommendedBadge: "Disarankan",
    customOptionLabel: "Lainnya",
    customOptionDescription: "Tulis pilihan stack atau catatan sendiri.",
    customInputLabel: (questionTitle: string) =>
      `Jawaban lainnya untuk: ${questionTitle}`,
    customInputPlaceholder: "Tulis pilihan yang kamu inginkan...",
    customRequiredHint: "Isi jawaban lainnya agar dapat melanjutkan.",
    customCharCount: (current: number, max: number) => `${current}/${max}`,
    answerRequiredHint: "Pilih satu jawaban untuk melanjutkan.",
    incompleteAllHint: "Lengkapi semua pertanyaan sebelum mengirim.",
    supersededBadge: "Digantikan",
    supersededHint:
      "Wizard stack ini telah digantikan oleh pertanyaan terbaru dan hanya dapat dibaca.",
    submittedBadge: "Terkirim",
    submittedHint:
      "Jawaban stack sudah disimpan dan tahap berpindah ke Verifikasi.",
    submittedSummaryTitle: "Ringkasan jawaban stack",
    savedStatus: "Tersimpan",
    savingStatus: "Menyimpan...",
    retryingStatus: (attempt: number, max: number) =>
      `Belum tersimpan, mencoba lagi (${attempt}/${max})...`,
    saveErrorStatus: "Gagal menyimpan otomatis.",
    saveRetryButton: "Coba lagi",
    submitError: "Gagal mengirim jawaban wizard stack.",
    submitSuccessToast: (count: number) =>
      `${count} jawaban stack tersimpan.`,
  },
  stackConfirm: {
    title: "Konfirmasi stack dan versi",
    loadingTitle: "Memverifikasi stack dan versi...",
    loadingDefaultLabel: "Mengecek registry paket dan kompatibilitas",
    verifiedBadge: "Terverifikasi",
    warningBadge: "Perlu perhatian",
    unverifiedBadge: "Tidak terverifikasi",
    unreachableBadge: "Registry tidak terjangkau",
    supersededBadge: "Digantikan",
    supersededHint:
      "Kartu konfirmasi ini telah digantikan oleh verifikasi terbaru dan hanya dapat dibaca.",
    approvedBadge: "Disetujui",
    approvedHint:
      "Stack sudah disimpan dan tahap proyek berpindah ke Style.",
    runtimeLabel: "Runtime",
    packageManagerLabel: "Package manager",
    tableCaption: "Daftar komponen stack dan versi terverifikasi",
    colLayer: "Lapisan",
    colChoice: "Pilihan",
    colVersion: "Versi",
    colReason: "Alasan",
    resolvedFromLabel: (fromVer: string) => `dari ${fromVer}`,
    routesTitle: "Rute halaman",
    installCommandTitle: "Perintah instalasi",
    copyCommandAria: "Salin perintah instalasi",
    notesTitle: "Catatan kompatibilitas",
    unreachableBannerTitle: "Registry paket tidak dapat dijangkau",
    unreachableBannerDescription:
      "Coba verifikasi ulang atau lanjutkan dengan penanda tidak terverifikasi.",
    continueUnverifiedButton: "Lanjut tanpa verifikasi",
    changeHint:
      "Perubahan lewat kolom prompt di bawah hanya memverifikasi ulang paket yang berubah.",
    approveError: "Gagal menyetujui stack.",
    retryError: "Gagal memverifikasi ulang stack.",
    continueUnverifiedError: "Gagal melanjutkan tanpa verifikasi.",
    approveSuccessToast: (count: number) =>
      `${count} komponen stack disimpan dan disetujui.`,
    retrySuccessToast: "Verifikasi ulang stack selesai.",
    continueUnverifiedToast: "Stack dilanjutkan dengan penanda tidak terverifikasi.",
  },
  toast: {
    regionLabel: "Notifikasi",
    dismiss: "Tutup notifikasi",
  },
} as const;
