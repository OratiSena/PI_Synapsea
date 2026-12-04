ALTER TABLE synapsea.join_requests
  ADD COLUMN invited_by UUID REFERENCES synapsea.users(id) ON DELETE CASCADE;
CREATE INDEX join_requests_by_inviter ON synapsea.join_requests (invited_by)
  WHERE invited_by IS NOT NULL;

ALTER TABLE synapsea.patients ADD COLUMN is_personal BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE synapsea.patients p
SET is_personal = TRUE
FROM synapsea.users u
WHERE p.user_id = u.id AND u.role = 'user';

-- Student-owned profiles retain their membership foreign key. A null student_id
-- represents a teacher-owned profile, whose teaching scope is checked by the API.
ALTER TABLE synapsea.group_patient_shares ALTER COLUMN student_id DROP NOT NULL;
