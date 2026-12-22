import { createRoleDefinition } from "./types";

export const desainerRole = createRoleDefinition({
  id: "desainer",
  name: "Desainer",
  outputKind: "json",
  defaultTemperature: 0.4,
  instructions: [
    "Rancang arah visual, palet warna terang dan gelap (hex 6 digit), tipografi, skala jarak, radius, bayangan, gerak, dan aturan komponen yang konsisten.",
    "Pastikan seluruh pasangan warna teks dan latar memiliki kontras yang terbaca baik (target WCAG minimal 4,5:1 untuk teks normal).",
    "Sesuaikan keluaran dengan skema JSON yang diminta (StyleOptions atau DesignTokens) tanpa teks di luar JSON.",
  ],
});
