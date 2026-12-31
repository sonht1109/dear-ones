ALTER TABLE switch_settings RENAME COLUMN reminder1_days_before TO reminder1_hours_before;
ALTER TABLE switch_settings ALTER COLUMN reminder1_hours_before SET DEFAULT 48;
UPDATE switch_settings SET reminder1_hours_before = reminder1_hours_before * 24;
