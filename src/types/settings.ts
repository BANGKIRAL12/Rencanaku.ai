export type StructuredOutputMode = "native" | "prompted" | "unknown";

export const SETTINGS_KEYS = {
  gateway: "gateway",
  general: "general",
  search: "search",
  defaultModelId: "default_model_id",
} as const;

export const GENERAL_SETTINGS_LIMITS = {
  frameCountMin: 4,
  frameCountMax: 24,
  contextBudgetMin: 4000,
  contextBudgetMax: 200000,
  speechLangMax: 32,
  transcriptionModelMax: 200,
} as const;

export const GATEWAY_SETTINGS_LIMITS = {
  nameMax: 80,
  baseUrlMax: 512,
  apiKeyMax: 512,
  modelIdMax: 200,
} as const;

export interface GeneralSettings {
  speechLang: string;
  transcriptionModel: string;
  frameCount: number;
  contextBudget: number;
  autoReview: boolean;
  showCost: boolean;
}

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  speechLang: "id-ID",
  transcriptionModel: "",
  frameCount: 12,
  contextBudget: 24000,
  autoReview: true,
  showCost: false,
};

export interface PublicGatewaySettings {
  name: string;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyLast4: string | null;
  structuredOutput: StructuredOutputMode;
}

export interface SettingsResponse {
  gateway: PublicGatewaySettings;
  general: GeneralSettings;
  defaultModelId: string | null;
}

export interface UpdateSettingsInput {
  gateway?: {
    name?: string;
    baseUrl?: string;
  };
  general?: Partial<GeneralSettings>;
  apiKey?: string;
  clearApiKey?: boolean;
  defaultModelId?: string | null;
}

export interface TestConnectionInput {
  baseUrl?: string;
  apiKey?: string;
}

export interface TestConnectionResponse {
  ok: true;
  modelCount: number;
}

export interface TestModelInput {
  modelId: string;
  baseUrl?: string;
  apiKey?: string;
}

export interface TestModelResponse {
  ok: true;
  latencyMs: number;
  modelId: string;
}
