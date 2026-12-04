const express = require("express");
const { createHash, randomBytes } = require("node:crypto");
const db = require("../db");
const { isValidDeviceId, sensorNames } = require("../utils/pcb");
const { studentOrganizationScope } = require("../utils/access");

const router = express.Router({ mergeParams: true });

router.post("/", async (request, response, next) => {
  if (request.user.role !== "aluno") {
    return response.status(403).json({ error: "Somente alunos vinculados ao grupo podem conectar uma PCB." });
  }
  const { groupId } = request.params;
  const { deviceId, kind } = request.body || {};
  const name = sensorNames.get(kind);
  const studentId = request.user.id;
  if (!isValidDeviceId(deviceId) || !name) {
    return response.status(400).json({ error: "Informe o ID e o tipo da placa." });
  }
  try {
    const token = randomBytes(32).toString("hex");
    const hash = createHash("sha256").update(token).digest("hex");
    const linked = await db.transaction(async (query) => {
      const [group] = await query(
        `SELECT c.organization_id FROM synapsea.group_students gs
         JOIN synapsea.class_groups g ON g.id = gs.group_id
         JOIN synapsea.classes c ON c.id = g.class_id
         WHERE gs.group_id = ? AND gs.student_id = ?
           AND ${studentOrganizationScope("c.organization_id", "gs.student_id")}`,
        [groupId, studentId]
      );
      if (!group) return { status: 403, error: "Grupo fora do seu escopo." };
      await query(
        `INSERT INTO synapsea.devices (id, name, type, sensor_kind, organization_id)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [deviceId, `PCB ${name}`, name, kind, group.organization_id]
      );
      const [device] = await query(
        "SELECT organization_id, sensor_kind AS kind FROM synapsea.devices WHERE id = ? FOR UPDATE",
        [deviceId]
      );
      if (!device?.kind || device.organization_id !== group.organization_id) {
        return { status: 409, error: "Este ID de placa nao esta disponivel para este grupo." };
      }
      const [active] = await query(
        "SELECT id FROM synapsea.device_assignments WHERE device_id = ? AND active",
        [deviceId]
      );
      if (active) return { status: 409, error: "A placa ja tem um vinculo ativo. Desvincule-a no grupo de origem antes de conectar." };
      if (device.kind !== kind) return { status: 400, error: "O tipo informado nao corresponde ao tipo desta placa." };
      await query(
        "UPDATE synapsea.devices SET status = 'waiting', last_sync = NULL, credential_hash = ? WHERE id = ?",
        [hash, deviceId]
      );
      await query(
        "INSERT INTO synapsea.device_assignments (device_id, group_id, sensor_kind, assigned_by) VALUES (?, ?, ?, ?)",
        [deviceId, groupId, device.kind, studentId]
      );
      return { kind: device.kind };
    });
    if (linked.error) return response.status(linked.status).json({ error: linked.error });
    response.status(201).json({ data: { id: deviceId, kind: linked.kind, token } });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "device_assignments_active_group_kind") {
      return response.status(409).json({ error: "Este grupo ja tem uma placa desse tipo. Desvincule a placa atual antes de continuar." });
    }
    next(error);
  }
});

router.delete("/:deviceId", async (request, response, next) => {
  const { id, role } = request.user;
  if (role !== "aluno" && role !== "professor") {
    return response.status(403).json({ error: "Seu perfil nao pode desvincular placas." });
  }
  const scope = role === "aluno" ? `a.assigned_by = ? AND EXISTS (
    SELECT 1 FROM synapsea.group_students gs
    JOIN synapsea.class_groups g ON g.id = gs.group_id JOIN synapsea.classes c ON c.id = g.class_id
    WHERE gs.group_id = a.group_id AND gs.student_id = ?
      AND ${studentOrganizationScope("c.organization_id", "gs.student_id")}
  )` : `EXISTS (
    SELECT 1 FROM synapsea.class_groups g JOIN synapsea.class_teachers t ON t.class_id = g.class_id
    WHERE g.id = a.group_id AND t.teacher_id = ?
  )`;
  try {
    const result = await db.query(
      `UPDATE synapsea.device_assignments a SET active = FALSE
       WHERE a.group_id = ? AND a.device_id = ? AND a.active AND ${scope}`,
      [request.params.groupId, request.params.deviceId, ...(role === "aluno" ? [id, id] : [id])]
    );
    if (!result.affectedRows) return response.status(404).json({ error: "Vinculo ativo nao encontrado." });
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

module.exports = router;
