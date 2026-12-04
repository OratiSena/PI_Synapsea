CREATE TABLE synapsea.question_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES synapsea.users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES synapsea.organizations(id) ON DELETE CASCADE,
  -- Keep the original routing and labels in history when a class or group changes.
  class_id uuid,
  group_id uuid,
  organization_name text NOT NULL,
  class_name text,
  group_name text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'resolved')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((class_id IS NULL) = (class_name IS NULL)),
  CHECK ((group_id IS NULL) = (group_name IS NULL)),
  CHECK (group_id IS NULL OR class_id IS NOT NULL),
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);

CREATE TABLE synapsea.question_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES synapsea.question_threads(id) ON DELETE CASCADE,
  author_id uuid REFERENCES synapsea.users(id) ON DELETE SET NULL,
  author_role text NOT NULL CHECK (author_role IN ('aluno', 'professor')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX question_threads_student_idx ON synapsea.question_threads (student_id, updated_at DESC);
CREATE INDEX question_threads_org_idx ON synapsea.question_threads (organization_id, updated_at DESC);
CREATE INDEX question_threads_class_idx ON synapsea.question_threads (class_id) WHERE class_id IS NOT NULL;
CREATE INDEX question_threads_pending_idx ON synapsea.question_threads (organization_id, class_id) WHERE status = 'pending';
CREATE INDEX question_messages_thread_idx ON synapsea.question_messages (thread_id, id);
CREATE INDEX question_messages_author_idx ON synapsea.question_messages (author_id);

ALTER TABLE synapsea.question_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE synapsea.question_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON synapsea.question_threads, synapsea.question_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE synapsea.question_messages_id_seq FROM PUBLIC, anon, authenticated;
