CREATE TABLE `word_translation` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`material_id` text NOT NULL,
	`phrase_key` text NOT NULL,
	`word_position` integer NOT NULL,
	`answer` text,
	`calls` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `word_translation_word_uq` ON `word_translation` (`profile_id`,`phrase_key`,`word_position`);--> statement-breakpoint
CREATE INDEX `word_translation_day_idx` ON `word_translation` (`profile_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `word_translation_material_idx` ON `word_translation` (`material_id`);--> statement-breakpoint
ALTER TABLE `dictionary_word` ADD `added_by_learner` integer DEFAULT false NOT NULL;