import { describe, expect, it } from "vitest";
import {
  buildFrameFilename,
  clampFrameCount,
  computeFrameTimestamps,
  computeScaledFrameSize,
  countLogicalAttachmentSlots,
  formatFrameLabel,
  formatTimestampMmSs,
  isSupportedVideoContainer,
  isValidFrameCount,
  isVideoFile,
  VideoFrameError,
} from "@/lib/video-frames";
import { STRINGS } from "@/lib/strings";

describe("unit ekstraksi frame rekaman layar", () => {
  it("menghitung 12 timestamp berjarak merata untuk video 2 menit (120 detik)", () => {
    const timestamps = computeFrameTimestamps(120, 12);
    expect(timestamps).toHaveLength(12);
    expect(timestamps).toEqual([
      5, 15, 25, 35, 45, 55, 65, 75, 85, 95, 105, 115,
    ]);

    const labels = timestamps.map((ts, index) =>
      formatFrameLabel(index + 1, timestamps.length, ts)
    );
    expect(labels[0]).toBe("frame 1/12 (00:05)");
    expect(labels[5]).toBe("frame 6/12 (00:55)");
    expect(labels[6]).toBe("frame 7/12 (01:05)");
    expect(labels[11]).toBe("frame 12/12 (01:55)");
  });

  it("menjaga timestamp tetap di bawah durasi video sangat pendek", () => {
    const timestamps = computeFrameTimestamps(0.4, 4);
    expect(timestamps).toHaveLength(4);
    for (const ts of timestamps) {
      expect(ts).toBeGreaterThanOrEqual(0);
      expect(ts).toBeLessThan(0.4);
    }
    expect(timestamps[0]).toBeLessThan(timestamps[3]!);
  });

  it("menolak durasi tidak valid atau nol", () => {
    expect(() => computeFrameTimestamps(0, 12)).toThrow(VideoFrameError);
    expect(() => computeFrameTimestamps(-5, 12)).toThrow(VideoFrameError);
    expect(() => computeFrameTimestamps(Number.POSITIVE_INFINITY, 12)).toThrow(
      VideoFrameError
    );
    expect(() => computeFrameTimestamps(Number.NaN, 12)).toThrow(
      VideoFrameError
    );
  });

  it("memvalidasi dan membatasi jumlah frame pada rentang 4 sampai 24", () => {
    expect(isValidFrameCount(3)).toBe(false);
    expect(isValidFrameCount(4)).toBe(true);
    expect(isValidFrameCount(12)).toBe(true);
    expect(isValidFrameCount(24)).toBe(true);
    expect(isValidFrameCount(25)).toBe(false);
    expect(isValidFrameCount(12.5)).toBe(false);

    expect(clampFrameCount(1)).toBe(4);
    expect(clampFrameCount(12.4)).toBe(12);
    expect(clampFrameCount(99)).toBe(24);
    expect(clampFrameCount(Number.NaN)).toBe(12);
  });

  it("memformat timestamp mm:ss dan label frame sesuai spesifikasi", () => {
    expect(formatTimestampMmSs(0)).toBe("00:00");
    expect(formatTimestampMmSs(9.9)).toBe("00:09");
    expect(formatTimestampMmSs(60)).toBe("01:00");
    expect(formatTimestampMmSs(125)).toBe("02:05");
    expect(formatTimestampMmSs(3661)).toBe("61:01");
    expect(formatTimestampMmSs(-10)).toBe("00:00");

    expect(formatFrameLabel(3, 12, 25)).toBe("frame 3/12 (00:25)");
    expect(formatFrameLabel(12, 12, 115)).toBe("frame 12/12 (01:55)");
    expect(STRINGS.videoFrames.unsupportedCodecError).toBe(
      "Format video tidak didukung browser, gunakan MP4 (H.264) atau WebM"
    );
  });

  it("mengecilkan resolusi frame dengan sisi terpanjang maks 1280px tanpa memperbesar", () => {
    expect(computeScaledFrameSize(1920, 1080, 1280)).toEqual({
      width: 1280,
      height: 720,
    });
    expect(computeScaledFrameSize(1080, 1920, 1280)).toEqual({
      width: 720,
      height: 1280,
    });
    expect(computeScaledFrameSize(800, 600, 1280)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("membuat nama berkas frame JPEG yang aman dan mengenali format video", () => {
    expect(buildFrameFilename("Rekaman Layar App.mp4", 1, 12)).toBe(
      "Rekaman-Layar-App-frame-01.jpg"
    );
    expect(buildFrameFilename("demo.webm", 12, 12)).toBe("demo-frame-12.jpg");
    expect(buildFrameFilename("..mp4", 2, 4)).toBe("rekaman-layar-frame-02.jpg");

    expect(isVideoFile({ name: "demo.mp4", type: "video/mp4" })).toBe(true);
    expect(isVideoFile({ name: "demo.webm", type: "" })).toBe(true);
    expect(isVideoFile({ name: "demo.mov", type: "video/quicktime" })).toBe(
      true
    );
    expect(isVideoFile({ name: "shot.png", type: "image/png" })).toBe(false);

    expect(
      isSupportedVideoContainer({ name: "demo.mp4", type: "video/mp4" })
    ).toBe(true);
    expect(
      isSupportedVideoContainer({ name: "demo.avi", type: "video/x-msvideo" })
    ).toBe(false);
    expect(
      isSupportedVideoContainer({ name: "noext", type: "video/webm" })
    ).toBe(true);
  });

  it("menghitung grup frame sebagai satu slot lampiran logis", () => {
    const items = [
      { frameGroup: null, status: "ready" },
      { frameGroup: "group-a", status: "ready" },
      { frameGroup: "group-a", status: "ready" },
      { frameGroup: "group-a", status: "ready" },
      { frameGroup: "group-b", status: "ready" },
      { frameGroup: "group-c", status: "error" },
      { frameGroup: null, status: "error" },
    ];
    expect(countLogicalAttachmentSlots(items)).toBe(3);
  });
});
