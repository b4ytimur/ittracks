CREATE TABLE `focus_clock` (
	`account_id` text PRIMARY KEY NOT NULL,
	`clock` text,
	`device` text NOT NULL,
	`kind` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON UPDATE no action ON DELETE cascade
);
