CREATE TABLE `picture_redraw` (
	`picture_id` text PRIMARY KEY NOT NULL,
	`file_key` text,
	`drawings` integer DEFAULT 0 NOT NULL,
	`spent_micro_usd` integer DEFAULT 0 NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`picture_id`) REFERENCES `picture`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- The one redraw in the pen style (ADR 0068): each picture drawn before it, once.
INSERT INTO `picture_redraw` (`picture_id`) SELECT `id` FROM `picture` WHERE `file_key` IS NOT NULL;
