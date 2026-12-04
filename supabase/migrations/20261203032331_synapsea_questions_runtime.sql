-- End-user visibility is enforced by the authenticated Express routes.
-- The server role is the only application role that can access these tables.
GRANT SELECT, INSERT ON synapsea.question_threads, synapsea.question_messages TO synapsea_runtime;
GRANT UPDATE (status, updated_at, resolved_at) ON synapsea.question_threads TO synapsea_runtime;
GRANT USAGE ON SEQUENCE synapsea.question_messages_id_seq TO synapsea_runtime;

CREATE POLICY question_threads_runtime_read ON synapsea.question_threads
  FOR SELECT TO synapsea_runtime USING (true);
CREATE POLICY question_threads_runtime_insert ON synapsea.question_threads
  FOR INSERT TO synapsea_runtime WITH CHECK (true);
CREATE POLICY question_threads_runtime_update ON synapsea.question_threads
  FOR UPDATE TO synapsea_runtime USING (true) WITH CHECK (true);
CREATE POLICY question_messages_runtime_read ON synapsea.question_messages
  FOR SELECT TO synapsea_runtime USING (true);
CREATE POLICY question_messages_runtime_insert ON synapsea.question_messages
  FOR INSERT TO synapsea_runtime WITH CHECK (true);
