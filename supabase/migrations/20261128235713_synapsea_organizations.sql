CREATE TABLE synapsea.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0)
);

CREATE TABLE synapsea.organization_teachers (
  organization_id UUID REFERENCES synapsea.organizations(id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES synapsea.users(id) ON DELETE CASCADE,
  PRIMARY KEY (organization_id, teacher_id)
);

ALTER TABLE synapsea.classes ADD COLUMN organization_id UUID
  REFERENCES synapsea.organizations(id) ON DELETE RESTRICT;

DO $$
DECLARE initial_organization UUID;
BEGIN
  INSERT INTO synapsea.organizations (name) VALUES ('Organização inicial')
    RETURNING id INTO initial_organization;

  UPDATE synapsea.classes SET organization_id = initial_organization;
  INSERT INTO synapsea.organization_teachers (organization_id, teacher_id)
    SELECT DISTINCT initial_organization, teacher_id FROM synapsea.class_teachers;

  -- Preserve class creation from the old deployment during the transition.
  EXECUTE format('ALTER TABLE synapsea.classes ALTER COLUMN organization_id SET DEFAULT %L',
    initial_organization);
END
$$;

ALTER TABLE synapsea.classes ALTER COLUMN organization_id SET NOT NULL;
CREATE INDEX classes_by_organization ON synapsea.classes (organization_id);
CREATE INDEX organization_teachers_by_teacher ON synapsea.organization_teachers (teacher_id, organization_id);

ALTER TABLE synapsea.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.organization_teachers ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_access ON synapsea.organizations TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.organization_teachers TO synapsea_runtime USING (true) WITH CHECK (true);
REVOKE ALL ON synapsea.organizations, synapsea.organization_teachers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON synapsea.organizations, synapsea.organization_teachers TO synapsea_runtime;
