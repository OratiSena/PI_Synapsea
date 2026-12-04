(function () {
  "use strict";

  const TOKEN_KEY = "synapsea.auth.token";
  const USER_KEY = "synapsea.auth.user";
  const isInsidePages = () => window.location.pathname.replaceAll("\\", "/").includes("/pages/");
  const loginUrl = () => isInsidePages() ? "../login.html" : "login.html";

  function saveSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }
  function getToken() { return localStorage.getItem(TOKEN_KEY); }
  function endSession(destination = loginUrl()) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    window.location.replace(destination);
  }
  function getCurrentUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); }
    catch (_error) { return null; }
  }
  function isAuthenticated() { return Boolean(getToken() && getCurrentUser()); }
  function isAdminRole(role) { return role === "admin" || role === "system_admin"; }
  function isAdmin() { return isAdminRole(getCurrentUser()?.role); }
  function roleLabel(role) {
    if (role === "system_admin") return "Administrador do sistema";
    if (role === "admin") return "Administrador da organização";
    if (role === "professor") return "Professor";
    return role === "aluno" ? "Aluno" : "Usuário";
  }
  async function logout() {
    const token = getToken();
    try {
      if (token) {
        const response = await fetch("/api/auth/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!response.ok && response.status !== 401) throw new Error("Falha ao sair");
      }
    } catch (_error) {
      window.alert("Nao foi possivel encerrar a sessao. Tente novamente.");
      return;
    }
    endSession("/");
  }
  function requireAuth() {
    if (isAuthenticated()) return true;
    window.location.replace(loginUrl());
    return false;
  }
  function requireAdmin() {
    if (!requireAuth()) return false;
    if (isAdmin()) return true;
    window.location.replace(isInsidePages() ? "../index.html" : "index.html");
    return false;
  }
  async function authFetch(url, options = {}) {
    const token = getToken();
    const response = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    if (response.status === 401 && token) {
      const details = await response.clone().json().catch(() => null);
      if (getToken() === token) {
        endSession(details?.code === "PERSONAL_ACCESS_EXPIRED" ? `${loginUrl()}?account=access-expired` : loginUrl());
      }
    }
    return response;
  }
  function applyPermissions() {
    document.querySelectorAll("[data-admin-only]").forEach((element) => {
      element.classList.toggle("hidden", !isAdmin());
    });
    document.querySelectorAll("[data-user-only]").forEach((element) => {
      element.classList.toggle("hidden", isAdmin());
    });
  }

  window.SynapseaSession = {
    saveSession, getToken, getCurrentUser, isAuthenticated, isAdmin, isAdminRole, roleLabel,
    logout, endSession, requireAuth, requireAdmin, authFetch, applyPermissions
  };
  Object.assign(window, window.SynapseaSession);
  if (document.body?.dataset.authRequired !== "false") requireAuth();
  document.addEventListener("DOMContentLoaded", applyPermissions);
})();
