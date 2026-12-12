CREATE TABLE `attendance` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`day` text NOT NULL,
	`in_at` integer NOT NULL,
	`out_at` integer,
	`clocked_by` text NOT NULL,
	`edited` integer DEFAULT false NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attendance_day` ON `attendance` (`store_id`,`day`);--> statement-breakpoint
CREATE INDEX `attendance_staff` ON `attendance` (`store_id`,`staff_id`,`day`);