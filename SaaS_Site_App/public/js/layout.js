(function () {
  "use strict";

  const icons = {
    overview: "⌂",
    patients: "P",
    classes: "T",
    questions: "?",
    monitoring: "∿",
    history: "H",
    alerts: "!",
    reports: "R",
    renewals: "↻",
    analysis: "✦",
    devices: "D",
    settings: "⚙",
    help: "?",
    profile: "P",
    accounts: "U",
    students: "A"
  };

  const menuItems = [
    ["overview", "Visão Geral", "index.html"],
    ["patients", "Pacientes", "patients.html"],
    ["accounts", "Administrar usuários", "accounts.html"],
    ["students", "Administrar alunos", "students.html"],
    ["classes", "Organizações", "classes.html"],
    ["questions", "Dúvidas", "questions.html"],
    ["monitoring", "Monitoramento térmico", "monitoring.html"],
    ["history", "Histórico", "history.html"],
    ["alerts", "Alertas", "alerts.html"],
    ["reports", "Relatórios", "reports.html"],
    ["analysis", "Assistente de análise", "analysis.html"],
    ["devices", "Dispositivos", "devices.html"],
    ["settings", "Configurações", "settings.html"],
    ["help", "Central de ajuda", "help.html"],
    ["profile", "Minha conta", "profile.html"]
  ];

  const searchWords = {
    overview: "inicio painel dashboard simulacao pcb",
    patients: "paciente cadastro compartilhamento",
    accounts: "usuarios contas cargos permissao administrador promover professor matricula",
    students: "alunos estudantes matriculas turma grupo",
    classes: "turma grupo aluno professor convite solicitacao instituicao senac matricula",
    questions: "perguntas respostas conversa professor aluno",
    monitoring: "sensor mapa termico temperatura sinais",
    history: "medicao registros",
    alerts: "evento critico aviso",
    reports: "relatorio exportar",
    analysis: "ia assistente chat",
    devices: "pcb placa sensor esp32 bluetooth",
    settings: "preferencias api",
    help: "tutorial primeiros passos duvidas",
    profile: "senha login email foto nascimento celular excluir conta"
  };

  function canOpenPage(page, role) {
    if (page === "patients") return role !== "user";
    if (page === "accounts") return isAdminRole(role);
    if (page === "students") return role === "professor";
    if (page === "questions") return ["aluno", "professor", "admin", "system_admin"].includes(role);
    return true;
  }

  function isInsidePages() {
    return window.location.pathname.replaceAll("\\", "/").includes("/pages/");
  }

  function resolveHref(page) {
    if (page === "index.html") return isInsidePages() ? "../index.html" : "index.html";
    return isInsidePages() ? page : `pages/${page}`;
  }

  function buildSidebar(activePage) {
    const role = getCurrentUser()?.role;
    const personal = role === "user";
    const nav = menuItems.filter(([key]) => canOpenPage(key, role)).map(([key, label, page]) => `
      <a class="nav-link ${key === activePage ? "active" : ""}" href="${resolveHref(page)}" data-nav-words="${searchWords[key]}" ${key === "profile" ? "data-search-only hidden" : ""} ${key === activePage ? 'aria-current="page"' : ""}>
        <span class="nav-icon" aria-hidden="true">${icons[key]}</span>
        <span>${label}</span>
        ${key === "alerts" ? '<span class="alerts-nav-count" id="alerts-nav-count" hidden></span>' : ""}
        ${key === "questions"
          ? '<span class="alerts-nav-count" id="questions-nav-count" hidden></span>' : ""}
      </a>`).join("");

    return `
      <aside class="sidebar" id="sidebar">
        <a class="brand" href="${resolveHref("index.html")}">
          <span class="brand-mark" aria-hidden="true">S</span>
          <span class="brand-copy"><strong>Synapsea</strong><span>Health Tech Platform</span></span>
        </a>
        <form class="nav-search" id="nav-search" role="search" aria-label="Buscar no menu">
          <input class="input" type="search" id="nav-search-input" placeholder="Buscar no menu" aria-label="Buscar no menu" aria-controls="sidebar-nav" autocomplete="off" maxlength="80">
        </form>
        <div class="nav-label">${personal ? "Minha conta" : "Plataforma"}</div>
        <nav class="sidebar-nav" id="sidebar-nav" aria-label="Navegação principal">${nav}</nav>
        <p class="nav-search-empty" id="nav-search-empty" role="status" hidden>Nenhuma página encontrada.</p>
        <div class="sidebar-footer">
          <div class="about-card">
            <strong>${personal ? "Monitoramento pessoal" : "Monitoramento educacional"}</strong>
            <p>Apoio à observação com ESP32, MAX30102 e Waveshare 80×62. Não substitui equipamento médico profissional.</p>
          </div>
        </div>
      </aside>
      <button class="sidebar-overlay" id="sidebar-overlay" aria-label="Fechar menu"></button>`;
  }

  function buildHeader(title) {
    const user = window.getCurrentUser?.() || {};
    const initials = String(user.name || "SY").split(/\s+/).slice(0, 2)
      .map((part) => part[0]).join("").toUpperCase();
    const role = roleLabel(user.role);
    return `
      <header class="topbar">
        <div class="topbar-actions">
          <button class="menu-toggle" id="menu-toggle" type="button" aria-label="Abrir menu" aria-expanded="false">☰</button>
          <div class="topbar-title">
            <strong>${escapeHtml(title || "Synapsea")}</strong>
            <span>Dados reais do circuito e da API</span>
          </div>
        </div>
        <div class="topbar-actions">
          <div class="api-status" id="api-status" title="Estado da API">
            <span class="status-dot"></span><span class="api-label">Verificando API</span>
          </div>
          <button class="page-reload" id="page-reload" type="button" aria-label="Recarregar página" title="Recarregar página"><span aria-hidden="true">↻</span></button>
          <time class="clock" id="header-clock"></time>
          <button class="workspace-bell" id="notification-button" type="button" popovertarget="notifications-panel" aria-label="Notificações" title="Notificações">
            <span class="workspace-bell-icon" aria-hidden="true"></span><span class="workspace-badge" id="notification-count" aria-hidden="true" hidden></span>
          </button>
          <button class="user-chip" id="profile-link" type="button" popovertarget="account-panel" aria-label="Abrir menu da conta" title="Minha conta">
            <span class="avatar">${escapeHtml(initials)}</span>
            <span class="user-copy"><strong>${escapeHtml(user.name || "Synapsea")}</strong><span>${escapeHtml(role)}</span></span>
          </button>
          <button class="btn btn-sm logout-button" id="logout-button" type="button">Sair</button>
        </div>
      </header>
      <div class="workspace-panel account-panel" id="account-panel" popover aria-label="Menu da conta">
        <a href="${resolveHref("profile.html")}">Minha conta</a>
        <button type="button" data-show-start>Primeiros passos</button>
        <a href="${resolveHref("help.html")}">Central de ajuda</a>
      </div>
      <section class="workspace-panel notifications-panel" id="notifications-panel" popover aria-labelledby="notifications-title">
        <div class="workspace-panel-heading"><h2 id="notifications-title">Notificações</h2>
          <button class="btn btn-sm" id="notifications-read" type="button" hidden>Marcar todas como lidas</button>
        </div>
        <div id="notifications-list" aria-live="polite"><p>Carregando notificações…</p></div>
      </section>`;
  }

  function updateHeaderProfile(user, photoUrl) {
    const link = document.getElementById("profile-link");
    if (!link || !user) return;
    const avatar = link.querySelector(".avatar");
    avatar.textContent = String(user.name || "SY").trim().split(/\s+/).slice(0, 2)
      .map((part) => part[0]).join("").toUpperCase();
    link.querySelector(".user-copy strong").textContent = user.name;
    if (photoUrl) {
      const image = new Image();
      image.alt = "";
      image.onload = () => avatar.replaceChildren(image);
      image.src = photoUrl;
    }
  }

  async function fetchAccountPhoto() {
    const response = await authFetch("/api/auth/me/photo");
    return response.ok ? URL.createObjectURL(await response.blob()) : null;
  }

  function updateClock() {
    const clock = document.getElementById("header-clock");
    if (!clock) return;
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    }).format(now);
  }

  function updateApiIndicator(online) {
    const indicator = document.getElementById("api-status");
    if (!indicator) return;
    indicator.classList.remove("online", "offline");
    const label = indicator.querySelector(".api-label");
    if (online === true) {
      indicator.classList.add("online");
      if (label) label.textContent = "API conectada";
    } else if (online === false) {
      indicator.classList.add("offline");
      if (label) label.textContent = "API offline";
    } else if (label) {
      label.textContent = "Verificando API";
    }
  }

  function watchNavCount(id, path, eventName, label, description, onCount) {
    const badge = document.getElementById(id);
    if (!badge) return;
    let requestId = 0;
    const update = async () => {
      if (!isAuthenticated() || document.hidden) return;
      const currentRequest = ++requestId;
      try {
        const response = await authFetch(path);
        if (!response.ok) return;
        const { data } = await response.json();
        if (currentRequest !== requestId || !Number.isInteger(data?.count)) return;
        const count = data.count;
        badge.hidden = count === 0;
        badge.textContent = String(count);
        badge.parentElement.setAttribute("aria-label", count === 0 ? label
          : `${label} (${count} ${description(count)})`);
        onCount?.(data, badge.parentElement);
      } catch (_error) { /* Keep the last count if the network is unavailable. */ }
    };
    window.addEventListener("focus", update);
    window.addEventListener(eventName, update);
    window.setInterval(update, 30000);
    update();
  }

  function renderEnrollments(enrollments, activePage) {
    document.getElementById("student-enrollments")?.remove();
    const visible = activePage === "classes" ? enrollments : enrollments.filter((item) => item.canRequest);
    if (!visible.length) return;
    const section = document.createElement("section");
    section.className = "card enrollment-banner";
    section.id = "student-enrollments";
    section.innerHTML = `<div class="card-header"><h2>Matrículas</h2></div><div class="card-body">
      ${visible.map((item) => `<div class="enrollment-summary-row">
        <div><strong>${escapeHtml(item.organizationName)}</strong>
          <p>Válida até ${escapeHtml(formatDateTime(item.expiresAt))}</p>
          ${item.canRequest ? "<p>Quer antecipar a renovação da sua matrícula?</p>"
            : item.renewalStatus === "pending" ? "<p>Renovação aguardando aprovação.</p>"
              : item.renewalStatus === "rejected" ? "<p>A renovação antecipada foi recusada.</p>" : ""}
        </div>
        ${item.canRequest ? `<button type="button" class="btn btn-primary btn-sm"
          data-renew-org="${escapeHtml(item.organizationId)}">Solicitar renovação</button>` : ""}
      </div>`).join("")}</div>`;
    const main = document.querySelector(".page-main > .page-content");
    const heading = main?.querySelector(".page-heading");
    if (heading) heading.after(section);
    else main?.prepend(section);
    section.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-renew-org]");
      if (!button) return;
      button.disabled = true;
      try {
        const response = await authFetch("/api/enrollments/renewals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organizationId: button.dataset.renewOrg })
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Não foi possível solicitar a renovação.");
        showToast("Renovação solicitada. Acompanhe em Organizações.");
        window.dispatchEvent(new Event("synapsea:enrollments-changed"));
      } catch (error) {
        button.disabled = false;
        showToast(error.message, "error");
      }
    });
  }

  async function refreshEnrollmentNavigation(activePage) {
    const role = getCurrentUser()?.role;
    if (!isAuthenticated() || role === "user") return;
    try {
      const result = await authFetch("/api/enrollments");
      if (!result.ok) return;
      const data = (await result.json()).data;
      const { enrollments, pendingCount } = data;
      if (role === "aluno") renderEnrollments(enrollments, activePage);
      document.getElementById("renewals-nav")?.remove();
      if (pendingCount > 0) {
        const link = document.createElement("a");
        link.id = "renewals-nav";
        link.className = "nav-link";
        link.dataset.navWords = "matricula aprovar pendencias";
        link.href = resolveHref("renewals.html");
        if (activePage === "renewals") {
          link.classList.add("active");
          link.setAttribute("aria-current", "page");
        }
        link.innerHTML = `<span class="nav-icon" aria-hidden="true">${icons.renewals}</span>
          <span>Renovações</span><span class="enrollment-count">${Number(pendingCount)}</span>`;
        document.getElementById("sidebar-nav")?.append(link);
      }
      return data;
    } catch (_error) { /* The rest of the page remains usable. */ }
  }

  async function initLayout() {
    const shell = document.querySelector(".app-shell");
    if (!shell) return;
    if (isAuthenticated()) {
      try {
        const response = await authFetch("/api/auth/me");
        if (response.ok) saveSession(getToken(), (await response.json()).data);
        applyPermissions();
      } catch (_error) {}
    }
    if (!isAuthenticated()) return;
    const activePage = document.body.dataset.page || "overview";
    const user = getCurrentUser();
    if (!canOpenPage(activePage, user?.role)) {
      window.location.replace(resolveHref("index.html"));
      return;
    }
    const title = document.body.dataset.title || document.title;
    shell.insertAdjacentHTML("afterbegin", buildSidebar(activePage) + buildHeader(title));
    watchNavCount("alerts-nav-count", "/api/alerts/unread-count", "synapsea:alerts-changed",
      "Alertas", (count) => count === 1 ? "não lido" : "não lidos");
    watchNavCount("questions-nav-count", "/api/questions/pending-count", "synapsea:questions-changed",
      "Dúvidas", (count) => count === 1 ? "pendência" : "pendências", (data, link) => {
        const section = data.incoming ? "#duvidas" : data.unreadReplies ? "#respostas" : "";
        link.href = resolveHref("questions.html") + section;
      });
    const tools = import("/js/workspace-tools.js")
      .then(({ initWorkspaceTools }) => initWorkspaceTools(user, activePage))
      .catch((error) => console.error("Falha ao carregar as ferramentas de navegação:", error));
    if (user?.hasAvatar && activePage !== "profile") {
      fetchAccountPhoto().then((url) => updateHeaderProfile(user, url)).catch(() => {});
    }
    window.addEventListener("synapsea:profile-updated", ({ detail }) => {
      updateHeaderProfile(detail.user, detail.photoUrl);
    });
    const refreshEnrollments = async () => {
      const data = await refreshEnrollmentNavigation(activePage);
      (await tools)?.updateEnrollments(data);
    };
    window.addEventListener("synapsea:enrollments-changed", refreshEnrollments);
    window.addEventListener("focus", refreshEnrollments);
    refreshEnrollments();
    window.setInterval(() => { if (!document.hidden) refreshEnrollments(); }, 60000);

    const toggle = document.getElementById("menu-toggle");
    const overlay = document.getElementById("sidebar-overlay");
    const closeMenu = () => {
      document.body.classList.remove("menu-open");
      toggle?.setAttribute("aria-expanded", "false");
    };
    toggle?.addEventListener("click", () => {
      const isOpen = document.body.classList.toggle("menu-open");
      toggle.setAttribute("aria-expanded", String(isOpen));
    });
    overlay?.addEventListener("click", closeMenu);
    document.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", closeMenu));
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMenu();
    });

    updateClock();
    window.setInterval(updateClock, 30000);
    window.addEventListener("synapsea:api-status", (event) => updateApiIndicator(event.detail.online));
    document.getElementById("logout-button")?.addEventListener("click", () => window.logout?.());
    document.getElementById("page-reload")?.addEventListener("click", () => window.location.reload());

    if (window.getSystemStatus) {
      window.getSystemStatus().then((status) => updateApiIndicator(status ? true : window.SynapseaAPI?.isOnline));
    }
    window.dispatchEvent(new Event("synapsea:layout-ready"));
  }

  document.addEventListener("DOMContentLoaded", initLayout);
  window.fetchAccountPhoto = fetchAccountPhoto;
})();
