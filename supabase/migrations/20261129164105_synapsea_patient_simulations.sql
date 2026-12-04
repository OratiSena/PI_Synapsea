CREATE TABLE synapsea.patient_simulations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES synapsea.organizations (id) ON DELETE CASCADE,
  case_key TEXT NOT NULL,
  name TEXT NOT NULL,
  age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 130),
  observations TEXT NOT NULL,
  readings JSONB NOT NULL CHECK (jsonb_typeof(readings) = 'array'),
  UNIQUE (organization_id, case_key)
);

ALTER TABLE synapsea.patient_simulations ENABLE ROW LEVEL SECURITY;
CREATE POLICY backend_read ON synapsea.patient_simulations FOR SELECT TO synapsea_runtime USING (true);
REVOKE ALL ON synapsea.patient_simulations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON synapsea.patient_simulations TO synapsea_runtime;
