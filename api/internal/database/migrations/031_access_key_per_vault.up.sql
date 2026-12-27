-- Keys made before this change use a predictable salt and cannot be opened any more.
-- Remove them, so that the owner sees that the recipient has no access.
DELETE FROM vault_beneficiaries;

ALTER TABLE vault_beneficiaries ADD COLUMN hint TEXT NOT NULL DEFAULT '';

ALTER TABLE beneficiaries
    DROP COLUMN secret_question_enc,
    DROP COLUMN secret_answer_hash;
