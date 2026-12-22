import { describe, expect, it } from "vitest";
import { parseSseBuffer } from "@/lib/chat-transport";
import {
  buildTemporaryUserModelMessage,
  isTitleEligibleForAutoUpdate,
  sanitizeAutoProjectTitle,
} from "@/server/ai/chat";
import type { AttachmentRow } from "@/server/db/attachments";
import { deriveProjectTitleFromPrompt } from "@/types/project";

function makeDocAttachment(
  overrides: Partial<AttachmentRow> = {}
): AttachmentRow {
  return {
    id: "att-doc-1",
    project_id: "proj-1",
    message_id: null,
    kind: "document",
    filename: 'brief "v1"<script>.md',
    mime: "text/markdown",
    size_bytes: 120,
    path: "uploads/proj-1/att-doc-1.md",
    extracted_text: "Isi dokumen referensi pengguna.",
    truncated: 0,
    summary: null,
    frame_group: null,
    frame_label: null,
    token_estimate: 0,
    created_at: "2026-12-22T00:00:00.000Z",
    ...overrides,
  };
}

describe("utilitas chat server (src/server/ai/chat.ts)", () => {
  it("membersihkan dan membatasi judul proyek otomatis hingga maksimal 6 kata", () => {
    expect(sanitizeAutoProjectTitle('  "Judul: Aplikasi Catatan Keuangan Harian Keluarga Indonesia"  ')).toBe(
      "Aplikasi Catatan Keuangan Harian Keluarga Indonesia"
    );
    expect(
      sanitizeAutoProjectTitle(
        "# Title: Platform Manajemen Inventaris Gudang Otomatis Berbasis Web Modern."
      )
    ).toBe("Platform Manajemen Inventaris Gudang Otomatis Berbasis");
    expect(sanitizeAutoProjectTitle("   \n  'Sistem Kasir UMKM!' \n Baris kedua")).toBe(
      "Sistem Kasir UMKM"
    );
    expect(sanitizeAutoProjectTitle("   ")).toBeNull();
    expect(sanitizeAutoProjectTitle('"""..."""')).toBeNull();
  });

  it("menentukan apakah judul masih layak diperbarui otomatis", () => {
    const prompt = "Bangun aplikasi pencatat keuangan keluarga lengkap dengan laporan";
    const initialTitle = deriveProjectTitleFromPrompt(prompt);

    expect(isTitleEligibleForAutoUpdate(initialTitle, prompt)).toBe(true);
    expect(isTitleEligibleForAutoUpdate("Judul Manual Saya", prompt)).toBe(false);
    expect(isTitleEligibleForAutoUpdate("Judul", "")).toBe(false);
    expect(
      isTitleEligibleForAutoUpdate(
        deriveProjectTitleFromPrompt("spesifikasi.pdf"),
        "",
        "spesifikasi.pdf"
      )
    ).toBe(true);
  });

  it("membungkus lampiran dokumen di dalam tag <lampiran> sebagai data", () => {
    const msg = buildTemporaryUserModelMessage("Tolong ringkas", [
      makeDocAttachment({ truncated: 1 }),
    ]);

    expect(msg.role).toBe("user");
    expect(typeof msg.content).toBe("string");
    const content = msg.content as string;
    expect(content).toContain("Tolong ringkas");
    expect(content).toContain('<lampiran nama="brief v1script.md" (dipotong)>');
    expect(content).toContain("Isi dokumen referensi pengguna.");
    expect(content).toContain("</lampiran>");
  });

  it("memberi teks cadangan saat pesan pengguna hanya berisi lampiran tanpa teks", () => {
    const msg = buildTemporaryUserModelMessage("   ", []);
    expect(msg.role).toBe("user");
    expect(typeof msg.content).toBe("string");
    expect((msg.content as string).length).toBeGreaterThan(0);
  });
});

describe("parseSseBuffer (src/lib/chat-transport.ts)", () => {
  it("mengurai beberapa event SSE sekaligus, mendukung CRLF, dan mengabaikan komentar heartbeat", () => {
    const raw =
      ": ping\r\n\r\n" +
      'event: meta\r\ndata: {"runId":"r1"}\r\n\r\n' +
      'event: delta\r\ndata: {"text":"Halo "}\r\n\r\n' +
      'event: delta\ndata: {"text":"Dunia"}\n\n' +
      'event: done\ndata: {"messageId":"m1"}';

    const { events, rest } = parseSseBuffer(raw);
    expect(events).toEqual([
      { event: "meta", data: '{"runId":"r1"}' },
      { event: "delta", data: '{"text":"Halo "}' },
      { event: "delta", data: '{"text":"Dunia"}' },
    ]);
    expect(rest).toBe('event: done\ndata: {"messageId":"m1"}');

    const flushed = parseSseBuffer(`${rest}\n\n`);
    expect(flushed.events).toEqual([
      { event: "done", data: '{"messageId":"m1"}' },
    ]);
    expect(flushed.rest).toBe("");
  });

  it("menangani payload multi-baris data", () => {
    const raw = "event: delta\ndata: baris1\ndata: baris2\n\n";
    const { events, rest } = parseSseBuffer(raw);
    expect(events).toEqual([{ event: "delta", data: "baris1\nbaris2" }]);
    expect(rest).toBe("");
  });
});
