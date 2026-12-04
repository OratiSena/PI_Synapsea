ALTER TABLE synapsea.question_threads
  ADD COLUMN requester_role text NOT NULL DEFAULT 'aluno'
    CHECK (requester_role IN ('aluno', 'professor', 'admin')),
  ADD CONSTRAINT question_threads_class_requires_student
    CHECK (requester_role = 'aluno' OR class_id IS NULL);

ALTER TABLE synapsea.question_messages
  DROP CONSTRAINT question_messages_author_role_check,
  ADD CONSTRAINT question_messages_author_role_check
    CHECK (author_role IN ('aluno', 'professor', 'admin', 'system_admin'));
