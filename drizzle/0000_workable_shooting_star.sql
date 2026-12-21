CREATE TABLE `ai_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`role` text NOT NULL,
	`stage` text NOT NULL,
	`model_id` text NOT NULL,
	`status` text NOT NULL,
	`tokens_in` integer DEFAULT 0 NOT NULL,
	`tokens_out` integer DEFAULT 0 NOT NULL,
	`usage_estimated` integer DEFAULT 0 NOT NULL,
	`cost_estimate` real,
	`error_code` text,
	`started_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_ai_runs_project_id` ON `ai_runs` (`project_id`);--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`message_id` text,
	`kind` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`path` text NOT NULL,
	`extracted_text` text,
	`truncated` integer DEFAULT 0 NOT NULL,
	`summary` text,
	`frame_group` text,
	`frame_label` text,
	`token_estimate` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_attachments_project_id` ON `attachments` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_attachments_message_id` ON `attachments` (`message_id`);--> statement-breakpoint
CREATE TABLE `auth` (
	`id` integer PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	`session_epoch` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "chk_auth_singleton" CHECK("auth"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `decisions` (
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `key`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`type` text NOT NULL,
	`content_md` text DEFAULT '' NOT NULL,
	`tokens_json` text,
	`status` text DEFAULT 'draf' NOT NULL,
	`stale` integer DEFAULT 0 NOT NULL,
	`stale_reason` text,
	`review_flags_json` text,
	`generated_at` text NOT NULL,
	`approved_at` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_documents_project_type` ON `documents` (`project_id`,`type`);--> statement-breakpoint
CREATE TABLE `features` (
	`project_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`category` text NOT NULL,
	`tier` text NOT NULL,
	`effort` text NOT NULL,
	`source` text NOT NULL,
	`selected` integer DEFAULT 0 NOT NULL,
	`locked` integer DEFAULT 0 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `code`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_features_selected" CHECK("features"."selected" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ip` text,
	`success` integer NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT "chk_login_attempts_success" CHECK("login_attempts"."success" IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_login_attempts_at` ON `login_attempts` (`at`);--> statement-breakpoint
CREATE INDEX `idx_login_attempts_ip_at` ON `login_attempts` (`ip`,`at`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`role` text NOT NULL,
	`kind` text NOT NULL,
	`card_type` text,
	`content_md` text DEFAULT '' NOT NULL,
	`payload_json` text,
	`state_json` text,
	`superseded` integer DEFAULT 0 NOT NULL,
	`interrupted` integer DEFAULT 0 NOT NULL,
	`context_prompt_id` text,
	`model_id` text,
	`seq` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_messages_project_seq` ON `messages` (`project_id`,`seq`);--> statement-breakpoint
CREATE TABLE `models_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`supports_image` integer DEFAULT 0 NOT NULL,
	`capability_source` text DEFAULT 'auto' NOT NULL,
	`price_in` real,
	`price_out` real,
	`available` integer DEFAULT 1 NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plan_step_features` (
	`plan_step_id` text NOT NULL,
	`feature_code` text NOT NULL,
	PRIMARY KEY(`plan_step_id`, `feature_code`),
	FOREIGN KEY (`plan_step_id`) REFERENCES `plan_steps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `plan_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`code` text NOT NULL,
	`phase` text NOT NULL,
	`title` text NOT NULL,
	`goal` text NOT NULL,
	`deliverable` text NOT NULL,
	`depends_on_json` text DEFAULT '[]' NOT NULL,
	`prd_refs_json` text DEFAULT '[]' NOT NULL,
	`done_criteria_json` text DEFAULT '[]' NOT NULL,
	`effort` text NOT NULL,
	`status` text DEFAULT 'menunggu' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_plan_steps_project_code` ON `plan_steps` (`project_id`,`code`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`stage` text DEFAULT 'analisis' NOT NULL,
	`agent` text DEFAULT 'opencode' NOT NULL,
	`model_id` text,
	`prd_extra_instructions` text,
	`running_run_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_projects_updated_at` ON `projects` ("updated_at" desc);--> statement-breakpoint
CREATE TABLE `prompt_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`plan_step_id` text,
	`parent_id` text,
	`kind` text NOT NULL,
	`step_no` integer NOT NULL,
	`fix_no` integer,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`content` text NOT NULL,
	`report_summary` text,
	`status` text DEFAULT 'belum' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_step_id`) REFERENCES `plan_steps`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`parent_id`) REFERENCES `prompt_blocks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_prompt_blocks_project_position` ON `prompt_blocks` (`project_id`,`position`);--> statement-breakpoint
CREATE INDEX `idx_prompt_blocks_parent_id` ON `prompt_blocks` (`parent_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stack_items` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`layer` text NOT NULL,
	`name` text NOT NULL,
	`ecosystem` text NOT NULL,
	`version` text NOT NULL,
	`reason` text NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL,
	`verified_at` text,
	`meta_json` text DEFAULT '{}' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_stack_items_project_id` ON `stack_items` (`project_id`);