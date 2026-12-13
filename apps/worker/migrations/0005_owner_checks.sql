-- Quản lý › Tiền & Két "Đối chiếu của chủ" + Tổng quan "Đã xử lý" + Kho "Hết hàng lúc" (làm theo prototype, 13/12/2026).

-- So đơn Grab/Shopee với app: 'ok' = có trên app, 'missing' = không có (→ thẻ Khẩn cấp ở Tổng quan).
ALTER TABLE `orders` ADD `app_check` text CHECK (app_check IS NULL OR app_check IN ('ok', 'missing'));--> statement-breakpoint
ALTER TABLE `orders` ADD `app_checked_by` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `app_checked_at` integer;--> statement-breakpoint

-- Lần gần nhất tồn thành phẩm về 0 (bán / bỏ) — cột "Hết hàng lúc" và gợi ý quay ("hết sớm").
ALTER TABLE `finished_products` ADD `sold_out_at` integer;--> statement-breakpoint

-- Mua thử bí mật: giờ mua, số tiền, ghi chú "mua gì, ai mua", đơn khớp (nếu có).
CREATE TABLE `mystery_buys` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`buy_time` text NOT NULL,
	`amount` integer NOT NULL,
	`note` text,
	`order_code` text,
	`cashier_name` text,
	`staff_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `mystery_buys_day` ON `mystery_buys` (`store_id`,`business_date`);--> statement-breakpoint

-- Thẻ Khẩn cấp / Nên xem chủ đã xử lý: kết quả (Không sao / Có sai phạm) + ghi chú. Mở lại = điền reopened_at.
CREATE TABLE `finding_resolutions` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`business_date` text NOT NULL,
	`finding_id` text NOT NULL,
	`title` text NOT NULL,
	`result` text NOT NULL CHECK (result IN ('ok', 'bad')),
	`note` text NOT NULL,
	`who` text,
	`money` integer DEFAULT 0 NOT NULL,
	`staff_id` text NOT NULL,
	`reopened_at` integer,
	`reopened_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `finding_resolutions_finding` ON `finding_resolutions` (`store_id`,`finding_id`);--> statement-breakpoint
CREATE INDEX `finding_resolutions_day` ON `finding_resolutions` (`store_id`,`business_date`);
