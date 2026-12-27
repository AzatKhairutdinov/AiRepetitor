CREATE TABLE `homework` (
	`material_id` text PRIMARY KEY NOT NULL,
	`content` text,
	`answers` text DEFAULT '{}' NOT NULL,
	`results` text DEFAULT '{}' NOT NULL,
	`make_tries` integer DEFAULT 0 NOT NULL,
	`making_since` integer,
	`make_error` text,
	`check_cost_micro_usd` integer DEFAULT 0 NOT NULL,
	`done_at` integer,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE cascade
);
