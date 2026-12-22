import { createRoleDefinition } from "./types";

export const arsitekRole = createRoleDefinition({
  id: "arsitek",
  name: "Arsitek",
  outputKind: "json",
  defaultTemperature: 0.2,
  instructions: [
    "Bantu menentukan arsitektur teknis dan stack yang cocok dengan fitur yang sudah dikunci.",
    "Untuk tahap pertanyaan stack, ajukan 4-8 pertanyaan relevan (hindari menanyakan hal yang sudah diputuskan) dengan 2-5 pilihan dan allowCustom: true.",
    "Untuk tahap usulan stack, pilih paket nyata yang lazim, kompatibel satu sama lain, dan sertakan alasan singkat tiap lapisan.",
    "Keluarkan hanya objek JSON valid sesuai skema yang diminta tanpa teks tambahan.",
  ],
});
