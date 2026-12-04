const bcrypt = require("bcryptjs");
const express = require("express");
const db = require("../db");
const { authenticateToken, requireAdmin, personalAccessExpiredSql, expiredAccessResponse } = require("../middleware/auth.middleware");
const { adminAccountVisibility, isUuid } = require("../utils/access");
const { createToken } = require("../utils/session-token");
const {
  isValidEmail, createAccountToken, hashAccountToken, sendAccountEmail
} = require("../services/account-email.service");

const router = express.Router();
router.use((request, response, next) => {
  if (process.env.DEMO_MODE === "true" &&
      request.method === "POST" &&
      !["/login", "/logout"].includes(request.path.toLowerCase().replace(/\/$/, ""))) {
    return response.status(403).json({ error: "Use a conta habilitada para esta demonstracao." });
  }
  next();
});
const userColumns = `
  id, name, email, role, status,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

const passwordMessage = "A senha deve ter pelo menos 6 caracteres e no máximo 72 bytes.";
const requestMessage = "Se o e-mail estiver apto, você receberá um link.";
const profileColumns = `${userColumns}, avatar_jpeg IS NOT NULL AS "hasAvatar"`;

function validPassword(password) {
  return typeof password === "string" && [...password].length >= 6 &&
    Buffer.byteLength(password) <= 72;
}

function accountTokenHash(token) {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token)
    ? hashAccountToken(token) : null;
}

async function deliverEmail(email, token, action) {
  try {
    await sendAccountEmail(email, token, action);
    return true;
  } catch (_error) {
    console.error("Nao foi possivel enviar email de conta. Verifique a configuracao SMTP.");
    return false;
  }
}

router.post("/register", async (request, response, next) => {
  const name = String(request.body?.name || "").trim();
  const email = String(request.body?.email || "").trim().toLowerCase();
  const password = request.body?.password;

  if (!name || name.length > 120 || !isValidEmail(email)) {
    return response.status(400).json({ error: "Informe um nome e um email validos." });
  }
  if (!validPassword(password)) return response.status(400).json({ error: passwordMessage });

  try {
    const token = createAccountToken();
    const passwordHash = await bcrypt.hash(password, 12);
    await db.query(
      `INSERT INTO synapsea.users (id, name, email, password_hash, role, status,
          email_verification_required, email_verification_hash, email_verification_expires_at)
       VALUES (gen_random_uuid(), ?, ?, ?, 'user', 'active', TRUE, ?, CURRENT_TIMESTAMP + INTERVAL '24 hours')`,
      [name, email, passwordHash, hashAccountToken(token)]
    );
    const sent = await deliverEmail(email, token, "verify");
    response.status(201).json({ data: {
      verificationEmailSent: sent,
      message: sent ? "Cadastro recebido. Confirme seu e-mail para ativar o acesso."
        : "Cadastro recebido. O e-mail não foi enviado. Solicite um novo link na tela de login."
    } });
  } catch (error) {
    next(error);
  }
});

router.post("/login", async (request, response, next) => {
  const email = String(request.body?.email || "").trim().toLowerCase();
  const password = request.body?.password;
  if (!email || typeof password !== "string" || !password) {
    return response.status(400).json({ error: "E-mail e senha são obrigatórios." });
  }
  try {
    await db.query("SELECT synapsea.expire_student_enrollments()");
    const rows = await db.query(
      `SELECT id, name, email, password_hash, role, status, session_version, email_verification_required,
        created_at AS "createdAt", updated_at AS "updatedAt", ${personalAccessExpiredSql} AS "personalAccessExpired"
       FROM synapsea.users WHERE email = ? LIMIT 1`,
      [email]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ error: "E-mail ou senha inválidos." });
    }
    if (user.status !== "active") {
      return response.status(403).json({ error: "Conta de usuário inativa." });
    }
    if (user.email_verification_required) {
      return response.status(403).json({ code: "EMAIL_CONFIRMATION_REQUIRED", error: "Confirme seu e-mail antes de entrar." });
    }
    if (user.personalAccessExpired) return expiredAccessResponse(response);
    const token = createToken(user);
    delete user.password_hash;
    delete user.session_version;
    delete user.email_verification_required;
    delete user.personalAccessExpired;
    if (user.id === process.env.SYNAPSEA_THERMAL_DEMO_USER_ID) user.thermalDemo = true;
    response.json({ data: { token, user } });
  } catch (error) {
    next(error);
  }
});

router.post("/verification/request", async (request, response, next) => {
  const email = String(request.body?.email || "").trim().toLowerCase();
  if (!isValidEmail(email)) return response.status(400).json({ error: "Informe um email valido." });
  try {
    const token = createAccountToken();
    const result = await db.query(
      `UPDATE synapsea.users SET email_verification_hash = ?,
         email_verification_expires_at = CURRENT_TIMESTAMP + INTERVAL '24 hours'
       WHERE email = ? AND status = 'active' AND email_verification_required = TRUE`,
      [hashAccountToken(token), email]
    );
    if (result.affectedRows) await deliverEmail(email, token, "verify");
    response.json({ data: { message: requestMessage } });
  } catch (error) { next(error); }
});

router.post("/verification/confirm", async (request, response, next) => {
  const hash = accountTokenHash(request.body?.token);
  const password = request.body?.password;
  const invalidLink = "Este link de confirmação é inválido, expirou ou já foi usado. Se precisar, solicite outro.";
  if (!hash) return response.status(400).json({ error: invalidLink });
  if (typeof password !== "string" || !password || Buffer.byteLength(password) > 72) {
    return response.status(400).json({ error: "Informe a senha que você cadastrou." });
  }
  try {
    const [user] = await db.query(
      `SELECT password_hash FROM synapsea.users WHERE email_verification_hash = ?
        AND email_verification_expires_at > CURRENT_TIMESTAMP AND status = 'active'
        AND email_verification_required = TRUE`,
      [hash]
    );
    if (!user) return response.status(400).json({ error: invalidLink });
    if (!(await bcrypt.compare(password, user.password_hash))) {
      return response.status(400).json({ error: "A senha informada está incorreta. Use a mesma senha do cadastro." });
    }
    const result = await db.query(
      `UPDATE synapsea.users SET email_verification_required = FALSE,
         email_verification_hash = NULL, email_verification_expires_at = NULL
       WHERE email_verification_hash = ? AND email_verification_expires_at > CURRENT_TIMESTAMP
         AND status = 'active' AND email_verification_required = TRUE`,
      [hash]
    );
    if (!result.affectedRows) return response.status(400).json({ error: invalidLink });
    response.json({ data: { message: "E-mail confirmado. Você já pode entrar." } });
  } catch (error) { next(error); }
});

router.post("/password/request", async (request, response, next) => {
  const email = String(request.body?.email || "").trim().toLowerCase();
  if (!isValidEmail(email)) return response.status(400).json({ error: "Informe um email valido." });
  try {
    const token = createAccountToken();
    const result = await db.query(
      `UPDATE synapsea.users SET password_reset_hash = ?,
         password_reset_expires_at = CURRENT_TIMESTAMP + INTERVAL '30 minutes'
       WHERE email = ? AND status = 'active' AND email_verification_required = FALSE`,
      [hashAccountToken(token), email]
    );
    if (result.affectedRows) await deliverEmail(email, token, "reset");
    response.json({ data: { message: requestMessage } });
  } catch (error) { next(error); }
});

router.post("/password/reset", async (request, response, next) => {
  const hash = accountTokenHash(request.body?.token);
  const password = request.body?.password;
  if (!hash) return response.status(400).json({ error: "Link invalido ou expirado." });
  if (!validPassword(password)) return response.status(400).json({ error: passwordMessage });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `UPDATE synapsea.users SET password_hash = ?, password_reset_hash = NULL,
         password_reset_expires_at = NULL, session_version = session_version + 1
       WHERE password_reset_hash = ? AND password_reset_expires_at > CURRENT_TIMESTAMP
         AND status = 'active' AND email_verification_required = FALSE`,
      [passwordHash, hash]
    );
    if (!result.affectedRows) return response.status(400).json({ error: "Link invalido ou expirado." });
    response.json({ data: { message: "Senha atualizada. Entre com a nova senha." } });
  } catch (error) { next(error); }
});

router.get("/me", authenticateToken, async (request, response, next) => {
  try {
    const rows = await db.query(`SELECT ${profileColumns} FROM synapsea.users WHERE id = ?`, [
      request.user.id
    ]);
    if (!rows[0]) return response.status(404).json({ error: "Usuario nao encontrado." });
    response.json({ data: rows[0] });
  } catch (error) {
    next(error);
  }
});

router.get("/me/profile", authenticateToken, async (request, response, next) => {
  try {
    const [profile] = await db.query(
      `SELECT ${profileColumns}, birth_date::text AS "birthDate", phone
       FROM synapsea.users WHERE id = ?`, [request.user.id]
    );
    if (!profile) return response.sendStatus(404);
    response.json({ data: profile });
  } catch (error) { next(error); }
});

router.get("/me/photo", authenticateToken, async (request, response, next) => {
  try {
    const [profile] = await db.query("SELECT avatar_jpeg FROM synapsea.users WHERE id = ?", [request.user.id]);
    if (!profile?.avatar_jpeg) return response.sendStatus(404);
    response.type("jpeg").set("X-Content-Type-Options", "nosniff").send(profile.avatar_jpeg);
  } catch (error) { next(error); }
});

router.patch("/me/profile", authenticateToken, async (request, response, next) => {
  const { name, birthDate, phone, avatar } = request.body || {};
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const normalizedPhone = typeof phone === "string" ? phone.trim().replace(/[\s().-]/g, "") : "";
  if (!trimmedName || trimmedName.length > 120) {
    return response.status(400).json({ error: "Informe um nome de até 120 caracteres." });
  }
  if (birthDate != null) {
    const date = new Date(typeof birthDate === "string" ? birthDate : NaN);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== birthDate || birthDate < "1900-01-01" || birthDate > today) {
      return response.status(400).json({ error: "Informe uma data de nascimento válida." });
    }
  }
  if ((phone != null && typeof phone !== "string") || (normalizedPhone && !/^\+?\d{10,15}$/.test(normalizedPhone))) {
    return response.status(400).json({ error: "Informe um celular com DDD, por exemplo (11) 91234-5678." });
  }
  let photo = null;
  if (avatar != null) {
    if (typeof avatar !== "string" || avatar.length > 174764) {
      return response.status(400).json({ error: "A foto precisa estar em JPEG e ter até 128 KB." });
    }
    photo = Buffer.from(avatar, "base64");
    if (photo.toString("base64") !== avatar || photo.length < 4 || photo.length > 131072 ||
        photo.readUInt16BE(0) !== 0xffd8 || photo.readUInt16BE(photo.length - 2) !== 0xffd9) {
      return response.status(400).json({ error: "A foto precisa estar em JPEG e ter até 128 KB." });
    }
  }
  try {
    const profile = await db.transaction(async (query) => {
      const [user] = await query(
        `UPDATE synapsea.users
         SET name = ?, birth_date = ?, phone = ?,
             avatar_jpeg = CASE WHEN ?::boolean THEN ?::bytea ELSE avatar_jpeg END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND session_version = ?
         RETURNING ${profileColumns}, birth_date::text AS "birthDate", phone`,
        [trimmedName, birthDate ?? null, normalizedPhone || null, avatar !== undefined, photo,
          request.user.id, request.user.session_version]
      );
      if (user) await query("UPDATE synapsea.patients SET name = ? WHERE user_id = ? AND is_personal",
        [trimmedName, request.user.id]);
      return user;
    });
    if (!profile) return response.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
    response.json({ data: profile });
  } catch (error) { next(error); }
});

async function confirmCurrentPassword(request, response, next) {
  const { currentPassword } = request.body || {};
  if (typeof currentPassword !== "string" || !currentPassword || Buffer.byteLength(currentPassword) > 72) {
    return response.status(400).json({ error: "Informe sua senha atual." });
  }
  try {
    const [user] = await db.query("SELECT password_hash FROM synapsea.users WHERE id = ? AND session_version = ?",
      [request.user.id, request.user.session_version]);
    if (!user) return response.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      return response.status(403).json({ error: "A senha atual está incorreta." });
    }
    next();
  } catch (error) { next(error); }
}

router.patch("/me/password", authenticateToken, confirmCurrentPassword, async (request, response, next) => {
  const { newPassword } = request.body;
  if (!validPassword(newPassword)) return response.status(400).json({ error: passwordMessage });
  try {
    const hash = await bcrypt.hash(newPassword, 12);
    const result = await db.query(
      `UPDATE synapsea.users SET password_hash = ?, password_reset_hash = NULL,
         password_reset_expires_at = NULL, session_version = session_version + 1,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND session_version = ?`,
      [hash, request.user.id, request.user.session_version]
    );
    if (!result.affectedRows) return response.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
    response.sendStatus(204);
  } catch (error) { next(error); }
});

router.delete("/me", authenticateToken, async (request, response, next) => {
  const { currentPassword } = request.body || {};
  if (typeof currentPassword !== "string" || !currentPassword || Buffer.byteLength(currentPassword) > 72) {
    return response.status(400).json({ error: "Informe sua senha atual." });
  }
  try {
    const [{ result }] = await db.query("SELECT synapsea.delete_own_account(?, ?, ?) AS result",
      [request.user.id, request.user.session_version, currentPassword]);
    if (result === "expired") return response.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
    if (result === "lastAdmin") return response.status(409).json({
      error: "Para excluir esta conta, deve haver outro administrador do sistema com acesso ativo."
    });
    if (result !== "deleted") return response.status(403).json({ error: "A senha atual está incorreta." });
    response.sendStatus(204);
  } catch (error) { next(error); }
});

router.get("/users", authenticateToken, requireAdmin, async (request, response, next) => {
  try {
    const isGlobal = request.user.role === "system_admin";
    const includeUsers = isGlobal && request.query.includeUsers === "true";
    const ownOrganization = isGlobal ? null : adminAccountVisibility(request.user.id, "u");
    const visible = isGlobal
      ? { sql: includeUsers ? "TRUE" : "u.role <> 'user'", params: [] }
      : { sql: `u.role IN ('admin', 'professor', 'aluno') AND ${ownOrganization.sql}`, params: ownOrganization.params };
    const exclusive = isGlobal ? { sql: "TRUE", params: [] }
      : adminAccountVisibility(request.user.id, "u", true);
    const rows = await db.query(`SELECT ${userColumns},
      email_verification_required AS "emailVerificationRequired",
      CASE WHEN u.role = 'user' THEN u.personal_access_expires_at END AS "personalAccessExpiresAt",
      ${personalAccessExpiredSql} AS "personalAccessExpired",
      CASE WHEN ${isGlobal ? "u.role = 'admin'" : "FALSE"} THEN (
        SELECT o.name FROM synapsea.organization_admins oa
        JOIN synapsea.organizations o ON o.id = oa.organization_id
        WHERE oa.admin_id = u.id
      ) END AS "adminOrganizationName",
      (u.role = 'aluno' AND u.status = 'active' AND NOT u.email_verification_required AND ${exclusive.sql}) AS "canPromote",
      CASE WHEN u.role = 'aluno' THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) ORDER BY o.name, o.id)
        FROM synapsea.organization_students m JOIN synapsea.organizations o ON o.id = m.organization_id
        WHERE m.student_id = u.id AND ${isGlobal ? "TRUE" : "EXISTS (SELECT 1 FROM synapsea.organization_admins oa WHERE oa.organization_id = o.id AND oa.admin_id = ?)"}
      ), '[]'::jsonb) ELSE '[]'::jsonb END AS "studentOrganizations",
      CASE WHEN ${isGlobal ? "u.role IN ('admin', 'professor')" : "FALSE"} THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) ORDER BY o.name, o.id)
        FROM synapsea.organizations o WHERE EXISTS (
          SELECT 1 FROM synapsea.academic_memberships m WHERE m.organization_id = o.id AND m.user_id = u.id
        )
      ), '[]'::jsonb) ELSE '[]'::jsonb END AS "staffOrganizations"
      FROM synapsea.users u WHERE ${visible.sql}
      ORDER BY CASE u.role
        WHEN 'system_admin' THEN 1 WHEN 'admin' THEN 2 WHEN 'professor' THEN 3
        WHEN 'aluno' THEN 4 WHEN 'user' THEN 5 END, lower(u.name), u.id`,
      [...exclusive.params, ...(isGlobal ? [] : [request.user.id]), ...visible.params]);
    response.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

router.patch("/users/:id/access-period", authenticateToken, async (request, response, next) => {
  if (request.user.role !== "system_admin") {
    return response.status(403).json({ error: "Somente administradores do sistema podem definir o período de acesso." });
  }
  const { id } = request.params;
  const { months } = request.body || {};
  if (!isUuid(id) || !Number.isInteger(months) || months < 1 || months > 12) {
    return response.status(400).json({ error: "Selecione um período de 1 a 12 meses." });
  }
  try {
    const [user] = await db.query(
      `UPDATE synapsea.users
       SET personal_access_expires_at = CURRENT_TIMESTAMP + make_interval(months => ?)
       WHERE id = ? AND role = 'user'
       RETURNING id, personal_access_expires_at AS "personalAccessExpiresAt"`,
      [months, id]
    );
    if (!user) return response.status(404).json({ error: "Conta com perfil Usuário não encontrada." });
    response.json({ data: user });
  } catch (error) { next(error); }
});

router.patch("/users/:id/role", authenticateToken, requireAdmin, async (request, response, next) => {
  const role = request.body?.role;
  if (role !== "professor") {
    return response.status(400).json({ error: "A alteracao manual so promove um aluno a professor." });
  }
  try {
    const allowed = request.user.role === "system_admin" ? { sql: "TRUE", params: [] }
      : adminAccountVisibility(request.user.id, "u", true);
    const [user] = await db.query(
      `UPDATE synapsea.users u SET role = ?
       WHERE id = ? AND role = 'aluno' AND status = 'active' AND NOT email_verification_required AND ${allowed.sql}
       RETURNING ${userColumns}`,
      [role, request.params.id, ...allowed.params]
    );
    if (!user) return response.status(404).json({ error: "Conta elegivel nao encontrada." });
    response.json({ data: user });
  } catch (error) { next(error); }
});

router.post("/logout", authenticateToken, async (request, response, next) => {
  try {
    await db.query(
      "UPDATE synapsea.users SET session_version = session_version + 1 WHERE id = ? AND session_version = ?",
      [request.user.id, request.user.session_version]
    );
    response.json({ data: { success: true } });
  } catch (error) { next(error); }
});

module.exports = router;
