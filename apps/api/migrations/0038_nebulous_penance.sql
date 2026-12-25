ALTER TABLE `workout` ADD `voice_off` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `workout_model_call` ADD `audio_minutes` real DEFAULT 0 NOT NULL;