ALTER TABLE synapsea.devices
  ADD COLUMN sensor_kind TEXT CHECK (sensor_kind IN ('thermal', 'cardio')),
  ADD COLUMN registered_by UUID REFERENCES synapsea.users(id) ON DELETE SET NULL;

-- Preserve devices that were already assigned to a group before the inventory existed.
UPDATE synapsea.devices d
SET sensor_kind = previous.sensor_kind
FROM (
  SELECT DISTINCT ON (device_id) device_id, sensor_kind
  FROM synapsea.device_assignments
  WHERE sensor_kind IS NOT NULL
  ORDER BY device_id, active DESC NULLS LAST, created_at DESC, id DESC
) previous
WHERE d.id = previous.device_id;

CREATE INDEX devices_registered_by ON synapsea.devices (registered_by);
