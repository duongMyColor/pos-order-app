CREATE TABLE `approver_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`approver_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`action` text NOT NULL,
	`ref` text,
	`reason` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `areas` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`type` text NOT NULL,
	`staff_id` text,
	`staff_name` text,
	`approver_id` text,
	`approver_name` text,
	`device_id` text,
	`order_id` text,
	`order_code` text,
	`amount` integer,
	`reason` text DEFAULT '' NOT NULL,
	`data` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_day` ON `audit_log` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `bank_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`bank_ref` text NOT NULL,
	`amount` integer NOT NULL,
	`content` text NOT NULL,
	`qr_code` text,
	`payment_id` text,
	`status` text NOT NULL,
	`received_at` integer NOT NULL,
	`raw` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bank_txn_status" CHECK(status IN ('matched', 'unmatched', 'assigned'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_txn_ref` ON `bank_transactions` (`bank_ref`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `channel_prices` (
	`store_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`source` text NOT NULL,
	`price` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `unit_id`, `source`)
);
--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`phone` text NOT NULL,
	`name` text,
	`birthday` text,
	`zalo_oa_id` text,
	`total_points` integer DEFAULT 0 NOT NULL,
	`used_points` integer DEFAULT 0 NOT NULL,
	`visits` integer DEFAULT 0 NOT NULL,
	`spent` integer DEFAULT 0 NOT NULL,
	`last_visit` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_phone` ON `customers` (`store_id`,`phone`);--> statement-breakpoint
CREATE TABLE `daily_summaries` (
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`orders` integer NOT NULL,
	`revenue` integer NOT NULL,
	`cash` integer NOT NULL,
	`qr` integer NOT NULL,
	`discount` integer NOT NULL,
	`voided` integer NOT NULL,
	`sold_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `business_date`)
);
--> statement-breakpoint
CREATE TABLE `device_staff_pins` (
	`device_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`store_id` text NOT NULL,
	`hash` text NOT NULL,
	`last_login_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`device_id`, `staff_id`)
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`offline_salt` text NOT NULL,
	`revoked_at` integer,
	`last_seen_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "devices_kind" CHECK(kind IN ('pos', 'display', 'manage', 'print_bridge'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_token` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`shift_id` text,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	`source` text NOT NULL,
	`photo` text,
	`staff_id` text NOT NULL,
	`approved_by` text,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "expenses_category" CHECK(category IN ('than_gas', 'da', 'rau', 'nhap_nguyen_lieu', 'luong', 'dien', 'khac')),
	CONSTRAINT "expenses_source" CHECK(source IN ('cash', 'bank'))
);
--> statement-breakpoint
CREATE TABLE `finished_products` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`qty` integer DEFAULT 0 NOT NULL,
	`low` integer DEFAULT 0 NOT NULL,
	`cost` integer DEFAULT 0 NOT NULL,
	`per_con` integer,
	`sold` integer DEFAULT 0 NOT NULL,
	`discard` integer DEFAULT 0 NOT NULL,
	`meal` integer DEFAULT 0 NOT NULL,
	`shrink` integer DEFAULT 0 NOT NULL,
	`keep` integer DEFAULT false NOT NULL,
	`off` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`key` text NOT NULL,
	`store_id` text NOT NULL,
	`route` text NOT NULL,
	`status` integer NOT NULL,
	`response` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `key`)
);
--> statement-breakpoint
CREATE TABLE `item_option_groups` (
	`store_id` text NOT NULL,
	`item_id` text NOT NULL,
	`group_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `item_id`, `group_id`)
);
--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`category_id` text NOT NULL,
	`station_id` text,
	`name` text NOT NULL,
	`default_unit_id` text,
	`available` integer DEFAULT true NOT NULL,
	`image` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `menu_units` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`item_id` text NOT NULL,
	`name` text NOT NULL,
	`price` integer NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `units_item` ON `menu_units` (`store_id`,`item_id`);--> statement-breakpoint
CREATE TABLE `option_groups` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`multi` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `options` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`extra_price` integer DEFAULT 0 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`order_id` text NOT NULL,
	`item_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`item_name` text NOT NULL,
	`unit_name` text NOT NULL,
	`station_id` text,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`options_json` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`void_reason` text,
	`void_req` integer DEFAULT false NOT NULL,
	`stock_deducted` integer DEFAULT false NOT NULL,
	`conversion` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "order_items_status" CHECK(status IN ('new', 'cooking', 'ready', 'served', 'void'))
);
--> statement-breakpoint
CREATE INDEX `order_items_order` ON `order_items` (`order_id`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`code` text NOT NULL,
	`type` text NOT NULL,
	`channel` text NOT NULL,
	`source` text,
	`table_id` text,
	`customer_id` text,
	`customer_name` text,
	`phone` text,
	`address` text,
	`app_code` text,
	`pickup_at` integer,
	`deposit` integer,
	`deposit_method` text,
	`is_dine_in` integer DEFAULT false NOT NULL,
	`queue_no` integer,
	`status` text NOT NULL,
	`subtotal` integer NOT NULL,
	`discount` integer DEFAULT 0 NOT NULL,
	`discount_type` text,
	`discount_ref` text,
	`discount_label` text,
	`points_used` integer DEFAULT 0 NOT NULL,
	`points_discount` integer DEFAULT 0 NOT NULL,
	`points_earned` integer DEFAULT 0 NOT NULL,
	`total` integer NOT NULL,
	`method` text,
	`mix` text,
	`cod_due` integer DEFAULT false NOT NULL,
	`shift_id` text,
	`staff_id` text NOT NULL,
	`device_id` text NOT NULL,
	`price_mismatch` integer DEFAULT false NOT NULL,
	`synced_at` integer,
	`ready_at` integer,
	`closed_at` integer,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "orders_type" CHECK(type IN ('quick', 'table', 'preorder', 'delivery')),
	CONSTRAINT "orders_channel" CHECK(channel IN ('counter', 'dine_in', 'table', 'preorder', 'delivery')),
	CONSTRAINT "orders_status" CHECK(status IN ('new', 'paid', 'ready', 'completed', 'void')),
	CONSTRAINT "orders_method" CHECK(method IS NULL OR method IN ('cash', 'qr', 'mix', 'cod', 'app')),
	CONSTRAINT "orders_deposit_method" CHECK(deposit_method IS NULL OR deposit_method IN ('cash', 'qr'))
);
--> statement-breakpoint
CREATE INDEX `orders_day` ON `orders` (`store_id`,`business_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_code` ON `orders` (`store_id`,`code`);--> statement-breakpoint
CREATE TABLE `pairing_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "pairing_kind" CHECK(kind IN ('pos', 'display', 'manage', 'print_bridge'))
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`order_id` text NOT NULL,
	`shift_id` text,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`received` integer,
	`change` integer,
	`qr_code` text,
	`bank_ref` text,
	`qr_unmatched` integer DEFAULT false NOT NULL,
	`is_deposit` integer DEFAULT false NOT NULL,
	`is_refund` integer DEFAULT false NOT NULL,
	`points_redeemed` integer,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "payments_method" CHECK(method IN ('cash', 'qr', 'mix', 'cod', 'app'))
);
--> statement-breakpoint
CREATE INDEX `payments_day` ON `payments` (`store_id`,`business_date`);--> statement-breakpoint
CREATE INDEX `payments_qr` ON `payments` (`qr_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_bank_ref` ON `payments` (`bank_ref`);--> statement-breakpoint
CREATE TABLE `point_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`order_id` text,
	`type` text NOT NULL,
	`points` integer NOT NULL,
	`balance_after` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "point_logs_type" CHECK(type IN ('earn', 'redeem', 'expire', 'bonus'))
);
--> statement-breakpoint
CREATE INDEX `point_logs_customer` ON `point_logs` (`customer_id`);--> statement-breakpoint
CREATE TABLE `print_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`order_id` text,
	`type` text NOT NULL,
	`station_id` text,
	`status` text NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	`reprint` integer DEFAULT 0 NOT NULL,
	`payload` text NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "print_jobs_type" CHECK(type IN ('receipt', 'kitchen', 'shift', 'stock')),
	CONSTRAINT "print_jobs_status_ck" CHECK(status IN ('pending', 'sent', 'done', 'error'))
);
--> statement-breakpoint
CREATE INDEX `print_jobs_status` ON `print_jobs` (`store_id`,`status`);--> statement-breakpoint
CREATE TABLE `promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`value` integer NOT NULL,
	`max_discount` integer,
	`min_order` integer DEFAULT 0 NOT NULL,
	`hours` text,
	`start_date` text,
	`end_date` text,
	`channels` text,
	`active` integer DEFAULT true NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "promotions_type" CHECK(type IN ('pct', 'amt'))
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`base` text NOT NULL,
	`login` integer NOT NULL,
	`permissions` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`),
	CONSTRAINT "roles_base" CHECK(base IN ('owner', 'manager', 'staff', 'none'))
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`device_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`closed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sessions_staff` ON `sessions` (`staff_id`);--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`name` text NOT NULL,
	`cashier_id` text NOT NULL,
	`opened_by` text NOT NULL,
	`opening_cash` integer NOT NULL,
	`opened_at` integer NOT NULL,
	`staff_counted_cash` integer,
	`staff_counted_at` integer,
	`staff_note` text,
	`expected_cash` integer,
	`counted_cash` integer,
	`diff` integer,
	`keep_cash` integer,
	`hand_over` integer,
	`received` integer DEFAULT false NOT NULL,
	`note` text,
	`closed_by` text,
	`closed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `shifts_store` ON `shifts` (`store_id`,`closed_at`);--> statement-breakpoint
