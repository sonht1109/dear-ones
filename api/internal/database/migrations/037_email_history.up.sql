-- Nothing ever wrote to email_queue. The new table has no email contents, because they can have secret links.
DROP TABLE email_queue;

CREATE TABLE email_history (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    to_email      TEXT NOT NULL,
    template_name TEXT NOT NULL,
    status        TEXT NOT NULL CHECK (status IN ('sent','failed')),
    error_message TEXT NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_email_history_created_at ON email_history (created_at);
