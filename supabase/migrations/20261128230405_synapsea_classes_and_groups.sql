CREATE TABLE synapsea.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0)
);

CREATE TABLE synapsea.class_teachers (
  class_id UUID REFERENCES synapsea.classes(id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES synapsea.users(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, teacher_id)
);

CREATE TABLE synapsea.class_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES synapsea.classes(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL CHECK (length(trim(name)) > 0),
  UNIQUE (class_id, name)
);

CREATE TABLE synapsea.group_students (
  group_id UUID REFERENCES synapsea.class_groups(id) ON DELETE CASCADE,
  student_id UUID REFERENCES synapsea.users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, student_id)
);

CREATE TABLE synapsea.group_patient_shares (
  group_id UUID NOT NULL,
  patient_id UUID REFERENCES synapsea.patients(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  PRIMARY KEY (group_id, patient_id),
  FOREIGN KEY (group_id, student_id) REFERENCES synapsea.group_students(group_id, student_id) ON DELETE CASCADE
);

CREATE INDEX class_teachers_by_teacher ON synapsea.class_teachers (teacher_id, class_id);
CREATE INDEX group_students_by_student ON synapsea.group_students (student_id, group_id);
CREATE INDEX group_patient_shares_by_patient ON synapsea.group_patient_shares (patient_id);
CREATE INDEX group_patient_shares_by_membership ON synapsea.group_patient_shares (group_id, student_id);

ALTER TABLE synapsea.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.class_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.class_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.group_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.group_patient_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY backend_access ON synapsea.classes TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.class_teachers TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.class_groups TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.group_students TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON synapsea.group_patient_shares TO synapsea_runtime USING (true) WITH CHECK (true);

REVOKE ALL ON synapsea.classes, synapsea.class_teachers, synapsea.class_groups,
  synapsea.group_students, synapsea.group_patient_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON synapsea.classes, synapsea.class_teachers, synapsea.class_groups,
  synapsea.group_students, synapsea.group_patient_shares TO synapsea_runtime;
GRANT DELETE ON synapsea.class_teachers, synapsea.group_students, synapsea.group_patient_shares
  TO synapsea_runtime;
