-- Restores the tables and columns, but not the deleted data.
ALTER TABLE sessions ADD COLUMN client_type TEXT NOT NULL DEFAULT 'web';
ALTER TABLE sessions ADD COLUMN expiry_notified_at TIMESTAMPTZ;
ALTER TABLE switch_settings ADD COLUMN death_report_response_hours INT NOT NULL DEFAULT 24;
ALTER TABLE trusted_contacts
  ADD COLUMN can_verify_life      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN can_corroborate_death BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS user_push_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT        NOT NULL,
  platform   TEXT        NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at TIMESTAMP   NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, token)
);
ALTER TABLE user_push_tokens
  DROP CONSTRAINT IF EXISTS user_push_tokens_platform_check;

ALTER TABLE user_push_tokens
  ADD CONSTRAINT user_push_tokens_platform_check
  CHECK (platform IN ('apns', 'fcm'));

-- Magic link tokens sent to a beneficiary's email to verify identity before submitting a death report
CREATE TABLE death_report_tokens (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    token_hash        TEXT NOT NULL UNIQUE,
    reporter_email    TEXT NOT NULL,
    owner_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    beneficiary_id    UUID REFERENCES beneficiaries(id) ON DELETE SET NULL,
    expires_at        TIMESTAMPTZ NOT NULL,
    used_at           TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Submitted death reports
CREATE TABLE death_reports (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reporter_email          TEXT NOT NULL,
    owner_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    beneficiary_id          UUID REFERENCES beneficiaries(id) ON DELETE SET NULL,
    status                  TEXT NOT NULL DEFAULT 'pending',   -- pending | dismissed | triggered
    response_deadline       TIMESTAMPTZ NOT NULL,
    halfway_alert_sent      BOOLEAN NOT NULL DEFAULT FALSE,
    verify_token_hash       TEXT,
    verify_token_expires    TIMESTAMPTZ,
    date_of_passing         TEXT,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at             TIMESTAMPTZ
);

CREATE INDEX idx_death_reports_owner_status ON death_reports(owner_id, status);
CREATE INDEX idx_death_reports_status_deadline ON death_reports(status, response_deadline) WHERE status = 'pending';

-- Tokens issued to trusted contacts when a death report is submitted.
-- action: 'verify_life' (dismisses the report) | 'corroborate' (shortens the response window)
CREATE TABLE death_report_trusted_actions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    death_report_id UUID NOT NULL REFERENCES death_reports(id) ON DELETE CASCADE,
    contact_id      UUID NOT NULL REFERENCES trusted_contacts(id) ON DELETE CASCADE,
    contact_email   TEXT NOT NULL,
    contact_name    TEXT NOT NULL,
    action          TEXT NOT NULL,
    token_hash      TEXT NOT NULL UNIQUE,
    token_expires   TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_death_report_trusted_actions_report ON death_report_trusted_actions(death_report_id);
