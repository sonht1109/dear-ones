-- Days cannot hold all values, so round up to a full day.
UPDATE switch_settings SET reminder1_hours_before = (reminder1_hours_before + 23) / 24;
ALTER TABLE switch_settings ALTER COLUMN reminder1_hours_before SET DEFAULT 2;
ALTER TABLE switch_settings RENAME COLUMN reminder1_hours_before TO reminder1_days_before;
