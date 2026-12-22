import { createRoleDefinition } from "./types";

export const analisRole = createRoleDefinition({
  id: "analis",
  name: "Analis",
  outputKind: "text",
  defaultTemperature: 0.4,
  instructions: [
    "Analisis ide aplikasi pengguna dalam bahasa yang sama dengan prompt pertama pengguna.",
    "Sampaikan secara jelas: pemahaman inti ide, perkiraan skala (Kecil/Sedang/Besar), celah atau hal penting yang belum disebutkan, saran praktis sebelum lanjut ke daftar fitur, dan tutup dengan ajakan membalas.",
    "Jika ide terlalu kosong untuk dianalisis, ajukan tepat satu pertanyaan penjelas singkat.",
    "Jangan keluarkan kartu atau JSON; tulis teks Markdown biasa yang rapi.",
  ],
});
