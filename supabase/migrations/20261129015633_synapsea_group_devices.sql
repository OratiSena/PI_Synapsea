ALTER TABLE synapsea.device_assignments
  ADD COLUMN group_id UUID REFERENCES synapsea.class_groups(id) ON DELETE SET NULL,
  ADD COLUMN sensor_kind TEXT CHECK (sensor_kind IN ('thermal', 'cardio'));

CREATE UNIQUE INDEX device_assignments_active_group_kind
  ON synapsea.device_assignments (group_id, sensor_kind)
  WHERE active AND group_id IS NOT NULL;
CREATE INDEX device_assignments_by_group ON synapsea.device_assignments (group_id);

-- A leitura conserva o grupo da ingestão, ainda que o vínculo ou o grupo seja removido.
ALTER TABLE synapsea.vital_signs ADD COLUMN group_id UUID;
ALTER TABLE synapsea.temperature_readings ADD COLUMN group_id UUID;
ALTER TABLE synapsea.alerts ADD COLUMN group_id UUID;

CREATE INDEX vitals_group_device_history
  ON synapsea.vital_signs (group_id, device_id, timestamp DESC) WHERE group_id IS NOT NULL;
CREATE INDEX thermal_group_device_history
  ON synapsea.temperature_readings (group_id, device_id, timestamp DESC) WHERE group_id IS NOT NULL;
CREATE INDEX alerts_by_group
  ON synapsea.alerts (group_id, timestamp DESC) WHERE group_id IS NOT NULL;
