ALTER TABLE beneficiaries
    ADD COLUMN secret_question_enc TEXT,
    ADD COLUMN secret_answer_hash TEXT;

ALTER TABLE vault_beneficiaries DROP COLUMN hint;
