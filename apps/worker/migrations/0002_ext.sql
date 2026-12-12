CREATE TABLE `approval_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`type` text NOT NULL,
	`ref_id` text NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`amount` integer,
	`reason` text NOT NULL,
	`requested_by` text NOT NULL,
	`requested_name` text NOT NULL,
	`approver_base` text NOT NULL,
	`status` text NOT NULL,
	`decided_by` text,
	`decided_name` text,
	`decided_at` integer,
	`decision_reason` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "approvals_type" CHECK(type IN ('expense', 'stock_edit', 'stock_void', 'ingredient_purchase')),
	CONSTRAINT "approvals_base" CHECK(approver_base IN ('manager', 'owner')),
	CONSTRAINT "approvals_status_ck" CHECK(status IN ('pending', 'approved', 'rejected', 'expired'))
);
--> statement-breakpoint
CREATE INDEX `approvals_status` ON `approval_requests` (`store_id`,`status`);--> statement-breakpoint
CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`price` integer NOT NULL,
	`months` integer NOT NULL,
	`bought_on` text NOT NULL,
	`paid_with` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "assets_paid_with" CHECK(paid_with IN ('bank', 'cash', 'existing'))
);
--> statement-breakpoint
CREATE TABLE `book_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`day` text NOT NULL,
	`group` text NOT NULL,
	`direction` text NOT NULL,
	`fund` text NOT NULL,
	`amount` integer NOT NULL,
	`description` text NOT NULL,
	`doc` text,
	`source` text NOT NULL,
	`period` text,
	`pair_id` text,
	`ref_type` text,
	`ref_id` text,
	`staff_id` text NOT NULL,
	`edited` integer DEFAULT false NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "book_group" CHECK("group" IN ('ban', 'thukhac', 'coc', 'appve', 'von', 'phiapp', 'hoantien', 'nguyenlieu', 'vanhanh', 'luong', 'matbang', 'diennuoc', 'khac', 'thue', 'trano', 'rutvon', 'taisan', 'chuyenquy', 'chenhquy', 'boithuong', 'dieuchinh')),
	CONSTRAINT "book_direction" CHECK(direction IN ('in', 'out')),
	CONSTRAINT "book_fund" CHECK(fund IN ('cash', 'bank', 'app', 'none')),
	CONSTRAINT "book_source" CHECK(source IN ('manual', 'adj', 'transfer', 'auto_saved'))
);
--> statement-breakpoint
CREATE INDEX `book_day` ON `book_entries` (`store_id`,`day`);--> statement-breakpoint
CREATE TABLE `book_locks` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`kind` text NOT NULL,
	`period` text NOT NULL,
	`snapshot` text NOT NULL,
	`locked_by` text NOT NULL,
	`locked_at` integer NOT NULL,
	`unlocked_by` text,
	`unlocked_at` integer,
	`unlock_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "book_locks_kind" CHECK(kind IN ('day', 'month'))
);
--> statement-breakpoint
CREATE INDEX `book_locks_period` ON `book_locks` (`store_id`,`kind`,`period`);--> statement-breakpoint
CREATE TABLE `fund_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`day` text NOT NULL,
	`fund` text NOT NULL,
	`expected` integer NOT NULL,
	`actual` integer NOT NULL,
	`diff` integer NOT NULL,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "fund_checks_fund" CHECK(fund IN ('cash', 'bank'))
);
--> statement-breakpoint
CREATE INDEX `fund_checks_day` ON `fund_checks` (`store_id`,`day`);--> statement-breakpoint
CREATE TABLE `ingredient_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`system_qty` integer NOT NULL,
	`actual_qty` integer NOT NULL,
	`diff` integer NOT NULL,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ing_count_day` ON `ingredient_counts` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `ingredient_purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`batch_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`total` integer NOT NULL,
	`supplier` text NOT NULL,
	`payment` text NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	`paid_at` integer,
	`photo` text,
	`staff_id` text NOT NULL,
	`void` integer DEFAULT false NOT NULL,
	`void_reason` text,
	`voided_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "ing_buy_payment" CHECK(payment IN ('cash', 'bank', 'debt'))
);
--> statement-breakpoint
CREATE INDEX `ing_buy_day` ON `ingredient_purchases` (`store_id`,`business_date`);--> statement-breakpoint
CREATE INDEX `ing_buy_batch` ON `ingredient_purchases` (`batch_id`);--> statement-breakpoint
CREATE TABLE `ingredients` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`stock` integer DEFAULT 0 NOT NULL,
	`low` integer DEFAULT 0 NOT NULL,
	`cost` integer DEFAULT 0 NOT NULL,
	`off` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `raw_buys` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`raw_id` text NOT NULL,
	`con` integer NOT NULL,
	`amount` integer NOT NULL,
	`supplier` text NOT NULL,
	`payment` text NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	`paid_at` integer,
	`photo` text NOT NULL,
	`staff_id` text NOT NULL,
	`flag` text,
	`farm_checked` integer DEFAULT false NOT NULL,
	`void` integer DEFAULT false NOT NULL,
	`void_reason` text,
	`voided_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "raw_buys_payment" CHECK(payment IN ('debt', 'cash', 'bank'))
);
--> statement-breakpoint
CREATE INDEX `raw_buys_day` ON `raw_buys` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `raw_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`raw_id` text NOT NULL,
	`counted` integer NOT NULL,
	`expected` integer NOT NULL,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `raw_counts_day` ON `raw_counts` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `raw_losses` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`raw_id` text NOT NULL,
	`con` integer NOT NULL,
	`reason` text NOT NULL,
	`photo` text NOT NULL,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `raw_losses_day` ON `raw_losses` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `raw_meats` (
	`id` text NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`per_con` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `stock_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`product_id` text NOT NULL,
	`pos_qty` integer NOT NULL,
	`actual_qty` integer NOT NULL,
	`variance` integer NOT NULL,
	`variance_pct` integer NOT NULL,
	`in_qty` integer DEFAULT 0 NOT NULL,
	`discard_qty` integer DEFAULT 0 NOT NULL,
	`keep_qty` integer DEFAULT 0 NOT NULL,
	`note` text,
	`photo` text,
	`closed_by` text NOT NULL,
	`confirmed_by` text NOT NULL,
	`closed_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `stock_counts_day` ON `stock_counts` (`store_id`,`business_date`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`shift_id` text,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	`source` text NOT NULL,
	`photo` text,
	`recipient` text,
	`staff_id` text NOT NULL,
	`status` text DEFAULT 'done' NOT NULL,
	`approval_id` text,
	`approved_by` text,
	`ref_type` text,
	`ref_id` text,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "expenses_category" CHECK(category IN ('nhapthit', 'nhapphu', 'than', 'da', 'dien', 'luong', 'khac')),
	CONSTRAINT "expenses_source" CHECK(source IN ('cash', 'bank')),
	CONSTRAINT "expenses_status" CHECK(status IN ('done', 'pending', 'approved', 'rejected'))
);
--> statement-breakpoint
INSERT INTO `__new_expenses`("id", "store_id", "business_date", "shift_id", "category", "description", "amount", "source", "photo", "staff_id", "approved_by", "voided_at", "voided_by", "void_reason", "created_at", "updated_at") SELECT "id", "store_id", "business_date", "shift_id", CASE "category" WHEN 'than_gas' THEN 'than' WHEN 'rau' THEN 'nhapphu' WHEN 'nhap_nguyen_lieu' THEN 'nhapphu' ELSE "category" END, "description", "amount", "source", "photo", "staff_id", "approved_by", "voided_at", "voided_by", "void_reason", "created_at", "updated_at" FROM `expenses`;--> statement-breakpoint
DROP TABLE `expenses`;--> statement-breakpoint
ALTER TABLE `__new_expenses` RENAME TO `expenses`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `expenses_day` ON `expenses` (`store_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `__new_promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`value` integer NOT NULL,
	`max_discount` integer,
	`buy` text,
	`gift` text,
	`combo` text,
	`min_order` integer DEFAULT 0 NOT NULL,
	`hours` text,
	`weekdays` text,
	`start_date` text,
	`end_date` text,
	`channels` text,
	`usage_limit` integer,
	`per_customer` integer,
	`used` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "promotions_type" CHECK(type IN ('pct', 'amt', 'gift', 'combo'))
);
--> statement-breakpoint
INSERT INTO `__new_promotions`("id", "store_id", "name", "type", "value", "max_discount", "min_order", "hours", "start_date", "end_date", "channels", "active", "created_by", "created_at", "updated_at") SELECT "id", "store_id", "name", "type", "value", "max_discount", "min_order", "hours", "start_date", "end_date", "channels", "active", "created_by", "created_at", "updated_at" FROM `promotions`;--> statement-breakpoint
DROP TABLE `promotions`;--> statement-breakpoint
ALTER TABLE `__new_promotions` RENAME TO `promotions`;--> statement-breakpoint
ALTER TABLE `orders` ADD `note` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `kitchen_at` integer;--> statement-breakpoint
ALTER TABLE `shifts` ADD `received_by` text;--> statement-breakpoint
ALTER TABLE `shifts` ADD `received_at` integer;--> statement-breakpoint
ALTER TABLE `stock_logs` ADD `edit_of` text;--> statement-breakpoint
ALTER TABLE `stock_logs` ADD `photo` text;--> statement-breakpoint
CREATE TABLE `__new_stores` (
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
	`tax_vat` integer DEFAULT 30 NOT NULL,
	`tax_pit` integer DEFAULT 15 NOT NULL,
	`tax_threshold` integer DEFAULT 1000000000 NOT NULL,
	`tax_ex_app` integer DEFAULT false NOT NULL,
	`tax_mode` text DEFAULT 'all' NOT NULL,
	`app_fee` text DEFAULT '{"GrabFood":250,"ShopeeFood":250}' NOT NULL,
	`fixed_cost` text DEFAULT '{"rent":0,"salary":0,"util":0,"other":0}' NOT NULL,
	`opening_cash` integer,
	`opening_bank` integer,
	`books_start` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "stores_tax_mode" CHECK(tax_mode IN ('all', 'over'))
);
--> statement-breakpoint
INSERT INTO `__new_stores`("id", "name", "address", "phone", "tax_rate", "wifi_note", "bank_bin", "bank_account", "bank_account_name", "zalo_oa_url", "milestone_gift_item_id", "locked_until", "created_at", "updated_at") SELECT "id", "name", "address", "phone", "tax_rate", "wifi_note", "bank_bin", "bank_account", "bank_account_name", "zalo_oa_url", "milestone_gift_item_id", "locked_until", "created_at", "updated_at" FROM `stores`;--> statement-breakpoint
DROP TABLE `stores`;--> statement-breakpoint
ALTER TABLE `__new_stores` RENAME TO `stores`;