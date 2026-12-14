-- Add wage configuration to staff (attendance.md payroll)
ALTER TABLE staff ADD COLUMN wage_type TEXT NOT NULL DEFAULT 'daily';
ALTER TABLE staff ADD COLUMN wage_rate INTEGER NOT NULL DEFAULT 0;

-- Add food cost threshold to stores (bookkeeping.md food cost %)
ALTER TABLE stores ADD COLUMN food_cost_threshold INTEGER NOT NULL DEFAULT 400;
