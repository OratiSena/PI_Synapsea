const guides = {
  user: [
    ["Abrir a Visão Geral", "Acompanhe o monitoramento pessoal e selecione a sua PCB quando ela estiver disponível.", "/index.html#dashboard-source"],
    ["Ver dispositivos", "Confira se a sua placa já aparece na lista de dispositivos.", "/pages/devices.html"],
    ["Encontrar uma organização", "Se você for estudante, procure sua instituição e solicite o acesso.", "/pages/classes.html#organization-directory"]
  ],
  aluno: [
    ["Abrir Organizações", "Consulte os convites e solicite acesso a turmas e grupos disponíveis.", "/pages/classes.html#organization-directory"],
    ["Vincular a PCB do grupo", "Abra a turma, entre no seu grupo e use Conectar PCB para informar o ID ou buscar por Bluetooth.", "/pages/classes.html#classes-content"],
    ["Acompanhar o monitoramento", "Selecione a PCB ou um cenário disponível e veja as leituras no painel.", "/index.html#dashboard-source"]
  ],
  professor: [
    ["Abrir a sua organização", "Crie uma turma na sua organização e adicione grupos dentro dela.", "/pages/classes.html#classes-content"],
    ["Administrar alunos", "Veja as matrículas e os vínculos com as turmas e os grupos.", "/pages/students.html"],
    ["Consultar o painel", "Selecione a PCB ou um cenário disponível para acompanhar as leituras.", "/index.html#dashboard-source"]
  ],
  admin: [
    ["Acompanhar a sua organização", "Consulte turmas, grupos e pedidos de acesso ou convide alguém pelo e-mail da conta.", "/pages/classes.html#classes-content"],
    ["Gerenciar contas e perfis", "Confira as contas da sua organização e promova alunos a professor quando necessário.", "/pages/accounts.html"],
    ["Consultar os avisos", "Abra o sino no cabeçalho para ver solicitações e renovações pendentes."]
  ],
  system_admin: [
    ["Gerenciar organizações", "Crie organizações e acompanhe os vínculos acadêmicos.", "/pages/classes.html"],
    ["Consultar contas da plataforma", "Use os filtros de perfil para encontrar administradores, professores, alunos e usuários.", "/pages/accounts.html"],
    ["Consultar os avisos", "Abra o sino no cabeçalho para ver as pendências que cabem à administração do sistema."]
  ]
};

function normalizeSearch(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}

function initSearch() {
  const form = document.getElementById("nav-search");
  const input = document.getElementById("nav-search-input");
  const nav = document.getElementById("sidebar-nav");
  const empty = document.getElementById("nav-search-empty");

  function filter() {
    const words = normalizeSearch(input.value).split(/\s+/).filter(Boolean);
    const links = [...nav.querySelectorAll("a")];
    for (const link of links) {
      const searchable = normalizeSearch(link.textContent + " " + (link.dataset.navWords || ""));
      link.hidden = words.length ? !words.every((word) => searchable.includes(word)) : link.hasAttribute("data-search-only");
    }
    empty.hidden = links.some((link) => !link.hidden);
  }

  form.addEventListener("input", filter);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    nav.querySelector("a:not([hidden])")?.click();
  });
  new MutationObserver(filter).observe(nav, { childList: true });
}

function initGuide(user, page) {
  const key = `synapsea.guide.v1.${user.id}.${user.role}`;
  const dialog = document.createElement("dialog");
  dialog.className = "start-guide";
  dialog.setAttribute("aria-labelledby", "start-guide-title");
  dialog.innerHTML = `<h2 id="start-guide-title">Primeiros passos</h2>
    <p>${escapeHtml(roleLabel(user.role))}</p>
    <ol>${(guides[user.role] || guides.user).map(([label, description, href]) =>
      `<li>${href ? `<a href="${href}">${label}</a>` : `<strong>${label}</strong>`}<span>${description}</span></li>`).join("")}</ol>
    <form method="dialog"><button class="btn btn-primary" autofocus>Fechar guia</button></form>`;
  document.body.append(dialog);
  const markSeen = () => localStorage.setItem(key, "seen");
  dialog.addEventListener("close", markSeen);
  dialog.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link) {
      markSeen();
      dialog.close();
    }
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-show-start]")) return;
    const account = document.getElementById("account-panel");
    if (account.matches(":popover-open")) account.hidePopover();
    dialog.showModal();
  });
  if (page === "overview" && !localStorage.getItem(key) && !document.querySelector("dialog[open]")) dialog.showModal();
}

function joinNotices(rows, reviewer) {
  return rows.flatMap((item) => {
    const destination = [item.organizationName, item.className, item.groupName].filter(Boolean).join(" · ");
    const id = `join:${item.id}:${item.status}`;
    if (reviewer && item.status === "pending" && !item.isInvitation) return [{
      id, action: true, title: "Solicitação de acesso",
      text: [item.studentName, destination].filter(Boolean).join(" · "),
      href: `/pages/classes.html?organization=${encodeURIComponent(item.organizationId)}#classes-content`
    }];
    if (item.isInvitation && item.status === "pending") return [{
      id, action: true, title: "Convite recebido", text: destination, href: "/pages/classes.html#invitation-inbox"
    }];
    if (!reviewer && !item.isInvitation && ["accepted", "rejected"].includes(item.status)) return [{
      id, title: item.status === "accepted" ? "Solicitação aprovada" : "Solicitação recusada",
      text: destination, href: "/pages/classes.html#join-request-status"
    }];
    return [];
  });
}

