ALTER TABLE synapsea.organization_students
  ADD COLUMN expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '1 year');

-- Each existing student starts with a full year at rollout, including students
-- whose only previous link was through a class or group.
INSERT INTO synapsea.organization_students (organization_id, student_id)
SELECT m.organization_id, m.user_id
FROM synapsea.academic_memberships m
JOIN synapsea.users u ON u.id = m.user_id
WHERE m.role = 'aluno' AND u.role = 'aluno'
ON CONFLICT DO NOTHING;

UPDATE synapsea.users u SET role = 'user'
WHERE u.role = 'aluno' AND NOT EXISTS (
  SELECT 1 FROM synapsea.organization_students m WHERE m.student_id = u.id
);

CREATE INDEX organization_students_by_expiration ON synapsea.organization_students (expires_at);
GRANT UPDATE, DELETE ON synapsea.organization_students TO synapsea_runtime;
GRANT DELETE ON synapsea.class_students TO synapsea_runtime;

CREATE TABLE synapsea.enrollment_renewals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  student_id UUID NOT NULL,
  period_expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES synapsea.users(id) ON DELETE SET NULL,
  FOREIGN KEY (organization_id, student_id)
    REFERENCES synapsea.organization_students(organization_id, student_id) ON DELETE CASCADE,
  UNIQUE (organization_id, student_id, period_expires_at)
);

CREATE INDEX enrollment_renewals_pending_by_org ON synapsea.enrollment_renewals (organization_id, created_at)
  WHERE status = 'pending';
CREATE INDEX enrollment_renewals_by_reviewer ON synapsea.enrollment_renewals (decided_by);
ALTER TABLE synapsea.enrollment_renewals ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON synapsea.enrollment_renewals TO synapsea_runtime USING (true) WITH CHECK (true);
REVOKE ALL ON synapsea.enrollment_renewals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON synapsea.enrollment_renewals TO synapsea_runtime;

CREATE FUNCTION synapsea.clear_student_role() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE synapsea.users u SET role = 'user'
  WHERE u.id = OLD.student_id AND u.role = 'aluno' AND NOT EXISTS (
    SELECT 1 FROM synapsea.organization_students m WHERE m.student_id = u.id
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER organization_student_role_after_delete
AFTER DELETE ON synapsea.organization_students
FOR EACH ROW EXECUTE FUNCTION synapsea.clear_student_role();

CREATE FUNCTION synapsea.remove_student_enrollment(
  member_id UUID, org_id UUID, only_expired BOOLEAN DEFAULT FALSE
) RETURNS BOOLEAN LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM synapsea.users WHERE id = member_id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM synapsea.organization_students m
    WHERE m.organization_id = org_id AND m.student_id = member_id
      AND (NOT only_expired OR m.expires_at <= statement_timestamp())
  ) THEN
    RETURN FALSE;
  END IF;

  DELETE FROM synapsea.group_students gs USING synapsea.class_groups g, synapsea.classes c
    WHERE gs.student_id = member_id AND gs.group_id = g.id AND g.class_id = c.id AND c.organization_id = org_id;
  DELETE FROM synapsea.class_students cs USING synapsea.classes c
    WHERE cs.student_id = member_id AND cs.class_id = c.id AND c.organization_id = org_id;
  UPDATE synapsea.join_requests SET status = 'rejected', decided_at = now()
    WHERE student_id = member_id AND organization_id = org_id AND status = 'pending';
  DELETE FROM synapsea.organization_students WHERE organization_id = org_id AND student_id = member_id;
  RETURN TRUE;
END;
$$;

CREATE FUNCTION synapsea.expire_student_enrollments() RETURNS INT
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  enrollment RECORD;
  removed INT := 0;
BEGIN
  FOR enrollment IN
    SELECT student_id, organization_id FROM synapsea.organization_students
    WHERE expires_at <= statement_timestamp() ORDER BY student_id, organization_id
  LOOP
    IF synapsea.remove_student_enrollment(enrollment.student_id, enrollment.organization_id, TRUE) THEN
      removed := removed + 1;
    END IF;
  END LOOP;
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION synapsea.clear_student_role(),
  synapsea.remove_student_enrollment(UUID, UUID, BOOLEAN),
  synapsea.expire_student_enrollments() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION synapsea.remove_student_enrollment(UUID, UUID, BOOLEAN),
  synapsea.expire_student_enrollments() TO synapsea_runtime;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
SELECT cron.schedule('synapsea-expire-student-enrollments', '*/15 * * * *',
  'SELECT synapsea.expire_student_enrollments();');
