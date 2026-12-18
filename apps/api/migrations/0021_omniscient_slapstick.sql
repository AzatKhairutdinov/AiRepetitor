CREATE TABLE `playbook_standards` (
	`revision` integer PRIMARY KEY NOT NULL,
	`blocks` text NOT NULL,
	`reply_packs` text NOT NULL,
	`learned_packs` text NOT NULL,
	`assignments` text NOT NULL,
	`stop_words` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`created_by` text
);
