export const PROJECT_STAGES = [
  "analisis",
  "fitur",
  "stack",
  "verifikasi",
  "style",
  "prd",
  "plan",
  "design",
  "prompts",
] as const;

export type ProjectStage = (typeof PROJECT_STAGES)[number];

export const PROJECT_TITLE_MIN_LENGTH = 1;
export const PROJECT_TITLE_MAX_LENGTH = 120;
export const PROJECT_TITLE_AUTO_MAX_LENGTH = 40;
export const PROMPT_MAX_LENGTH = 20000;
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;
export const MAX_ATTACHMENT_IDS_PER_MESSAGE = 240;

export interface CreateProjectFromPromptInput {
  text: string;
  attachmentIds?: string[];
  modelId?: string | null;
}

export interface ProjectSummary {
  id: string;
  title: string;
  stage: ProjectStage;
  updated_at: string;
}

export interface ProjectRecord extends ProjectSummary {
  agent: string;
  model_id: string | null;
  prd_extra_instructions: string | null;
  running_run_id: string | null;
  created_at: string;
}

export type MessageRole = "user" | "assistant";
export type MessageKind = "text" | "card";
export type MessageCardType =
  | "fitur"
  | "fitur_final"
  | "stack_wizard"
  | "stack_confirm"
  | "style_options"
  | "style_spec"
  | "cta_prd"
  | "cta_plan"
  | "cta_design"
  | "cta_prompts"
  | "error";

export interface ErrorCardPayload {
  code: string;
  message: string;
  interruptedText?: string;
}

export interface ChatMessageAttachment {
  id: string;
  kind: "image" | "document" | "frame";
  filename: string;
  mime: string;
  size_bytes: number;
  truncated: boolean;
  frame_group: string | null;
  frame_label: string | null;
  token_estimate: number;
  thumb_url: string | null;
}

export interface ChatMessageRecord {
  id: string;
  project_id: string;
  role: MessageRole;
  kind: MessageKind;
  card_type: MessageCardType | null;
  content_md: string;
  payload_json: string | null;
  state_json: string | null;
  superseded: number;
  interrupted: number;
  context_prompt_id: string | null;
  model_id: string | null;
  seq: number;
  created_at: string;
  attachments?: ChatMessageAttachment[];
}

export interface ProjectTokenStats {
  totalTokens: number;
  tokensIn: number;
  tokensOut: number;
  estimated: boolean;
  costEstimate: number | null;
}

export interface ProjectDocumentMeta {
  id: string;
  type: string;
  status: string;
  stale: number;
  stale_reason: string | null;
  generated_at: string;
  approved_at: string | null;
  updated_at: string;
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  messages: ChatMessageRecord[];
  features: unknown[];
  stack: unknown[];
  documents: ProjectDocumentMeta[];
  totalTokens: number;
  tokenStats?: ProjectTokenStats;
}

export function isProjectStage(value: string): value is ProjectStage {
  return (PROJECT_STAGES as readonly string[]).includes(value);
}

export function normalizeProjectStage(value: string): ProjectStage {
  return isProjectStage(value) ? value : "analisis";
}

export function deriveProjectTitleFromPrompt(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "Proyek tanpa judul";
  }
  return Array.from(normalized)
    .slice(0, PROJECT_TITLE_AUTO_MAX_LENGTH)
    .join("")
    .trim();
}
