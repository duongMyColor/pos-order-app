-- DB-05 (10-database-d1.md v0.3): stock_logs chỉ được sửa các cột hủy phiếu, đúng 1 lần.
-- Thêm cột edit_of, photo (migration 0002) vào danh sách cột bị khóa.
DROP TRIGGER IF EXISTS stock_logs_no_update;
--> statement-breakpoint
CREATE TRIGGER stock_logs_no_update BEFORE UPDATE ON stock_logs
WHEN NOT (
  OLD.id IS NEW.id AND OLD.product_id IS NEW.product_id AND OLD.type IS NEW.type
  AND OLD.qty IS NEW.qty AND OLD.con IS NEW.con AND OLD.reason IS NEW.reason
  AND OLD.staff_id IS NEW.staff_id AND OLD.approved_by IS NEW.approved_by
  AND OLD.created_at IS NEW.created_at AND OLD.business_date IS NEW.business_date
  AND OLD.edit_of IS NEW.edit_of AND OLD.photo IS NEW.photo
  AND OLD.void = 0
)
BEGIN SELECT RAISE(ABORT, 'stock_logs is append-only (only void allowed once)'); END;
