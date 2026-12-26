CREATE TABLE `todo` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`text` text NOT NULL,
	`date` text,
	`due_by` integer DEFAULT false NOT NULL,
	`time` text,
	`someday` integer DEFAULT false NOT NULL,
	`since` text NOT NULL,
	`kept_on` text,
	`list` integer DEFAULT false NOT NULL,
	`repeat` text,
	`done_on` text,
	`reminded` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `todo_account_done_idx` ON `todo` (`account_id`,`done_on`);--> statement-breakpoint
CREATE TABLE `todo_item` (
	`id` text PRIMARY KEY NOT NULL,
	`todo_id` text NOT NULL,
	`text` text NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`todo_id`) REFERENCES `todo`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `todo_item_todo_idx` ON `todo_item` (`todo_id`);