import { describe, expect, it } from "vitest";
import {
  parseGatewayModelsPayload,
  parseModelSupportsImage,
} from "@/server/ai/models";
import { isSafeModelId, updateModelSchema } from "@/server/db/models";

describe("parser kemampuan dan daftar model", () => {
  it("menganggap teks saja (false) bila metadata modalitas tidak ada", () => {
    expect(parseModelSupportsImage({ id: "gpt-4.1-mini" })).toBe(false);
    expect(parseModelSupportsImage({})).toBe(false);
    expect(
      parseModelSupportsImage({
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      })
    ).toBe(false);
  });

  it("tidak salah menandai model text->image (output gambar saja) sebagai input gambar", () => {
    expect(
      parseModelSupportsImage({
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["image"],
        },
      })
    ).toBe(false);
    expect(
      parseModelSupportsImage({
        architecture: { modality: "text->image" },
      })
    ).toBe(false);
    expect(
      parseModelSupportsImage({
        modalities: { input: ["text"], output: ["image"] },
      })
    ).toBe(false);
  });

  it("mendeteksi dukungan gambar dari berbagai format metadata gateway", () => {
    expect(
      parseModelSupportsImage({
        architecture: { input_modalities: ["text", "image"] },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        architecture: { inputModalities: ["TEXT", "IMAGE"] },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        architecture: { modality: "text+image->text" },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        modalities: ["text", "image"],
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        modalities: { input: ["text", "image"], output: ["text"] },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        capabilities: ["chat", "vision"],
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        capabilities: { image: true },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        capabilities: { vision: true },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        capabilities: { input_modalities: ["text", "image"] },
      })
    ).toBe(true);
    expect(
      parseModelSupportsImage({
        capabilities: { supports: { image: true } },
      })
    ).toBe(true);
    expect(parseModelSupportsImage({ supports_image: true })).toBe(true);
    expect(parseModelSupportsImage({ supportsImage: true })).toBe(true);
    expect(parseModelSupportsImage({ vision: true })).toBe(true);
  });

  it("mengurai format data, models, dan array langsung serta melakukan deduplikasi ID", () => {
    const fromData = parseGatewayModelsPayload({
      object: "list",
      data: [
        {
          id: "openai/gpt-4o",
          name: "GPT-4o",
          architecture: { input_modalities: ["text", "image"] },
        },
        { id: "openai/gpt-4o", name: "Duplicate" },
        { id: "deepseek-r1" },
        { name: "Tanpa ID" },
        null,
      ],
    });

    expect(fromData).toEqual([
      { id: "openai/gpt-4o", label: "GPT-4o", supportsImage: true },
      { id: "deepseek-r1", label: "deepseek-r1", supportsImage: false },
    ]);

    const fromModelsKey = parseGatewayModelsPayload({
      models: [{ id: "m1", display_name: "Model Satu", capabilities: ["image_input"] }],
    });
    expect(fromModelsKey).toEqual([
      { id: "m1", label: "Model Satu", supportsImage: true },
    ]);

    const fromArray = parseGatewayModelsPayload([
      { id: "m2", label: "Model Dua" },
    ]);
    expect(fromArray).toEqual([
      { id: "m2", label: "Model Dua", supportsImage: false },
    ]);

    expect(parseGatewayModelsPayload({ ok: true })).toBeNull();
    expect(parseGatewayModelsPayload("bukan objek")).toBeNull();
  });

  it("memvalidasi ID model dan skema pembaruan harga/kemampuan", () => {
    expect(isSafeModelId("openai/gpt-4o:latest")).toBe(true);
    expect(isSafeModelId("")).toBe(false);
    expect(isSafeModelId("   ")).toBe(false);
    expect(isSafeModelId("bad\u0000id")).toBe(false);
    expect(isSafeModelId("a".repeat(201))).toBe(false);

    expect(
      updateModelSchema.safeParse({
        supportsImage: true,
        priceIn: 2.5,
        priceOut: 10,
      }).success
    ).toBe(true);
    expect(
      updateModelSchema.safeParse({ priceIn: null, priceOut: null }).success
    ).toBe(true);
    expect(updateModelSchema.safeParse({ priceIn: -1 }).success).toBe(false);
    expect(updateModelSchema.safeParse({ priceOut: 10001 }).success).toBe(false);
    expect(
      updateModelSchema.safeParse({ unknownField: true }).success
    ).toBe(false);
  });
});