function enrollmentNotices(enrollments = []) {
  return enrollments.flatMap((item) => {
    const title = item.canRequest ? "Matrícula disponível para renovação"
      : item.renewalStatus === "pending" ? "Renovação em análise"
        : item.renewalStatus === "rejected" ? "Renovação recusada" : "";
    if (!title) return [];
    return [{
      id: `enrollment:${item.organizationId}:${item.expiresAt}:${item.renewalStatus || "due"}`,
      action: item.canRequest, title, text: item.organizationName, href: "/pages/classes.html#student-enrollments"
    }];
  });
}

function initNotifications(user) {
  const key = `synapsea.notifications.v1.${user.id}`;
  const panel = document.getElementById("notifications-panel");
  const list = document.getElementById("notifications-list");
  const button = document.getElementById("notification-button");
  const badge = document.getElementById("notification-count");
  const markAll = document.getElementById("notifications-read");
  let read = new Set();
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(stored)) read = new Set(stored);
  } catch (_error) { /* A cleared history starts with unread items. */ }
  let main = [];
  let renewals = [];
  let current = [];
  let loaded = false;
  let failed = false;
  let busy = false;
  let enrollmentVersion = 0;
  let joinsVersion = 0;
  const reviewer = isAdminRole(user.role) || user.role === "professor";

  function render() {
    current = [...renewals, ...main].sort((a, b) => Number(Boolean(b.action)) - Number(Boolean(a.action))).slice(0, 50);
    const unread = current.filter(({ id }) => !read.has(id)).length;
    badge.hidden = unread === 0;
    badge.textContent = String(unread);
    button.setAttribute("aria-label", unread
      ? `Notificações (${unread} ${unread === 1 ? "não lida" : "não lidas"})` : "Notificações");
    markAll.hidden = unread === 0;
    if (!current.length) {
      const message = failed ? "Não foi possível carregar as notificações. Abra o sino novamente para tentar."
        : loaded ? "Você está em dia. Nenhuma notificação por aqui." : "Carregando notificações…";
      const status = document.createElement("p");
      status.textContent = message;
      list.replaceChildren(status);
      return;
    }
    const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.notice : null;
    list.replaceChildren(...current.map((notice) => {
      const link = document.createElement("a");
      link.className = `workspace-notice${read.has(notice.id) ? "" : " unread"}`;
      link.href = notice.href;
      link.dataset.notice = notice.id;
      const title = document.createElement("strong");
      title.textContent = notice.title;
      const detail = document.createElement("span");
      detail.textContent = notice.text;
      link.append(title, detail);
      if (!read.has(notice.id)) link.setAttribute("aria-label", `Não lida. ${notice.title}. ${notice.text}`);
      return link;
    }));
    if (focusedId) [...list.children].find((link) => link.dataset.notice === focusedId)?.focus();
  }

  function markRead(ids) {
    ids.forEach((id) => {
      read.delete(id);
      read.add(id);
    });
    localStorage.setItem(key, JSON.stringify([...read].slice(-250)));
  }

  function applyJoinRequests(data) {
    main = joinNotices(data, reviewer);
    loaded = true;
    failed = false;
  }

  async function refresh() {
    if (busy || !isAuthenticated()) return;
    busy = true;
    const version = joinsVersion;
    try {
      const response = await authFetch("/api/join-requests");
      if (!response.ok) throw new Error("Notificações indisponíveis");
      const { data } = await response.json();
      if (version === joinsVersion) applyJoinRequests(data);
    } catch (_error) {
      if (version === joinsVersion) failed = true;
    } finally {
      busy = false;
      render();
    }
  }

  markAll.addEventListener("click", () => {
    markRead(current.map(({ id }) => id));
    render();
    list.querySelector("a")?.focus();
  });
  list.addEventListener("click", (event) => {
    const link = event.target.closest("[data-notice]");
    if (!link) return;
    markRead([link.dataset.notice]);
    panel.hidePopover();
    render();
  });
  panel.addEventListener("toggle", (event) => { if (event.newState === "open") refresh(); });
  window.addEventListener("focus", refresh);
  window.addEventListener("synapsea:join-requests-changed", (event) => {
    joinsVersion++;
    applyJoinRequests(event.detail);
    render();
  });
  window.setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  refresh();
  return async (data) => {
    if (!data) return;
    const version = ++enrollmentVersion;
    const notices = enrollmentNotices(data.enrollments);
    if (data.pendingCount > 0) {
      try {
        const response = await authFetch("/api/enrollments/renewals");
        if (!response.ok) throw new Error("Renovações indisponíveis");
        const { data: requests } = await response.json();
        notices.push(...requests.map((item) => ({
          id: `renewal:${item.id}`, action: true, title: "Renovação pendente",
          text: [item.studentName, item.organizationName].filter(Boolean).join(" · "), href: "/pages/renewals.html"
        })));
      } catch (_error) {
        notices.push({
          id: `renewals:${data.pendingCount}`, action: true, title: "Renovações pendentes",
          text: `${data.pendingCount} para revisar`, href: "/pages/renewals.html"
        });
      }
    }
    if (version !== enrollmentVersion) return;
    renewals = notices;
    render();
  };
}

export function initWorkspaceTools(user, page) {
  initSearch();
  initGuide(user, page);
  return { updateEnrollments: initNotifications(user) };
}
