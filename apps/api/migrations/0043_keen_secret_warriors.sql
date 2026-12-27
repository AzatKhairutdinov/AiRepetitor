CREATE TABLE `rule_check` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`material_id` text NOT NULL,
	`rule_ref` text NOT NULL,
	`status` text NOT NULL,
	`answer` text,
	`before_json` text,
	`after_json` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`undone_at` integer,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rule_check_profile_idx` ON `rule_check` (`profile_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `rule_check_material_idx` ON `rule_check` (`material_id`);