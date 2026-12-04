CREATE TABLE synapsea.organization_admins (
  admin_id UUID PRIMARY KEY REFERENCES synapsea.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES synapsea.organizations(id) ON DELETE CASCADE
);
CREATE INDEX organization_admins_by_organization ON synapsea.organization_admins (organization_id);
ALTER TABLE synapsea.organization_admins ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON synapsea.organization_admins TO synapsea_runtime USING (true);
REVOKE ALL ON synapsea.organization_admins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON synapsea.organization_admins TO synapsea_runtime;

INSERT INTO synapsea.organization_admins (admin_id, organization_id)
SELECT u.id, o.id
FROM synapsea.users u
JOIN synapsea.organizations o ON upper(o.name) = 'SENAC'
WHERE u.role = 'admin' AND (SELECT count(*) FROM synapsea.organizations) = 1;

CREATE VIEW synapsea.academic_memberships WITH (security_invoker = true) AS
SELECT organization_id, admin_id AS user_id, 'admin'::text AS role FROM synapsea.organization_admins
UNION
SELECT organization_id, teacher_id, 'professor' FROM synapsea.organization_teachers
UNION
SELECT c.organization_id, t.teacher_id, 'professor'
FROM synapsea.class_teachers t JOIN synapsea.classes c ON c.id = t.class_id
UNION
SELECT organization_id, student_id, 'aluno' FROM synapsea.organization_students
UNION
SELECT c.organization_id, s.student_id, 'aluno'
FROM synapsea.class_students s JOIN synapsea.classes c ON c.id = s.class_id
UNION
SELECT c.organization_id, s.student_id, 'aluno'
FROM synapsea.group_students s
JOIN synapsea.class_groups g ON g.id = s.group_id JOIN synapsea.classes c ON c.id = g.class_id;

REVOKE ALL ON synapsea.academic_memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT ON synapsea.academic_memberships TO synapsea_runtime;

ALTER TABLE synapsea.devices ADD COLUMN organization_id UUID
  REFERENCES synapsea.organizations(id) ON DELETE SET NULL;
CREATE INDEX devices_by_organization ON synapsea.devices (organization_id);

WITH latest_group AS (
  SELECT DISTINCT ON (a.device_id) a.device_id, c.organization_id
  FROM synapsea.device_assignments a
  JOIN synapsea.class_groups g ON g.id = a.group_id JOIN synapsea.classes c ON c.id = g.class_id
  ORDER BY a.device_id, a.active DESC NULLS LAST, a.created_at DESC, a.id DESC
)
UPDATE synapsea.devices d SET organization_id = latest_group.organization_id
FROM latest_group WHERE d.id = latest_group.device_id;

UPDATE synapsea.devices d SET organization_id = oa.organization_id
FROM synapsea.organization_admins oa WHERE d.organization_id IS NULL AND d.registered_by = oa.admin_id;
