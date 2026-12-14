-- BQGQ: giá nhập/kg khi nhập lò (bookkeeping.md)
ALTER TABLE stock_logs ADD COLUMN unit_cost INTEGER;

-- SIDE_COST: phụ liệu kèm món (nước chấm, rau sống, hộp xốp…)
ALTER TABLE unit_stock ADD COLUMN side_cost INTEGER NOT NULL DEFAULT 0;
