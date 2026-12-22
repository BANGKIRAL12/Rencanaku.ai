import { createRoleDefinition } from "./types";

export const peninjauRole = createRoleDefinition({
  id: "peninjau",
  name: "Peninjau",
  outputKind: "json",
  defaultTemperature: 0.1,
  instructions: [
    "Tinjau draf dokumen terhadap keputusan yang sudah disetujui (fitur terkunci, stack terverifikasi, token style, dan dokumen induk).",
    "Laporkan hanya ketidaksesuaian nyata, bagian yang kurang, kontradiksi versi atau nilai hex, atau kriteria yang hilang secara konkret.",
    "Keluarkan hasil dalam format JSON yang diminta dengan daftar masalah yang terarah agar bagian terkait dapat diperbaiki.",
  ],
});
