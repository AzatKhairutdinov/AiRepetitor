CREATE TABLE `dictionary_topic` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`title` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `dictionary_topic_profile_idx` ON `dictionary_topic` (`profile_id`);--> statement-breakpoint
CREATE TABLE `dictionary_word` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`topic_id` text NOT NULL,
	`word` text NOT NULL,
	`word_key` text NOT NULL,
	`translation` text NOT NULL,
	`article` text,
	`preposition` text,
	`example` text,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `dictionary_topic`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dictionary_word_profile_key_uq` ON `dictionary_word` (`profile_id`,`word_key`);--> statement-breakpoint
CREATE INDEX `dictionary_word_topic_idx` ON `dictionary_word` (`topic_id`);--> statement-breakpoint
CREATE TABLE `dictionary_word_source` (
	`word_id` text NOT NULL,
	`material_id` text NOT NULL,
	PRIMARY KEY(`word_id`, `material_id`),
	FOREIGN KEY (`word_id`) REFERENCES `dictionary_word`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
