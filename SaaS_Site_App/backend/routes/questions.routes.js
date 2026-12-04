const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { isUuid, organizationAdminScope, studentOrganizationScope } = require("../utils/access");

const router = express.Router();
const allowedRoles = ["aluno", "professor", "admin", "system_admin"];
const pageSize = 30;
const statuses = { questions: "pending", answers: "answered", history: null };
router.use(authenticateToken, (request, response, next) => {
  if (!allowedRoles.includes(request.user.role)) {
    return response.status(403).json({ error: "Dúvidas está disponível para perfis acadêmicos e administradores." });
  }
  next();
});

function professorScope(teacher) {
  return `EXISTS (
    SELECT 1 FROM synapsea.organization_teachers ot
    WHERE ot.organization_id = t.organization_id AND ot.teacher_id = ${teacher}
      AND (t.class_id IS NULL OR EXISTS (
        SELECT 1 FROM synapsea.class_teachers ct
        WHERE ct.class_id = t.class_id AND ct.teacher_id = ot.teacher_id
      ))
  )`;
}

// The existing student_id and student_read_message_id store the requester and their read position.
const viewerJoin = "CROSS JOIN (SELECT ?::uuid AS id, ?::text AS role) viewer";
const ownThread = "(t.student_id = viewer.id AND t.requester_role = viewer.role)";
const viewerAdminScope = organizationAdminScope("t.organization_id", "viewer.id");
const recipient = `(CASE t.requester_role
  WHEN 'aluno' THEN viewer.role = 'professor' AND ${professorScope("viewer.id")}
  WHEN 'professor' THEN viewer.role = 'admin' AND ${viewerAdminScope}
  WHEN 'admin' THEN viewer.role = 'system_admin'
  ELSE FALSE END)`;
const threadVisible = `(${ownThread} OR ${recipient} OR viewer.role = 'system_admin'
  OR (t.requester_role = 'aluno' AND viewer.role = 'admin' AND ${viewerAdminScope}))`;

const activeRequester = `(CASE t.requester_role
  WHEN 'aluno' THEN ${studentOrganizationScope("t.organization_id", "t.student_id")}
  WHEN 'professor' THEN EXISTS (
    SELECT 1 FROM synapsea.organization_teachers link
    WHERE link.organization_id = t.organization_id AND link.teacher_id = t.student_id
  )
  WHEN 'admin' THEN ${organizationAdminScope("t.organization_id", "t.student_id")}
  ELSE FALSE END)`;

const recipientRole = `CASE t.requester_role
  WHEN 'aluno' THEN 'professor' WHEN 'professor' THEN 'admin' WHEN 'admin' THEN 'system_admin' END`;

const viewerParams = (user) => [user.id, user.role];

function availableProfessor(classId) {
  return `EXISTS (
    SELECT 1 FROM synapsea.organization_teachers ot
    JOIN synapsea.users teacher ON teacher.id = ot.teacher_id
    WHERE ot.organization_id = o.id AND teacher.role = 'professor'
      AND teacher.status = 'active' AND NOT teacher.email_verification_required
      ${classId ? `AND EXISTS (
        SELECT 1 FROM synapsea.class_teachers ct
        WHERE ct.class_id = ${classId} AND ct.teacher_id = ot.teacher_id
      )` : ""}
  )`;
}

const studentContexts = `
  SELECT o.id AS "organizationId", o.name AS "organizationName",
    c.id AS "classId", c.name AS "className", g.id AS "groupId", g.name AS "groupName"
  FROM synapsea.organization_students m
  JOIN synapsea.organizations o ON o.id = m.organization_id
  LEFT JOIN synapsea.classes c ON c.organization_id = o.id
    AND (EXISTS (SELECT 1 FROM synapsea.class_students cs
      WHERE cs.class_id = c.id AND cs.student_id = m.student_id)
      OR EXISTS (SELECT 1 FROM synapsea.class_groups cg
        JOIN synapsea.group_students gs ON gs.group_id = cg.id
        WHERE cg.class_id = c.id AND gs.student_id = m.student_id))
    AND ${availableProfessor("c.id")}
  LEFT JOIN synapsea.class_groups g ON g.class_id = c.id
    AND EXISTS (SELECT 1 FROM synapsea.group_students gs WHERE gs.group_id = g.id AND gs.student_id = m.student_id)
  WHERE m.student_id = ? AND m.expires_at > now() AND ${availableProfessor()}
`;

const staffContexts = {
  professor: `FROM synapsea.organization_teachers member
    JOIN synapsea.organizations o ON o.id = member.organization_id
    WHERE member.teacher_id = ? AND EXISTS (
      SELECT 1 FROM synapsea.organization_admins oa
      JOIN synapsea.users admin ON admin.id = oa.admin_id
      WHERE oa.organization_id = o.id AND admin.role = 'admin'
        AND admin.status = 'active' AND NOT admin.email_verification_required
    )`,
  admin: `FROM synapsea.organization_admins member
    JOIN synapsea.organizations o ON o.id = member.organization_id
    WHERE member.admin_id = ? AND EXISTS (
      SELECT 1 FROM synapsea.users admin WHERE admin.role = 'system_admin'
        AND admin.status = 'active' AND NOT admin.email_verification_required
    )`
};

