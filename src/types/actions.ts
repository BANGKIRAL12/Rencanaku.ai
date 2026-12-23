import type { MessageCardType, ProjectStage } from "./project";

export interface FeatureExtraInput {
  text: string;
  checked: boolean;
}

export interface StackAnswerInput {
  value: string;
  custom?: string;
}

export type DocumentActionType = "prd" | "plan" | "design";

export type ProjectActionPayload =
  | { action: "proceed" }
  | {
      action: "submit_features";
      messageId: string;
      selections: Record<string, boolean>;
      extras: FeatureExtraInput[];
      note: string;
    }
  | { action: "confirm_features" }
  | {
      action: "submit_stack_answers";
      messageId: string;
      answers: Record<string, StackAnswerInput>;
    }
  | { action: "approve_stack"; allowUnverified?: boolean }
  | { action: "retry_stack_verification" }
  | { action: "continue_unverified_stack" }
  | {
      action: "select_style";
      messageId: string;
      optionId?: string;
      custom?: string;
    }
  | { action: "approve_style" }
  | { action: "generate_document"; type: DocumentActionType }
  | { action: "approve_document"; type: DocumentActionType }
  | { action: "refresh_document"; type: DocumentActionType }
  | { action: "generate_prompts" };

export type ProjectActionName = ProjectActionPayload["action"];

export const STAGE_CARD_TYPES: Record<
  ProjectStage,
  ReadonlyArray<MessageCardType>
> = {
  analisis: [],
  fitur: ["fitur", "fitur_final"],
  stack: ["stack_wizard"],
  verifikasi: ["stack_confirm"],
  style: ["style_options", "style_spec"],
  prd: ["cta_prd"],
  plan: ["cta_plan"],
  design: ["cta_design"],
  prompts: ["cta_prompts"],
};

export function resolveStageForCardType(
  cardType: MessageCardType | string | null | undefined
): ProjectStage | null {
  if (!cardType || cardType === "error") {
    return null;
  }
  const stages = Object.keys(STAGE_CARD_TYPES) as ProjectStage[];
  for (const stage of stages) {
    if (STAGE_CARD_TYPES[stage].includes(cardType as MessageCardType)) {
      return stage;
    }
  }
  return null;
}
