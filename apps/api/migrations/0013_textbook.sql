CREATE TABLE `textbook_angle` (
	`entry_id` text NOT NULL,
	`material_id` text NOT NULL,
	`heading` text NOT NULL,
	`text` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`entry_id`, `material_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `textbook_edit` (
	`material_id` text PRIMARY KEY NOT NULL,
	`edit` text NOT NULL,
	`playbook_edition` text NOT NULL,
	`apply_key` text NOT NULL,
	`touched` text NOT NULL,
	`applied_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `textbook_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`topic_id` text NOT NULL,
	`title` text NOT NULL,
	`rule` text NOT NULL,
	`table_json` text,
	`examples` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`topic_id`) REFERENCES `textbook_topic`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `textbook_entry_topic_idx` ON `textbook_entry` (`topic_id`);--> statement-breakpoint
CREATE TABLE `textbook_entry_source` (
	`entry_id` text NOT NULL,
	`material_id` text NOT NULL,
	PRIMARY KEY(`entry_id`, `material_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `textbook_link` (
	`entry_id` text NOT NULL,
	`see_also_id` text NOT NULL,
	PRIMARY KEY(`entry_id`, `see_also_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`see_also_id`) REFERENCES `textbook_entry`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `textbook_topic` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`section` text NOT NULL,
	`title` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `textbook_topic_profile_idx` ON `textbook_topic` (`profile_id`);--> statement-breakpoint
ALTER TABLE `material` ADD `textbook_status` text;--> statement-breakpoint
-- The Profile lock now guards only Textbook edits; a Material that held it for a whole Processing
-- (older machine versions) must not block them. Materials before the Textbook stay without a status.
UPDATE `profile` SET `active_material_id` = NULL;
