ALTER TABLE synapsea.users DROP CONSTRAINT users_role_check;

UPDATE synapsea.users SET role = 'aluno' WHERE role = 'user';

ALTER TABLE synapsea.users
  ALTER COLUMN role SET DEFAULT 'aluno',
  ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'professor', 'aluno'));
