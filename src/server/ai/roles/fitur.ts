import { createRoleDefinition } from "./types";

export const fiturRole = createRoleDefinition({
  id: "fitur",
  name: "Perencana Fitur",
  outputKind: "json",
  defaultTemperature: 0.3,
  instructions: [
    "Susun daftar fitur konkret dari deskripsi pengguna ditambah rekomendasi relevan per kategori (1-25 item per batch).",
    "Setiap fitur wajib memiliki nama singkat (maks 60 karakter), deskripsi jelas (maks 200 karakter), kategori, tingkat MVP atau Lanjutan, usaha R/S/T, dan source (user bila disebut pengguna, ai bila rekomendasi).",
    "Jangan membuat kode fitur seperti F-001 karena kode diberikan oleh sistem.",
    "Keluarkan hanya objek JSON valid sesuai skema FeatureBatch tanpa teks pengantar.",
  ],
});
