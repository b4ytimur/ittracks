ALTER TABLE `event` ADD `uid` text;--> statement-breakpoint
ALTER TABLE `event` ADD `hlc` text;--> statement-breakpoint
UPDATE `event` SET `uid` = `at` || '-' || `seq`;--> statement-breakpoint
CREATE UNIQUE INDEX `event_account_uid` ON `event` (`account_id`,`uid`);--> statement-breakpoint
CREATE INDEX `event_habit_date` ON `event` (`habit_id`,`date`);