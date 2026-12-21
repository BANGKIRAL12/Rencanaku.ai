import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLogLine, logger, redactSensitive } from "@/lib/logger";

describe("logger", () => {
  const originalLevel = process.env.LOG_LEVEL;

  afterEach(() => {
    if (originalLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = originalLevel;
    }
  });

  it("meredaksi apiKey, authorization, password, dan cookie secara rekursif", () => {
    const input = {
      runId: "run-123",
      apiKey: "sk-rahasia-123",
      Authorization: "Bearer token-rahasia",
      nested: {
        password: "password-sangat-aman",
        cookie: "rencanaku_session=abc",
        ok: "tetap-tampil",
      },
      list: [{ api_key: "sk-lain" }],
    };

    const output = redactSensitive(input) as Record<string, unknown>;
    expect(output.runId).toBe("run-123");
    expect(output.apiKey).toBe("[REDACTED]");
    expect(output.Authorization).toBe("[REDACTED]");
    expect(output.nested).toEqual({
      password: "[REDACTED]",
      cookie: "[REDACTED]",
      ok: "tetap-tampil",
    });
    expect(output.list).toEqual([{ api_key: "[REDACTED]" }]);
  });

  it("memformat satu baris JSON dengan level, time ISO UTC, msg, dan runId", () => {
    const line = formatLogLine("info", "Permintaan diterima", {
      runId: "run-abc",
      apiKey: "sk-tidak-boleh-tampil",
    });

    expect(line).not.toContain("\n");
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.msg).toBe("Permintaan diterima");
    expect(parsed.runId).toBe("run-abc");
    expect(parsed.apiKey).toBe("[REDACTED]");
    expect(typeof parsed.time).toBe("string");
    expect(Number.isNaN(Date.parse(String(parsed.time)))).toBe(false);
  });

  it("menulis ke stdout dan menghormati LOG_LEVEL", () => {
    const writeSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    process.env.LOG_LEVEL = "warn";
    logger.info("diabaikan");
    expect(writeSpy).not.toHaveBeenCalled();

    logger.warn("dicatat", { password: "rahasia" });
    expect(writeSpy).toHaveBeenCalledTimes(1);
    const written = String(writeSpy.mock.calls[0]?.[0] ?? "");
    expect(written.endsWith("\n")).toBe(true);
    expect(written).not.toContain("rahasia");
    expect(written).toContain("[REDACTED]");
  });
});
