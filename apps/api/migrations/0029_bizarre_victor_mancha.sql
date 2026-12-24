CREATE TABLE `picture` (
	`id` text PRIMARY KEY NOT NULL,
	`meaning` text NOT NULL,
	`sentence` text NOT NULL,
	`look_alikes` text NOT NULL,
	`translations` text NOT NULL,
	`file_key` text,
	`state` text DEFAULT 'waiting' NOT NULL,
	`drawings` integer DEFAULT 0 NOT NULL,
	`spent_micro_usd` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `picture_meaning_idx` ON `picture` (`meaning`);