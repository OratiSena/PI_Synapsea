const jwt = require("jsonwebtoken");

function sessionOptions() {
  const secret = process.env.JWT_SECRET;
  const expiresIn = process.env.JWT_EXPIRES_IN || "8h";
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("Configure JWT_SECRET com pelo menos 32 bytes aleatorios.");
  }
  if (!/^[1-9]\d*[smhd]$/.test(expiresIn)) {
    throw new Error("Configure JWT_EXPIRES_IN como uma duracao, por exemplo 8h.");
  }
  return { secret, expiresIn };
}

function createToken(user) {
  const { secret, expiresIn } = sessionOptions();
  return jwt.sign(
    { id: user.id, version: user.session_version },
    secret,
    { algorithm: "HS256", expiresIn }
  );
}

function verifyToken(token) {
  return jwt.verify(token, sessionOptions().secret, { algorithms: ["HS256"] });
}

module.exports = { sessionOptions, createToken, verifyToken };
