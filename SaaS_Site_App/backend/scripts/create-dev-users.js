require("dotenv").config();

const bcrypt = require("bcryptjs");
const db = require("../db");

const users = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Administrador Synapsea",
    email: "admin@synapsea.local",
    role: "admin"
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    name: "Usuario Synapsea",
    email: "user@synapsea.local",
    role: "aluno"
  }
];

async function seed() {
  const password = process.env.DEV_SEED_PASSWORD;
  if (process.env.NODE_ENV === "production" || !password ||
      [...password].length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error("Use NODE_ENV de desenvolvimento e configure DEV_SEED_PASSWORD (12 caracteres a 72 bytes).");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  for (const user of users) {
    await db.query(
      `INSERT INTO synapsea.users AS existing (id, name, email, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, 'active')
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         email = EXCLUDED.email,
         password_hash = EXCLUDED.password_hash,
         session_version = existing.session_version + 1,
         role = EXCLUDED.role,
         status = 'active'`,
      [user.id, user.name, user.email, passwordHash, user.role]
    );
  }
  await db.query(
    `UPDATE synapsea.patients SET user_id = ?
     WHERE identifier = 'DEV-PATIENT-001' AND user_id IS NULL`,
    [users[1].id]
  );
  await db.query(
    `UPDATE synapsea.device_assignments da
     SET user_id = p.user_id
     FROM synapsea.patients p
     WHERE p.id = da.patient_id AND da.user_id IS NULL AND p.user_id IS NOT NULL`
  );
  console.log("Usuarios de desenvolvimento criados ou atualizados.");
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
