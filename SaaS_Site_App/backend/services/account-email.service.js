const { createHash, randomBytes } = require("node:crypto");
const nodemailer = require("nodemailer");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let transport;

function isValidEmail(email) {
  return email.length <= 160 && emailPattern.test(email);
}

function createAccountToken() {
  return randomBytes(32).toString("hex");
}

function hashAccountToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

async function sendAccountEmail(email, token, action) {
  const { SMTP_URL, MAIL_FROM, ACCOUNT_PUBLIC_URL } = process.env;
  const origin = new URL(ACCOUNT_PUBLIC_URL);
  if (origin.protocol !== "https:" &&
      !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) {
    throw new Error("Configure ACCOUNT_PUBLIC_URL com uma origem HTTPS.");
  }
  if (!SMTP_URL || !MAIL_FROM) throw new Error("Configure SMTP_URL e MAIL_FROM.");
  const url = new URL("/account.html", origin);
  url.hash = new URLSearchParams({ action, token }).toString();
  const verifying = action === "verify";
  const subject = verifying ? "Confirme seu e-mail" : "Redefina sua senha";
  const label = verifying ? "Confirmar meu e-mail" : "Redefinir minha senha";
  const instructions = verifying
    ? "Abra o link e digite a mesma senha que você escolheu no cadastro. Depois da confirmação, você poderá entrar no Synapsea."
    : "Abra o link abaixo para escolher uma nova senha para sua conta do Synapsea.";
  const expiry = verifying ? "Este link é válido por 24 horas." : "Este link é válido por 30 minutos.";
  const ignore = "Se você não fez esta solicitação, ignore esta mensagem.";
  const link = url.href.replaceAll("&", "&amp;");
  transport ||= nodemailer.createTransport(SMTP_URL);
  await transport.sendMail({
    from: MAIL_FROM, to: email, subject: `Synapsea | ${subject}`,
    text: `Olá!\n\n${instructions}\n\n${url.href}\n\n${expiry} ${ignore}\n\nEquipe Synapsea`,
    html: `<div lang="pt-BR" style="font-family:Arial,sans-serif;color:#142236;line-height:1.55">
      <h1 style="font-size:23px">${subject}</h1>
      <p>Olá!</p><p>${instructions}</p>
      <p><a href="${link}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#00d4ff;color:#08111f;text-decoration:none;font-weight:700">${label}</a></p>
      <p>${expiry} ${ignore}</p><p>Equipe Synapsea</p>
    </div>`
  });
}

module.exports = { isValidEmail, createAccountToken, hashAccountToken, sendAccountEmail };
