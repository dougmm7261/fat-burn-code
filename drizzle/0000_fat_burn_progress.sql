CREATE TABLE `progress_entries` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`cardio` integer,
	`water` real,
	`food` text,
	`mindset` integer,
	`weight` real,
	`energy` integer,
	`journal` text NOT NULL,
	PRIMARY KEY(`user_id`, `date`),
	FOREIGN KEY (`user_id`) REFERENCES `progress_settings`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `progress_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`start_date` text NOT NULL,
	`unit` text NOT NULL,
	`water_unit` text NOT NULL,
	`goal_weight` real,
	`cardio_goal` integer,
	`water_goal` real,
	`mindset_goal` integer
);
