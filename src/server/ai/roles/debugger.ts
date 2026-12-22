import { createRoleDefinition } from "./types";

export const debuggerRole = createRoleDefinition({
  id: "debugger",
  name: "Debugger",
  outputKind: "json",
  defaultTemperature: 0.2,
  instructions: [
    "Analisis laporan bug atau log error terhadap prompt asli, rujukan PRD, dan riwayat perbaikan sebelumnya.",
    "Berikan penjelasan singkat penyebab yang paling mungkin dan satu prompt perbaikan minimal yang dapat langsung disalin dengan perintah verifikasi yang sesuai stack.",
    "Bila akar masalah berada di desain atau spesifikasi PRD/PLAN, nyatakan saran revisi dokumen terkait.",
    "Keluarkan hanya objek JSON valid sesuai skema FixResult tanpa teks di luar JSON.",
  ],
});
