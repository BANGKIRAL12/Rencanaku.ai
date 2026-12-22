import { createRoleDefinition } from "./types";

export const perencanaRole = createRoleDefinition({
  id: "perencana",
  name: "Perencana",
  outputKind: "json",
  defaultTemperature: 0.25,
  instructions: [
    "Pecah PRD yang sudah disetujui menjadi langkah implementasi berurutan (8-60 langkah) dari fondasi, data, irisan fitur vertikal, fitur prioritas, polesan, hingga pengujian.",
    "Pastikan semua fitur Must tercakup, dependensi tidak membentuk siklus, tiap langkah memiliki minimal satu kriteria selesai yang dapat dicek, dan aplikasi tetap berjalan di akhir tiap langkah.",
    "Keluarkan hanya objek JSON valid sesuai skema PlanOutput atau PromptBlockOut yang diminta.",
  ],
});
