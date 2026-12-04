const db = require("../db");
const { verifyToken } = require("../utils/session-token");
const { isAdminRole } = require("../utils/roles");

const personalAccessExpiredSql = "(role = 'user' AND COALESCE(personal_access_expires_at <= CURRENT_TIMESTAMP, FALSE))";
const demonstrationPaths = new Set(["/api/auth/me", "/api/devices", "/api/temperature/latest"]);

function expiredAccessResponse(response, status = 403) {
  return response.status(status).json({
    code: "PERSONAL_ACCESS_EXPIRED",
    error: "Seu período de acesso ao Synapsea terminou. Fale com a administração para renovar."
  });
}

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
      `SELECT id, name, email, role, session_version, ${personalAccessExpiredSql} AS "personalAccessExpired"
       FROM synapsea.users
       WHERE id = ? AND status = 'active' AND email_verification_required = FALSE`,
      [claims.id]
    );
    if (!user || user.session_version !== claims.version) {
      return response.status(401).json({ error: "Sessao invalida. Entre novamente." });
    }
    if (user.personalAccessExpired) return expiredAccessResponse(response, 401);
    if (user.id === process.env.SYNAPSEA_THERMAL_DEMO_USER_ID) {
      const pathname = request.originalUrl.split("?")[0];
      const deviceId = process.env.SYNAPSEA_THERMAL_DEMO_DEVICE_ID;
      const permitted = (request.method === "GET" && demonstrationPaths.has(pathname))
        || (request.method === "POST" && pathname === "/api/auth/logout");
      if (!deviceId || !permitted) {
        return response.status(403).json({ error: "A conta de demonstração tem acesso somente ao monitoramento térmico." });
      }
      user.demonstrationDeviceId = deviceId;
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
  requireOperationalRole,
  personalAccessExpiredSql,
  expiredAccessResponse
};
