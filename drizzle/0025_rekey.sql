-- The unique index on occurrence (habit_id, date) is in this migration's snapshot but made by
-- src/lib/server/rekey.ts right after migrating: a database with two rows for one day couldn't take it here.
CREATE TABLE `occurrence_alias` (
	`old_id` text PRIMARY KEY NOT NULL,
	`new_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rekey_merged` (
	`old_id` text PRIMARY KEY NOT NULL,
	`new_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`date` text NOT NULL,
	`row` text NOT NULL,
	`entries` text NOT NULL,
	`merged_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `entry_occurrence_idx` ON `entry` (`occurrence_id`);
