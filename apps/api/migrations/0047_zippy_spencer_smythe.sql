CREATE TABLE `class_member` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`user_id` text,
	`name` text NOT NULL,
	`link_expires_at` integer,
	`removed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `class_member_classroom_idx` ON `class_member` (`classroom_id`);--> statement-breakpoint
CREATE INDEX `class_member_user_idx` ON `class_member` (`user_id`);--> statement-breakpoint
CREATE TABLE `classroom` (
	`id` text PRIMARY KEY NOT NULL,
	`tutor_id` text NOT NULL,
	`name` text NOT NULL,
	`language` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`tutor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `classroom_tutor_idx` ON `classroom` (`tutor_id`);--> statement-breakpoint
CREATE TABLE `lesson_given` (
	`material_id` text NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`material_id`, `member_id`),
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `class_member`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lesson_given_member_idx` ON `lesson_given` (`member_id`);--> statement-breakpoint
CREATE TABLE `mistake` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`rule_id` text,
	`word_id` text,
	`wrong_form` text NOT NULL,
	`right_form` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `class_member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`rule_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`word_id`) REFERENCES `dictionary_word`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mistake_member_idx` ON `mistake` (`member_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `mistake_created_idx` ON `mistake` (`created_at`);--> statement-breakpoint
CREATE INDEX `mistake_rule_idx` ON `mistake` (`rule_id`);--> statement-breakpoint
CREATE INDEX `mistake_word_idx` ON `mistake` (`word_id`);--> statement-breakpoint
CREATE TABLE `tutor_access` (
	`email` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
DROP INDEX `profile_user_language_uq`;--> statement-breakpoint
ALTER TABLE `profile` ADD `classroom_id` text REFERENCES classroom(id);--> statement-breakpoint
ALTER TABLE `profile` ADD `former_class` text;--> statement-breakpoint
ALTER TABLE `profile` ADD `read_only` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `profile` ADD `removal_message_due` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `profile_user_classroom_uq` ON `profile` (`user_id`,`classroom_id`) WHERE classroom_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `profile_user_language_uq` ON `profile` (`user_id`,`language`) WHERE classroom_id is null and read_only = 0;--> statement-breakpoint
ALTER TABLE `dictionary_topic` ADD `origin_id` text;--> statement-breakpoint
CREATE INDEX `dictionary_topic_origin_idx` ON `dictionary_topic` (`origin_id`);--> statement-breakpoint
ALTER TABLE `dictionary_word` ADD `origin_id` text;--> statement-breakpoint
CREATE INDEX `dictionary_word_origin_idx` ON `dictionary_word` (`origin_id`);--> statement-breakpoint
ALTER TABLE `material` ADD `origin_id` text;--> statement-breakpoint
ALTER TABLE `material` ADD `given_at` integer;--> statement-breakpoint
ALTER TABLE `material` ADD `given_to_all` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `material_origin_profile_uq` ON `material` (`origin_id`,`profile_id`);--> statement-breakpoint
ALTER TABLE `textbook_entry` ADD `origin_id` text;--> statement-breakpoint
ALTER TABLE `textbook_entry` ADD `mistake_name` text;--> statement-breakpoint
CREATE INDEX `textbook_entry_origin_idx` ON `textbook_entry` (`origin_id`);--> statement-breakpoint
ALTER TABLE `textbook_topic` ADD `origin_id` text;--> statement-breakpoint
CREATE INDEX `textbook_topic_origin_idx` ON `textbook_topic` (`origin_id`);--> statement-breakpoint
ALTER TABLE `user` ADD `username` text;--> statement-breakpoint
ALTER TABLE `user` ADD `display_username` text;--> statement-breakpoint
CREATE UNIQUE INDEX `user_username_unique` ON `user` (`username`);