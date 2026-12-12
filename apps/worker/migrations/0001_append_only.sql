-- DB-05: nhật ký, thanh toán, biến động kho, lịch sử điểm chỉ ghi thêm.
-- Sửa sai bằng dòng điều chỉnh (features/audit-log.md).
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER payments_no_update BEFORE UPDATE ON payments
WHEN NOT (
  OLD.id IS NEW.id AND OLD.order_id IS NEW.order_id AND OLD.method IS NEW.method
  AND OLD.amount IS NEW.amount AND OLD.received IS NEW.received AND OLD.change IS NEW.change
  AND OLD.is_deposit IS NEW.is_deposit AND OLD.is_refund IS NEW.is_refund
  AND OLD.created_at IS NEW.created_at AND OLD.business_date IS NEW.business_date
)
BEGIN SELECT RAISE(ABORT, 'payments is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'payments is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER stock_logs_no_update BEFORE UPDATE ON stock_logs
WHEN NOT (
  OLD.id IS NEW.id AND OLD.product_id IS NEW.product_id AND OLD.type IS NEW.type
  AND OLD.qty IS NEW.qty AND OLD.con IS NEW.con AND OLD.reason IS NEW.reason
  AND OLD.staff_id IS NEW.staff_id AND OLD.approved_by IS NEW.approved_by
  AND OLD.created_at IS NEW.created_at AND OLD.business_date IS NEW.business_date
  AND OLD.void = 0
)
BEGIN SELECT RAISE(ABORT, 'stock_logs is append-only (only void allowed once)'); END;
--> statement-breakpoint
CREATE TRIGGER stock_logs_no_delete BEFORE DELETE ON stock_logs
BEGIN SELECT RAISE(ABORT, 'stock_logs is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER point_logs_no_update BEFORE UPDATE ON point_logs
BEGIN SELECT RAISE(ABORT, 'point_logs is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER point_logs_no_delete BEFORE DELETE ON point_logs
BEGIN SELECT RAISE(ABORT, 'point_logs is append-only'); END;
