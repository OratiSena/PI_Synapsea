ALTER TABLE synapsea.classes
  ALTER COLUMN organization_id DROP DEFAULT,
  DROP CONSTRAINT classes_organization_id_fkey,
  ADD CONSTRAINT classes_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES synapsea.organizations(id) ON DELETE CASCADE;

GRANT DELETE ON synapsea.organizations TO synapsea_runtime;
