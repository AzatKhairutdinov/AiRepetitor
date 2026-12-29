CREATE TABLE `onboarding` (
	`user_id` text PRIMARY KEY NOT NULL,
	`step` text NOT NULL,
	`language` text,
	`material_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `material`(`id`) ON UPDATE no action ON DELETE set null
);
