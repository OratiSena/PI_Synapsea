const db = require("../db");
const { verifyToken } = require("../utils/session-token");
const { isAdminRole } = require("../utils/roles");

function readToken(request) {
  const header = request.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : null;
}

async function loadSession(request, response, next, token) {
  let claims;
  try {
    claims = verifyToken(token);
  } catch (_error) {
    return response.status(401).json({ error: "Token de acesso invalido ou expirado." });
  }
  if (typeof claims.id !== "string" || !Number.isInteger(claims.version)) {
    return response.status(401).json({ error: "Sessao invalida. Entre novamente." });
  }
  try {
    await db.query("SELECT synapsea.expire_student_enrollments()");
    const [user] = await db.query(
      `SELECT id, name, email, role, session_version FROM synapsea.users
       WHERE id = ? AND status = 'active' AND email_verification_required = FALSE`,
      [claims.id]
    );
    if (!user || user.session_version !== claims.version) {
      return response.status(401).json({ error: "Sessao invalida. Entre novamente." });
    }
    request.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

function authenticateToken(request, response, next) {
  const token = readToken(request);
  if (!token) {
    return response.status(401).json({ error: "Token de acesso nao informado." });
  }
  return loadSession(request, response, next, token);
}

function requireAdmin(request, response, next) {
  if (!isAdminRole(request.user?.role)) {
    return response.status(403).json({ error: "Acesso exclusivo para administradores." });
  }
  next();
}

function requireProfessor(request, response, next) {
  if (request.user?.role !== "professor") {
    return response.status(403).json({ error: "Somente professores podem gerenciar turmas." });
  }
  next();
}

function requireOperationalRole(request, response, next) {
  if (isAdminRole(request.user?.role)) {
    return response.status(403).json({ error: "O perfil de administrador tem acesso de consulta nesta area." });
  }
  next();
}

module.exports = {
  authenticateToken,
  requireAdmin,
  requireProfessor,
  requireOperationalRole
};
