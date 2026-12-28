-- The server checks the values. An unknown value never stops an email, because the server then uses English.
ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE beneficiaries ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE trusted_contacts ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
