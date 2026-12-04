ALTER TABLE synapsea.users DROP CONSTRAINT users_role_check,
  ADD CONSTRAINT users_role_check CHECK (role IN ('system_admin', 'admin', 'professor', 'aluno', 'user'));
