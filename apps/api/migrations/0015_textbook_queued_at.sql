ALTER TABLE `material` ADD `textbook_queued_at` integer;--> statement-breakpoint
-- Until now the queue went by upload time.
UPDATE `material` SET `textbook_queued_at` = `created_at`;
