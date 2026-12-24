ALTER TABLE `dictionary_topic` ADD `key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `dictionary_topic_profile_key_idx` ON `dictionary_topic` (`profile_id`,`key`);