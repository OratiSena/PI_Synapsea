USE synapsea;

ALTER TABLE users
  ADD COLUMN email_verification_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN email_verification_hash CHAR(64) NULL,
  ADD COLUMN email_verification_expires_at DATETIME NULL,
  ADD COLUMN password_reset_hash CHAR(64) NULL,
  ADD COLUMN password_reset_expires_at DATETIME NULL,
  ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 0,
  ADD UNIQUE INDEX idx_users_email_verification_hash (email_verification_hash),
  ADD UNIQUE INDEX idx_users_password_reset_hash (password_reset_hash);
