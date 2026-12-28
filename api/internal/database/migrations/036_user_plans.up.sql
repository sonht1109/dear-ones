-- Current users and invites had no limits, so they get the larger plan.
ALTER TABLE users
    ADD COLUMN plan TEXT NOT NULL DEFAULT 'plus',
    ADD COLUMN plan_requested_at TIMESTAMPTZ,
    ADD COLUMN plan_request_note TEXT NOT NULL DEFAULT '';
ALTER TABLE invite_codes ADD COLUMN plan TEXT NOT NULL DEFAULT 'plus';
