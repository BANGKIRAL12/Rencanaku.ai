import { analisRole } from "./analis";
import { arsitekRole } from "./arsitek";
import { debuggerRole } from "./debugger";
import { desainerRole } from "./desainer";
import { fiturRole } from "./fitur";
import { peninjauRole } from "./peninjau";
import { perencanaRole } from "./perencana";
import { peringkasRole } from "./peringkas";
import { prdRole } from "./prd";
import { routerRole } from "./router";
import type { AiRoleDefinition, AiRoleId } from "./types";

export const AI_ROLES: Record<AiRoleId, AiRoleDefinition> = {
  router: routerRole,
  analis: analisRole,
  fitur: fiturRole,
  arsitek: arsitekRole,
  desainer: desainerRole,
  prd: prdRole,
  perencana: perencanaRole,
  debugger: debuggerRole,
  peninjau: peninjauRole,
  peringkas: peringkasRole,
};

export function getRoleDefinition(roleId: AiRoleId): AiRoleDefinition {
  return AI_ROLES[roleId];
}

export {
  AI_ROLE_IDS,
  SHARED_ROLE_SAFETY_RULE,
  type AiRoleDefinition,
  type AiRoleId,
  type AiRoleOutputKind,
} from "./types";
export {
  classifyUserIntent,
  ROUTER_MAX_OUTPUT_TOKENS,
  routerRole,
  type ClassifyIntentOptions,
} from "./router";
export { analisRole } from "./analis";
export { fiturRole } from "./fitur";
export { arsitekRole } from "./arsitek";
export { desainerRole } from "./desainer";
export { prdRole } from "./prd";
export { perencanaRole } from "./perencana";
export { debuggerRole } from "./debugger";
export { peninjauRole } from "./peninjau";
export {
  ATTACHMENT_SUMMARY_MAX_OUTPUT_TOKENS,
  peringkasRole,
  summarizeAttachmentWithGateway,
  summarizeConversationWithGateway,
  SUMMARIZER_DEFAULT_MAX_OUTPUT_TOKENS,
} from "./peringkas";
