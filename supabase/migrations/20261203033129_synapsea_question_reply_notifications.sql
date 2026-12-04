ALTER TABLE synapsea.question_threads
  ADD COLUMN student_read_message_id bigint NOT NULL DEFAULT 0 CHECK (student_read_message_id >= 0);

GRANT UPDATE (student_read_message_id) ON synapsea.question_threads TO synapsea_runtime;
