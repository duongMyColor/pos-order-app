-- Cài đặt › Hạn mức: mức lệch két chấp nhận (đồng), thay hằng số 20.000₫ (shift-cashier.md "Mức lệch").
ALTER TABLE `stores` ADD `cash_diff_limit` integer DEFAULT 20000 NOT NULL;--> statement-breakpoint
-- Cài đặt › Menu & giá: [Xóa] món = ẩn khỏi menu (xóa mềm), lịch sử đơn giữ nguyên (order_items lưu tên món).
ALTER TABLE `menu_items` ADD `deleted_at` integer;
