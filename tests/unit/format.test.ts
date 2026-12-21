import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "@/lib/format";

describe("formatRelativeTime", () => {
  const base = new Date("2026-12-20T12:00:00.000Z");

  it("mengembalikan 'Baru saja' untuk waktu kurang dari satu menit atau sedikit di masa depan", () => {
    expect(formatRelativeTime("2026-12-20T11:59:30.000Z", base)).toBe(
      "Baru saja"
    );
    expect(formatRelativeTime("2026-12-20T12:00:05.000Z", base)).toBe(
      "Baru saja"
    );
  });

  it("memformat menit, jam, hari, bulan, dan tahun lalu dalam Bahasa Indonesia", () => {
    expect(formatRelativeTime("2026-12-20T11:45:00.000Z", base)).toBe(
      "15 menit lalu"
    );
    expect(formatRelativeTime("2026-12-20T10:00:00.000Z", base)).toBe(
      "2 jam lalu"
    );
    expect(formatRelativeTime("2026-12-17T12:00:00.000Z", base)).toBe(
      "3 hari lalu"
    );
    expect(formatRelativeTime("2026-10-15T12:00:00.000Z", base)).toBe(
      "2 bulan lalu"
    );
    expect(formatRelativeTime("2024-12-15T12:00:00.000Z", base)).toBe(
      "2 tahun lalu"
    );
  });

  it("mengembalikan string kosong untuk tanggal tidak valid", () => {
    expect(formatRelativeTime("bukan-tanggal", base)).toBe("");
  });
});
