CREATE TABLE `private_lock` (
	`account_id` text PRIMARY KEY NOT NULL,
	`passcode_hash` text NOT NULL,
	`recovery_hash` text NOT NULL,
	`wrong_tries` integer DEFAULT 0 NOT NULL,
	`wait_until` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `private_shown` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `auth_session`(`id`) ON UPDATE no action ON DELETE cascade
);
