CREATE TABLE `verb_form` (
	`id` text PRIMARY KEY NOT NULL,
	`language` text NOT NULL,
	`verb` text NOT NULL,
	`meaning` text NOT NULL,
	`forms` text,
	`pair` text,
	`source` text,
	`state` text NOT NULL,
	`missing` text,
	`tried_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `verb_form_language_verb_meaning_uq` ON `verb_form` (`language`,`verb`,`meaning`);--> statement-breakpoint
ALTER TABLE `dictionary_word` ADD `part_of_speech` text;