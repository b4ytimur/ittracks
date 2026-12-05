CREATE TABLE `op_applied` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`applied_at` integer NOT NULL,
	`result` text,
	FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `op_applied_at` ON `op_applied` (`applied_at`);