function contextQuery(role) {
  if (role === "aluno") return studentContexts;
  if (!Object.hasOwn(staffContexts, role)) return null;
  return `SELECT o.id AS "organizationId", o.name AS "organizationName",
    NULL::uuid AS "classId", NULL::text AS "className", NULL::uuid AS "groupId", NULL::text AS "groupName"
    ${staffContexts[role]}`;
}

const threadColumns = `t.id, requester.name AS "requesterName", t.requester_role AS "requesterRole",
  ${recipientRole} AS "recipientRole", ${ownThread} AS "ownThread",
  t.organization_name AS "organizationName", t.class_name AS "className", t.group_name AS "groupName",
  t.status, t.updated_at AS "updatedAt", t.resolved_at AS "resolvedAt"`;

const hasUnreadReply = `${ownThread} AND t.status = 'answered' AND EXISTS (
  SELECT 1 FROM synapsea.question_messages reply
  WHERE reply.thread_id = t.id AND reply.author_role = (${recipientRole}) AND reply.id > t.student_read_message_id
)`;

function readBody(request) {
  const value = request.body?.body;
  if (typeof value !== "string") return null;
  const body = value.trim();
  return body && !body.includes("\0") && Array.from(body).length <= 2000 ? body : null;
}

async function saveMessage(query, threadId, user, body) {
  await query(
    `INSERT INTO synapsea.question_messages (thread_id, author_id, author_role, body)
     VALUES (?, ?, ?, ?)`, [threadId, user.id, user.role, body]
  );
}

