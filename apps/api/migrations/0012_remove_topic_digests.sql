DROP TABLE `digest_version`;--> statement-breakpoint
DROP TABLE `material_topic`;--> statement-breakpoint
DROP TABLE `topic`;--> statement-breakpoint
-- Check Reports of Topic division and of per-Topic Digests go with the Topics.
DELETE FROM `check_report` WHERE `kind` = 'topics' OR `topic_id` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `check_report` DROP COLUMN `topic_id`;--> statement-breakpoint
ALTER TABLE `flow_transition` DROP COLUMN `topic_id`;