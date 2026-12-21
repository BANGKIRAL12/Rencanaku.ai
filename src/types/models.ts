export type CapabilitySource = "auto" | "manual";

export const MODEL_LIMITS = {
  idMax: 200,
  labelMax: 200,
  priceMin: 0,
  priceMax: 10000,
} as const;

export interface ModelRecord {
  id: string;
  label: string;
  supportsImage: boolean;
  capabilitySource: CapabilitySource;
  priceIn: number | null;
  priceOut: number | null;
  available: boolean;
  fetchedAt: string;
}

export interface ModelsListResponse {
  models: ModelRecord[];
  fromCache: boolean;
  defaultModelId: string | null;
  warning?: string;
}

export interface UpdateModelInput {
  supportsImage?: boolean;
  priceIn?: number | null;
  priceOut?: number | null;
}

export interface UpdateModelResponse {
  model: ModelRecord;
}
