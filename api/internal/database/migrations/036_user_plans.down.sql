ALTER TABLE invite_codes DROP COLUMN plan;
ALTER TABLE users
    DROP COLUMN plan_request_note,
    DROP COLUMN plan_requested_at,
    DROP COLUMN plan;
