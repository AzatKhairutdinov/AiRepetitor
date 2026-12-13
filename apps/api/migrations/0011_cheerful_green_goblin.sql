CREATE TABLE `material_digest` (
	`material_id` text PRIMARY KEY NOT NULL,
	`digest` text NOT NULL,
	`playbook_edition` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Materials processed by the per-Topic path end in the one success status that remains.
UPDATE `material` SET `status` = 'digestReady' WHERE `status` IN ('topicsReady', 'noTopics');
