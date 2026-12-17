CREATE TABLE `processing_version` (
	`id` text PRIMARY KEY NOT NULL,
	`material_id` text NOT NULL,
	`run` text NOT NULL,
	`flow` text NOT NULL,
	`round` integer NOT NULL,
	`content` text NOT NULL,
	`errors` text NOT NULL,
	`violations` text NOT NULL,
	`score` integer NOT NULL,
	`accepted` integer NOT NULL,
	`chosen` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `processing_version_material_idx` ON `processing_version` (`material_id`);