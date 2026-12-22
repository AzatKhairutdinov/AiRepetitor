CREATE TABLE `rule_progress` (
	`entry_id` text PRIMARY KEY NOT NULL,
	`due_at` integer,
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rule_task` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`source_hash` text NOT NULL,
	`playbook_edition` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rule_task_entry_idx` ON `rule_task` (`entry_id`);--> statement-breakpoint
CREATE TABLE `word_progress` (
	`word_id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`due_at` integer,
	FOREIGN KEY (`word_id`) REFERENCES `dictionary_word`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `word_task` (
	`id` text PRIMARY KEY NOT NULL,
	`word_id` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`source_hash` text NOT NULL,
	`playbook_edition` text NOT NULL,
	FOREIGN KEY (`word_id`) REFERENCES `dictionary_word`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `word_task_word_idx` ON `word_task` (`word_id`);--> statement-breakpoint
CREATE TABLE `workout` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`minutes` integer NOT NULL,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`task_no` integer DEFAULT 0 NOT NULL,
	`task` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `workout_profile_idx` ON `workout` (`profile_id`);--> statement-breakpoint
CREATE TABLE `workout_answer` (
	`id` text PRIMARY KEY NOT NULL,
	`workout_id` text NOT NULL,
	`word_id` text,
	`entry_id` text,
	`task_no` integer NOT NULL,
	`exercise` text NOT NULL,
	`correct` integer NOT NULL,
	`hint_used` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`workout_id`) REFERENCES `workout`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`word_id`) REFERENCES `dictionary_word`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workout_answer_task_word_uq` ON `workout_answer` (`workout_id`,`task_no`,`word_id`);--> statement-breakpoint
CREATE INDEX `workout_answer_word_idx` ON `workout_answer` (`word_id`);--> statement-breakpoint
CREATE INDEX `workout_answer_entry_idx` ON `workout_answer` (`entry_id`);--> statement-breakpoint
CREATE TABLE `workout_model_call` (
	`id` text PRIMARY KEY NOT NULL,
	`workout_id` text NOT NULL,
	`role` text NOT NULL,
	`step` text NOT NULL,
	`model` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_micro_usd` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`workout_id`) REFERENCES `workout`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `workout_model_call_workout_idx` ON `workout_model_call` (`workout_id`);