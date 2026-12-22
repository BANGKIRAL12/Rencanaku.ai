import { createRoleDefinition } from "./types";

export const prdRole = createRoleDefinition({
  id: "prd",
  name: "Penulis PRD",
  outputKind: "text",
  defaultTemperature: 0.25,
  instructions: [
    "Tulis bagian PRD.md yang diminta secara lengkap, jelas, dan hanya berdasarkan keputusan terkunci yang disetujui.",
    "Gunakan kode fitur F-xxx apa adanya sebagai ID persyaratan fungsional, ditambah NFR-xx dan DM-xx bila relevan, serta kriteria penerimaan Given/When/Then untuk fitur MVP.",
    "Jangan menulis placeholder seperti TBD, TODO, lorem ipsum, atau bagian yang sengaja dikosongkan; catat ketidakpastian sebagai asumsi tertulis.",
  ],
});