router.get("/contexts", async (request, response, next) => {
  const contexts = contextQuery(request.user.role);
  if (!contexts) return response.json({ data: [] });
  try {
    const rows = await db.query(
      `${contexts} ORDER BY "organizationName", "className", "groupName", "groupId"`, [request.user.id]
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.get("/pending-count", async (request, response, next) => {
  try {
    const [counts] = await db.query(
      `SELECT count(*) FILTER (WHERE t.status = 'pending' AND ${recipient} AND ${activeRequester})::int AS incoming,
         count(*) FILTER (WHERE ${hasUnreadReply})::int AS "unreadReplies"
       FROM synapsea.question_threads t ${viewerJoin}
       WHERE t.status IN ('pending', 'answered') AND ${threadVisible}`, viewerParams(request.user)
    );
    response.json({ data: { ...counts, count: counts.incoming + counts.unreadReplies } });
  } catch (error) { next(error); }
});

router.get("/", async (request, response, next) => {
  const filter = request.query.filter ?? "questions";
  const offset = Number(request.query.offset ?? 0);
  if (typeof filter !== "string" || !Object.hasOwn(statuses, filter)
    || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) {
    return response.status(400).json({ error: "Filtro inválido." });
  }
  const status = statuses[filter];
  try {
    const rows = await db.query(
      `SELECT ${threadColumns}, left(first_message.body, 140) AS preview,
        (${hasUnreadReply}) AS "unreadReply",
        (t.status = 'pending' AND ${recipient} AND ${activeRequester}) AS "needsAnswer"
       FROM synapsea.question_threads t ${viewerJoin}
       JOIN synapsea.users requester ON requester.id = t.student_id
       JOIN LATERAL (
         SELECT body FROM synapsea.question_messages WHERE thread_id = t.id ORDER BY id LIMIT 1
       ) first_message ON TRUE
       WHERE ${threadVisible} ${status ? "AND t.status = ?" : ""}
       ORDER BY ${status === "answered" ? '"unreadReply" DESC,' : '"needsAnswer" DESC,'}
         t.updated_at DESC, t.id DESC LIMIT ? OFFSET ?`,
      [...viewerParams(request.user), ...(status ? [status] : []), pageSize + 1, offset]
    );
    response.json({ data: { threads: rows.slice(0, pageSize), more: rows.length > pageSize } });
  } catch (error) { next(error); }
});

router.get("/:id", async (request, response, next) => {
  const { id } = request.params;
  if (!isUuid(id)) return response.status(400).json({ error: "Dúvida inválida." });
  try {
    const [row] = await db.query(
      `SELECT ${threadColumns},
        (${activeRequester} AND ((${ownThread} AND t.status = 'answered')
          OR (${recipient} AND t.status = 'pending'))) AS "canReply",
        (${ownThread} AND t.status = 'answered') AS "canResolve",
        COALESCE(conversation.messages, '[]'::json) AS messages,
        CASE WHEN ${ownThread} AND conversation.last_reply > t.student_read_message_id
          THEN conversation.last_reply::text END AS "unreadReplyId"
       FROM synapsea.question_threads t ${viewerJoin}
       JOIN synapsea.users requester ON requester.id = t.student_id
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object('authorName', author.name, 'authorRole', m.author_role,
           'body', m.body, 'createdAt', m.created_at) ORDER BY m.id) AS messages,
           max(m.id) FILTER (WHERE m.author_role = (${recipientRole})) AS last_reply
         FROM synapsea.question_messages m LEFT JOIN synapsea.users author ON author.id = m.author_id
         WHERE m.thread_id = t.id
       ) conversation ON TRUE
       WHERE t.id = ? AND ${threadVisible}`, [...viewerParams(request.user), id]
    );
    if (!row) return response.status(404).json({ error: "Dúvida não encontrada." });
    response.json({ data: row });
  } catch (error) { next(error); }
});

router.post("/:id/read", async (request, response, next) => {
  const { id } = request.params;
  const { messageId } = request.body || {};
  if (request.user.role === "system_admin") return response.status(403).json({ error: "A leitura é registrada na conta de quem enviou a dúvida." });
  if (!isUuid(id) || typeof messageId !== "string" || !/^[1-9]\d{0,18}$/.test(messageId)
    || BigInt(messageId) > 9223372036854775807n) {
    return response.status(400).json({ error: "Mensagem inválida." });
  }
  try {
    await db.query(
      `UPDATE synapsea.question_threads t SET student_read_message_id = reply.id
       FROM synapsea.question_messages reply
       WHERE t.id = ? AND t.student_id = ? AND t.requester_role = ? AND reply.thread_id = t.id
         AND reply.id = ? AND reply.author_role = (${recipientRole}) AND t.student_read_message_id < reply.id`,
      [id, request.user.id, request.user.role, messageId]
    );
    response.sendStatus(204);
  } catch (error) { next(error); }
});

router.post("/", async (request, response, next) => {
  const user = request.user;
  const contexts = contextQuery(user.role);
  if (!contexts) return response.status(403).json({ error: "Seu perfil pode responder às dúvidas recebidas." });
  const { organizationId, classId = null, groupId = null } = request.body || {};
  const body = readBody(request);
  if (!body || !isUuid(organizationId) || (classId !== null && !isUuid(classId))
    || (groupId !== null && !isUuid(groupId))) {
    return response.status(400).json({ error: "Escolha um vínculo e escreva uma dúvida de até 2.000 caracteres." });
  }
  try {
    const thread = await db.transaction(async (query) => {
      const [row] = await query(
        `INSERT INTO synapsea.question_threads
          (student_id, requester_role, organization_id, class_id, group_id, organization_name, class_name, group_name)
         SELECT ?, ?, "organizationId", "classId", "groupId", "organizationName", "className", "groupName"
         FROM (${contexts}) available WHERE "organizationId" = ?
           AND "classId" IS NOT DISTINCT FROM ?::uuid AND "groupId" IS NOT DISTINCT FROM ?::uuid
         RETURNING id, status`, [user.id, user.role, user.id, organizationId, classId, groupId]
      );
      if (row) await saveMessage(query, row.id, user, body);
      return row;
    });
    if (!thread) return response.status(409).json({ error: "Este vínculo não está disponível para enviar dúvidas." });
    response.status(201).json({ data: thread });
  } catch (error) { next(error); }
});

router.patch("/:id", async (request, response, next) => {
  const user = request.user;
  const { id } = request.params;
  const { action } = request.body || {};
  const resolving = action === "resolve";
  const body = readBody(request);
  if (!isUuid(id) || (!resolving && (action !== "reply" || !body))) {
    return response.status(400).json({ error: "Escreva uma mensagem de até 2.000 caracteres." });
  }
  try {
    const result = await db.transaction(async (query) => {
      const [current] = await query(
        `SELECT t.status, ${activeRequester} AS "activeRequester",
            ${ownThread} AS "ownThread", ${recipient} AS "canAnswer"
         FROM synapsea.question_threads t ${viewerJoin}
         WHERE t.id = ? AND ${threadVisible} FOR UPDATE OF t`, [...viewerParams(user), id]
      );
      if (!current) return { status: 404, error: "Dúvida não encontrada." };
      if (!current.ownThread && (resolving || !current.canAnswer)) {
        return { status: 403, error: "Sua conta não pode fazer esta alteração." };
      }
      if (resolving && current.status === "resolved") return { data: { id, status: "resolved" } };
      if (current.status !== (current.ownThread ? "answered" : "pending") || (!resolving && !current.activeRequester)) {
        return { status: 409, error: "Esta dúvida mudou ou o vínculo foi encerrado. Atualize a conversa." };
      }
      const newStatus = resolving ? "resolved" : current.ownThread ? "pending" : "answered";
      if (!resolving) await saveMessage(query, id, user, body);
      const [row] = await query(
        `UPDATE synapsea.question_threads SET status = ?, updated_at = clock_timestamp(),
         resolved_at = ${resolving ? "clock_timestamp()" : "NULL"} WHERE id = ? RETURNING id, status`, [newStatus, id]
      );
      return { data: row };
    });
    if (result.error) return response.status(result.status).json({ error: result.error });
    response.json(result);
  } catch (error) { next(error); }
});

module.exports = router;
