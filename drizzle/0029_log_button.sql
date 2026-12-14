ALTER TABLE `habit` ADD `log_button` text;--> statement-breakpoint
UPDATE `habit` SET `log_button` = 'target' WHERE `quick_done` = 1;--> statement-breakpoint
ALTER TABLE `habit` DROP COLUMN `quick_done`;
