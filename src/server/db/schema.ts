import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

export const auth = sqliteTable(
  "auth",
  {
    id: integer("id").primaryKey(),
    password_hash: text("password_hash").notNull(),
    session_epoch: integer("session_epoch").notNull().default(1),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [check("chk_auth_singleton", sql`${table.id} = 1`)]
);

export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ip: text("ip"),
    success: integer("success").notNull(),
    at: text("at").notNull(),
  },
  (table) => [
    index("idx_login_attempts_at").on(table.at),
    index("idx_login_attempts_ip_at").on(table.ip, table.at),
    check("chk_login_attempts_success", sql`${table.success} IN (0, 1)`),
  ]
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value_json: text("value_json").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const modelsCache = sqliteTable("models_cache", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  supports_image: integer("supports_image").notNull().default(0),
  capability_source: text("capability_source").notNull().default("auto"),
  price_in: real("price_in"),
  price_out: real("price_out"),
  available: integer("available").notNull().default(1),
  fetched_at: text("fetched_at").notNull(),
});

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    stage: text("stage").notNull().default("analisis"),
    agent: text("agent").notNull().default("opencode"),
    model_id: text("model_id"),
    prd_extra_instructions: text("prd_extra_instructions"),
    running_run_id: text("running_run_id"),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [index("idx_projects_updated_at").on(sql`${table.updated_at} desc`)]
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    kind: text("kind").notNull(),
    card_type: text("card_type"),
    content_md: text("content_md").notNull().default(""),
    payload_json: text("payload_json"),
    state_json: text("state_json"),
    superseded: integer("superseded").notNull().default(0),
    interrupted: integer("interrupted").notNull().default(0),
    context_prompt_id: text("context_prompt_id"),
    model_id: text("model_id"),
    seq: integer("seq").notNull(),
    created_at: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uidx_messages_project_seq").on(table.project_id, table.seq),
  ]
);

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id").references(() => projects.id, {
      onDelete: "cascade",
    }),
    message_id: text("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    size_bytes: integer("size_bytes").notNull(),
    path: text("path").notNull(),
    extracted_text: text("extracted_text"),
    truncated: integer("truncated").notNull().default(0),
    summary: text("summary"),
    frame_group: text("frame_group"),
    frame_label: text("frame_label"),
    token_estimate: integer("token_estimate").notNull().default(0),
    created_at: text("created_at").notNull(),
  },
  (table) => [
    index("idx_attachments_project_id").on(table.project_id),
    index("idx_attachments_message_id").on(table.message_id),
  ]
);

export const features = sqliteTable(
  "features",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull(),
    tier: text("tier").notNull(),
    effort: text("effort").notNull(),
    source: text("source").notNull(),
    selected: integer("selected").notNull().default(0),
    locked: integer("locked").notNull().default(0),
    position: integer("position").notNull().default(0),
    created_at: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.code] }),
    check("chk_features_selected", sql`${table.selected} IN (0, 1)`),
  ]
);

export const decisions = sqliteTable(
  "decisions",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value_json: text("value_json").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.project_id, table.key] })]
);

export const stackItems = sqliteTable(
  "stack_items",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    layer: text("layer").notNull(),
    name: text("name").notNull(),
    ecosystem: text("ecosystem").notNull(),
    version: text("version").notNull(),
    reason: text("reason").notNull(),
    verified: integer("verified").notNull().default(0),
    verified_at: text("verified_at"),
    meta_json: text("meta_json").notNull().default("{}"),
    position: integer("position").notNull().default(0),
  },
  (table) => [index("idx_stack_items_project_id").on(table.project_id)]
);

export const documents = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    content_md: text("content_md").notNull().default(""),
    tokens_json: text("tokens_json"),
    status: text("status").notNull().default("draf"),
    stale: integer("stale").notNull().default(0),
    stale_reason: text("stale_reason"),
    review_flags_json: text("review_flags_json"),
    generated_at: text("generated_at").notNull(),
    approved_at: text("approved_at"),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("uidx_documents_project_type").on(table.project_id, table.type),
  ]
);

export const planSteps = sqliteTable(
  "plan_steps",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    phase: text("phase").notNull(),
    title: text("title").notNull(),
    goal: text("goal").notNull(),
    deliverable: text("deliverable").notNull(),
    depends_on_json: text("depends_on_json").notNull().default("[]"),
    prd_refs_json: text("prd_refs_json").notNull().default("[]"),
    done_criteria_json: text("done_criteria_json").notNull().default("[]"),
    effort: text("effort").notNull(),
    status: text("status").notNull().default("menunggu"),
    position: integer("position").notNull().default(0),
  },
  (table) => [
    uniqueIndex("uidx_plan_steps_project_code").on(
      table.project_id,
      table.code
    ),
  ]
);

export const planStepFeatures = sqliteTable(
  "plan_step_features",
  {
    plan_step_id: text("plan_step_id")
      .notNull()
      .references(() => planSteps.id, { onDelete: "cascade" }),
    feature_code: text("feature_code").notNull(),
  },
  (table) => [primaryKey({ columns: [table.plan_step_id, table.feature_code] })]
);

export const promptBlocks = sqliteTable(
  "prompt_blocks",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    plan_step_id: text("plan_step_id").references(() => planSteps.id, {
      onDelete: "set null",
    }),
    parent_id: text("parent_id").references(
      (): AnySQLiteColumn => promptBlocks.id,
      { onDelete: "cascade" }
    ),
    kind: text("kind").notNull(),
    step_no: integer("step_no").notNull(),
    fix_no: integer("fix_no"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    content: text("content").notNull(),
    report_summary: text("report_summary"),
    status: text("status").notNull().default("belum"),
    position: integer("position").notNull().default(0),
    created_at: text("created_at").notNull(),
  },
  (table) => [
    index("idx_prompt_blocks_project_position").on(
      table.project_id,
      table.position
    ),
    index("idx_prompt_blocks_parent_id").on(table.parent_id),
  ]
);

export const aiRuns = sqliteTable(
  "ai_runs",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    stage: text("stage").notNull(),
    model_id: text("model_id").notNull(),
    status: text("status").notNull(),
    tokens_in: integer("tokens_in").notNull().default(0),
    tokens_out: integer("tokens_out").notNull().default(0),
    usage_estimated: integer("usage_estimated").notNull().default(0),
    cost_estimate: real("cost_estimate"),
    error_code: text("error_code"),
    started_at: text("started_at").notNull(),
    finished_at: text("finished_at"),
  },
  (table) => [index("idx_ai_runs_project_id").on(table.project_id)]
);

export const SCHEMA_TABLES = {
  auth,
  loginAttempts,
  settings,
  modelsCache,
  projects,
  messages,
  attachments,
  features,
  decisions,
  stackItems,
  documents,
  planSteps,
  planStepFeatures,
  promptBlocks,
  aiRuns,
};
