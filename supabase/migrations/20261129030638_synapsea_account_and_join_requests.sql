ALTER TABLE synapsea.users DROP CONSTRAINT users_role_check,
  ALTER COLUMN role SET DEFAULT 'user',
  ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'professor', 'aluno', 'user'));

CREATE TABLE synapsea.organization_students (
  organization_id UUID REFERENCES synapsea.organizations(id) ON DELETE CASCADE,
  student_id UUID REFERENCES synapsea.users(id) ON DELETE CASCADE,
  PRIMARY KEY (organization_id, student_id)
);

CREATE TABLE synapsea.class_students (
  class_id UUID REFERENCES synapsea.classes(id) ON DELETE CASCADE,
  student_id UUID REFERENCES synapsea.users(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, student_id)
);

CREATE TABLE synapsea.join_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES synapsea.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES synapsea.organizations(id) ON DELETE CASCADE,
  class_id UUID REFERENCES synapsea.classes(id) ON DELETE CASCADE,
  group_id UUID REFERENCES synapsea.class_groups(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES synapsea.users(id) ON DELETE SET NULL,
  CHECK (group_id IS NULL OR class_id IS NOT NULL)
);

CREATE UNIQUE INDEX join_requests_one_pending
  ON synapsea.join_requests (student_id, (COALESCE(group_id, class_id, organization_id))) WHERE status = 'pending';
CREATE INDEX join_requests_by_student ON synapsea.join_requests (student_id);
CREATE INDEX join_requests_by_organization ON synapsea.join_requests (organization_id);
CREATE INDEX join_requests_by_class ON synapsea.join_requests (class_id);
CREATE INDEX join_requests_by_group ON synapsea.join_requests (group_id);
CREATE INDEX join_requests_by_reviewer ON synapsea.join_requests (decided_by);
CREATE INDEX organization_students_by_student ON synapsea.organization_students (student_id, organization_id);
CREATE INDEX class_students_by_student ON synapsea.class_students (student_id, class_id);

ALTER TABLE synapsea.organization_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.join_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON synapsea.organization_students TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.class_students TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.join_requests TO synapsea_runtime USING (true) WITH CHECK (true);
REVOKE ALL ON synapsea.organization_students, synapsea.class_students, synapsea.join_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON synapsea.organization_students, synapsea.class_students, synapsea.join_requests TO synapsea_runtime;
GRANT UPDATE ON synapsea.join_requests TO synapsea_runtime;
