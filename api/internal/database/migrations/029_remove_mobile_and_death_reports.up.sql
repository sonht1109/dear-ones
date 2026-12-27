DROP TABLE IF EXISTS death_report_trusted_actions;
DROP TABLE IF EXISTS death_report_tokens;
DROP TABLE IF EXISTS death_reports;
DROP TABLE IF EXISTS user_push_tokens;

ALTER TABLE trusted_contacts
  DROP COLUMN IF EXISTS can_verify_life,
  DROP COLUMN IF EXISTS can_corroborate_death;
ALTER TABLE switch_settings DROP COLUMN IF EXISTS death_report_response_hours;
ALTER TABLE sessions
  DROP COLUMN IF EXISTS client_type,
  DROP COLUMN IF EXISTS expiry_notified_at;
