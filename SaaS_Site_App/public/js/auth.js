(function () {
  "use strict";
  const API_URL = `${window.location.origin}/api`;

  function setMessage(message, type = "error") {
    const target = document.getElementById("auth-message");
    if (!target) return;
    target.textContent = message;
    target.className = `auth-message ${type}`;
  }
  async function submitAuth(path, payload) {
    const response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || "Não foi possível concluir a solicitação.");
      error.code = result.code;
      throw error;
    }
    return result.data;
  }
  function bindLogin() {
    const form = document.getElementById("login-form");
    if (!form) return;
    const accountStatus = new URLSearchParams(window.location.search).get("account");
    if (accountStatus === "password") setMessage("Senha alterada. Entre com a nova senha.", "info");
    if (accountStatus === "deleted") setMessage("Sua conta foi excluída.", "info");
    if (accountStatus === "access-expired") setMessage("Seu período de acesso ao Synapsea terminou. Fale com a administração para renovar.");
    fetch(API_URL)
      .then((response) => response.json())
      .then(({ data }) => {
        if (!data?.demoMode) return;
        document.getElementById("demo-login-note").classList.remove("hidden");
        document.querySelectorAll("[data-account-email]").forEach((element) => element.classList.add("hidden"));
      })
      .catch(() => {});
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      setMessage("Verificando credenciais...", "info");
      try {
        const data = await submitAuth("/auth/login", Object.fromEntries(new FormData(form)));
        saveSession(data.token, data.user);
        window.location.replace(data.user.thermalDemo ? "pages/monitoring.html" : "index.html");
      } catch (error) {
        setMessage(error.message);
        if (error.code === "EMAIL_CONFIRMATION_REQUIRED") {
          document.getElementById("login-resend-link")?.focus();
        }
        button.disabled = false;
      }
    });
  }
  function bindRegister() {
    const form = document.getElementById("register-form");
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(form));
      if (payload.password !== payload.confirmPassword) {
        setMessage("As senhas informadas nao coincidem.");
        return;
      }
      delete payload.confirmPassword;
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      setMessage("Criando conta...", "info");
      try {
        const data = await submitAuth("/auth/register", payload);
        const email = payload.email.trim().toLowerCase();
        const instructions = document.getElementById("register-verification-instructions");
        instructions.textContent = data.verificationEmailSent === false
          ? `Seu cadastro foi recebido, mas não conseguimos enviar o link para ${email}. Use “Reenviar confirmação” para tentar novamente.`
          : `Enviamos um link para ${email}. Abra a mensagem do Synapsea e confirme seu e-mail para ativar a conta. Se não encontrar a mensagem, confira a pasta de spam.`;
        form.reset();
        form.classList.add("hidden");
        document.getElementById("register-intro").classList.add("hidden");
        document.getElementById("register-login").classList.add("hidden");
        document.getElementById("register-verification").classList.remove("hidden");
        document.getElementById("register-verification-title").focus();
      } catch (error) {
        setMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
  }
  function bindAccount() {
    const form = document.getElementById("account-form");
    if (!form) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const action = params.get("action");
    const token = params.get("token");
    const routes = {
      verify: "/auth/verification/confirm",
      reset: "/auth/password/reset",
      resend: "/auth/verification/request",
      recover: "/auth/password/request"
    };
    if (!Object.hasOwn(routes, action) || (["verify", "reset"].includes(action) && !token)) {
      setMessage("Link inválido ou incompleto. Solicite um novo link pela tela de login.");
      if (action === "verify") document.getElementById("account-resend-link").hidden = false;
      return;
    }
    const needsPassword = action === "verify" || action === "reset";
    const field = document.getElementById(needsPassword ? "account-password" : "account-email");
    field.parentElement.classList.remove("hidden");
    field.required = true;
    if (action === "verify") {
      field.autocomplete = "current-password";
      field.removeAttribute("minlength");
      document.getElementById("account-password-label").textContent = "Senha cadastrada";
      const instructions = document.getElementById("account-instructions");
      instructions.textContent = "Digite a mesma senha que você escolheu no cadastro e clique em Confirmar. Depois, poderá entrar na sua conta.";
      instructions.hidden = false;
      document.getElementById("account-resend-link").hidden = false;
    }
    const titles = {
      verify: "Confirmar e-mail",
      reset: "Redefinir senha",
      resend: "Reenviar confirmação",
      recover: "Recuperar senha"
    };
    document.getElementById("account-title").textContent = titles[action];
    form.classList.remove("hidden");
    const button = form.querySelector('[type="submit"]');
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      button.disabled = true;
      try {
        const data = await submitAuth(routes[action], needsPassword
          ? { token, password: field.value } : { email: field.value });
        setMessage(data.message, "info");
        form.reset();
        form.classList.add("hidden");
        if (action === "verify" || action === "reset") {
          window.history.replaceState(null, "", window.location.pathname);
          document.getElementById("account-instructions").hidden = true;
          document.getElementById("account-resend-link").hidden = true;
          const login = document.getElementById("account-login-link");
          login.textContent = "Entrar no Synapsea";
          login.className = "btn btn-primary";
          login.focus();
        }
      } catch (error) {
        setMessage(error.message);
        button.disabled = false;
      }
    });
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (document.getElementById("account-form")) {
      window.addEventListener("hashchange", () => window.location.reload());
      return bindAccount();
    }
    if (isAuthenticated()) {
      return window.location.replace(getCurrentUser()?.thermalDemo ? "pages/monitoring.html" : "index.html");
    }
    bindLogin();
    bindRegister();
  });
})();
