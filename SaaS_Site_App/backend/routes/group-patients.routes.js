const express = require("express");
const db = require("../db");
const { groupVisibility, isUuid } = require("../utils/access");

const router = express.Router({ mergeParams: true });

router.use(async (request, response, next) => {
  const { groupId } = request.params;
  const { role } = request.user;
  if (!isUuid(groupId) || (role !== "professor" && role !== "aluno")) {
    return response.status(403).json({ error: "Grupo fora do seu escopo." });
  }
  try {
    const scope = groupVisibility(request.user, "g.id");
    const [group] = await db.query(
      `SELECT g.id FROM synapsea.class_groups g WHERE g.id = ? AND ${scope.sql}`,
      [groupId, ...scope.params]
    );
    if (!group) return response.status(403).json({ error: "Grupo fora do seu escopo." });
    next();
  } catch (error) { next(error); }
});

function candidates(user, groupId) {
  const groupScope = groupVisibility(user, "g.id");
  return {
    sql: `SELECT p.id, p.name, m.student_id
      FROM synapsea.class_groups g
      JOIN synapsea.patients p ON p.status = 'active' AND NOT p.is_personal AND p.archived_at IS NULL
      JOIN synapsea.users owner ON owner.id = p.user_id
      LEFT JOIN synapsea.group_students m ON m.group_id = g.id AND m.student_id = owner.id
      WHERE g.id = ? AND ${groupScope.sql}
        AND owner.status = 'active' AND NOT owner.email_verification_required
        AND ((owner.role = 'aluno' AND m.student_id IS NOT NULL AND (? OR owner.id = ?))
          OR (owner.role = 'professor' AND owner.id = ?))`,
    params: [groupId, ...groupScope.params, user.role === "professor", user.id, user.id]
  };
}

router.get("/", async (request, response, next) => {
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 120) : "";
  if (!search) return response.json({ data: [] });
  try {
    const { groupId } = request.params;
    const available = candidates(request.user, groupId);
    const rows = await db.query(
      `SELECT p.id, p.name FROM (${available.sql}) p
       WHERE strpos(lower(p.name), lower(?)) > 0
         AND NOT EXISTS (SELECT 1 FROM synapsea.group_patient_shares s WHERE s.group_id = ? AND s.patient_id = p.id)
       ORDER BY p.name, p.id LIMIT 20`,
      [...available.params, search, groupId]
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.post("/", async (request, response, next) => {
  const { groupId } = request.params;
  const { patientId } = request.body || {};
  if (!isUuid(patientId)) return response.status(400).json({ error: "Selecione um paciente da busca." });
  try {
    const available = candidates(request.user, groupId);
    const [share] = await db.query(
      `INSERT INTO synapsea.group_patient_shares (group_id, patient_id, student_id)
       SELECT ?, p.id, p.student_id FROM (${available.sql}) p WHERE p.id = ?
       ON CONFLICT DO NOTHING RETURNING patient_id`,
      [groupId, ...available.params, patientId]
    );
    if (!share) return response.status(409).json({ error: "O paciente não está disponível para compartilhamento neste grupo." });
    response.status(201).json({ data: { linked: true } });
  } catch (error) { next(error); }
});

router.delete("/:patientId", async (request, response, next) => {
  const { groupId, patientId } = request.params;
  const { id, role } = request.user;
  if (!isUuid(patientId)) return response.status(400).json({ error: "Paciente inválido." });
  try {
    const scope = groupVisibility(request.user, "s.group_id");
    const result = await db.query(
      `DELETE FROM synapsea.group_patient_shares s USING synapsea.patients p
       WHERE s.group_id = ? AND s.patient_id = ? AND s.patient_id = p.id
         AND ${scope.sql} AND (? OR p.user_id = ?)`,
      [groupId, patientId, ...scope.params, role === "professor", id]
    );
    if (!result.affectedRows) return response.status(404).json({ error: "Compartilhamento não encontrado." });
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

module.exports = router;