CREATE TABLE `staff` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`role_id` text NOT NULL,
	`pin_hash` text,
	`pin_salt` text,
	`pin_lookup` text,
	`phone` text,
	`shift` text,
	`active` integer DEFAULT true NOT NULL,
	`locked` integer DEFAULT false NOT NULL,
	`pin_fails` integer DEFAULT 0 NOT NULL,
	`pin_locked_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `staff_store` ON `staff` (`store_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `staff_pin_lookup` ON `staff` (`store_id`,`pin_lookup`);--> statement-breakpoint
CREATE TABLE `stations` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `stock_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`product_id` text NOT NULL,
	`type` text NOT NULL,
	`qty` integer NOT NULL,
	`con` integer,
	`reason` text DEFAULT '' NOT NULL,
	`staff_id` text NOT NULL,
	`approved_by` text,
	`void` integer DEFAULT false NOT NULL,
	`void_reason` text,
	`voided_by` text,
	`voided_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "stock_logs_type" CHECK(type IN ('in', 'out', 'meal', 'count'))
);
--> statement-breakpoint
CREATE INDEX `stock_logs_day` ON `stock_logs` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `stores` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`tax_rate` integer DEFAULT 45 NOT NULL,
	`wifi_note` text DEFAULT '' NOT NULL,
	`bank_bin` text,
	`bank_account` text,
	`bank_account_name` text,
	`zalo_oa_url` text,
	`milestone_gift_item_id` text,
	`locked_until` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tables` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`area_id` text,
	`name` text NOT NULL,
	`seats` integer DEFAULT 4 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `unit_stock` (
	`store_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`product_id` text NOT NULL,
	`grams` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `unit_id`, `product_id`)
);
