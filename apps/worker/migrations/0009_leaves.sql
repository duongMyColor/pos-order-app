-- Migration 0009: Nghỉ phép (attendance.md v1.2)
CREATE TABLE IF NOT EXISTS leaves (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  day TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('P', 'KP', 'O')),
  reason TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS leaves_staff_day ON leaves (store_id, staff_id, day);

ALTER TABLE stores ADD COLUMN paid_leave INTEGER NOT NULL DEFAULT 0;
