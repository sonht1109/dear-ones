-- The owner chooses for each recipient. Current recipients got an email without a link, so it stays off for them.
ALTER TABLE beneficiaries ADD COLUMN needs_confirmation BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_beneficiaries_confirm_token ON beneficiaries (email_confirm_token) WHERE email_confirm_token IS NOT NULL;
