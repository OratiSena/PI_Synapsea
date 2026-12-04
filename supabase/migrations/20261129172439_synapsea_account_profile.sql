ALTER TABLE synapsea.users
  ADD COLUMN birth_date DATE,
  ADD COLUMN phone VARCHAR(16),
  ADD COLUMN avatar_jpeg BYTEA,
  ADD CONSTRAINT users_birth_date_range CHECK (birth_date >= DATE '1900-01-01'),
  ADD CONSTRAINT users_phone_format CHECK (phone ~ '^\+?[0-9]{10,15}$'),
  ADD CONSTRAINT users_avatar_size CHECK (octet_length(avatar_jpeg) BETWEEN 4 AND 131072);

CREATE INDEX reports_by_patient ON synapsea.reports (patient_id);

-- The runtime has no table DELETE grants. This entry point verifies the account
-- password and only removes the authenticated account and its personal records.
CREATE FUNCTION synapsea.delete_own_account(account_id uuid, expected_version integer, current_password text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  account_role text;
  stored_hash text;
  bcrypt_hash text;
  personal_ids uuid[];
BEGIN
  IF current_password IS NULL OR octet_length(current_password) NOT BETWEEN 1 AND 72 THEN
    RETURN 'wrongPassword';
  END IF;
  SELECT password_hash INTO stored_hash FROM synapsea.users
    WHERE id = account_id AND session_version = expected_version
      AND status = 'active' AND NOT email_verification_required;
  IF NOT FOUND THEN RETURN 'expired'; END IF;

  -- pgcrypto's Blowfish format uses the equivalent $2a$ salt prefix.
  IF stored_hash !~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' THEN
    RETURN 'wrongPassword';
  END IF;
  bcrypt_hash := '$2a$' || substr(stored_hash, 5);
  IF extensions.crypt(current_password, bcrypt_hash) IS DISTINCT FROM bcrypt_hash THEN
    RETURN 'wrongPassword';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(174904103, 1);
  SELECT role INTO account_role FROM synapsea.users
    WHERE id = account_id AND session_version = expected_version AND password_hash = stored_hash
      AND status = 'active' AND NOT email_verification_required FOR UPDATE;
  IF NOT FOUND THEN RETURN 'expired'; END IF;
  IF account_role = 'system_admin' AND NOT EXISTS (
    SELECT 1 FROM synapsea.users WHERE id <> account_id AND role = 'system_admin'
      AND status = 'active' AND NOT email_verification_required
  ) THEN
    RETURN 'lastAdmin';
  END IF;

  SELECT ARRAY(
    SELECT id FROM synapsea.patients WHERE user_id = account_id AND is_personal FOR UPDATE
  ) INTO personal_ids;

  DELETE FROM synapsea.device_assignments
    WHERE patient_id = ANY(personal_ids) OR (user_id = account_id AND group_id IS NULL AND patient_id IS NULL);
  DELETE FROM synapsea.vital_signs WHERE patient_id = ANY(personal_ids);
  DELETE FROM synapsea.temperature_readings WHERE patient_id = ANY(personal_ids);
  DELETE FROM synapsea.alerts WHERE patient_id = ANY(personal_ids);
  DELETE FROM synapsea.reports WHERE patient_id = ANY(personal_ids);
  DELETE FROM synapsea.patients WHERE id = ANY(personal_ids);
  DELETE FROM synapsea.users WHERE id = account_id;
  RETURN 'deleted';
END;
$$;

REVOKE ALL ON FUNCTION synapsea.delete_own_account(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION synapsea.delete_own_account(uuid, integer, text) TO synapsea_runtime;
