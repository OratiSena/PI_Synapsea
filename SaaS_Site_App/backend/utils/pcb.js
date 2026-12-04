const sensorNames = new Map([["thermal", "Térmica"], ["cardio", "Cardíaca"]]);

function isValidDeviceId(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);
}

module.exports = { isValidDeviceId, sensorNames };
