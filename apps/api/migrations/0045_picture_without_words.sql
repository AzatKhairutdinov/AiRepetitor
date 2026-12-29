ALTER TABLE `picture` ADD `subject` text;--> statement-breakpoint
ALTER TABLE `picture` ADD `refused_for_letters` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `picture_redraw` ADD `earlier_micro_usd` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- The marks of the 14 old pictures that are drawn once more (ADR 0069).
UPDATE `picture` SET `subject` = 'thing' WHERE `meaning` IN ('son (male child)', 'dye (for coloring)');
--> statement-breakpoint
UPDATE `picture` SET `subject` = 'action' WHERE `meaning` IN ('fix (to repair)', 'continue (keep doing)', 'go out (leave a place)', 'sleep (be asleep)', 'eat breakfast (morning meal)', 'run (move fast on foot)', 'wake up (stop sleeping)', 'camp (sleep in a tent)', 'leave (action)', 'keep (action)', 'call (to phone someone)', 'search (look for something)');
--> statement-breakpoint
-- One more redraw of the 14: two new drawings each, with a limit of its own. What was spent before stays in the limit of all redraws.
UPDATE `picture_redraw` SET `earlier_micro_usd` = `earlier_micro_usd` + `spent_micro_usd`, `spent_micro_usd` = 0, `drawings` = 1, `done` = false WHERE `picture_id` IN (SELECT `id` FROM `picture` WHERE `state` = 'passed' AND `meaning` IN ('son (male child)', 'dye (for coloring)', 'fix (to repair)', 'continue (keep doing)', 'go out (leave a place)', 'sleep (be asleep)', 'eat breakfast (morning meal)', 'run (move fast on foot)', 'wake up (stop sleeping)', 'camp (sleep in a tent)', 'leave (action)', 'keep (action)', 'call (to phone someone)', 'search (look for something)'));
