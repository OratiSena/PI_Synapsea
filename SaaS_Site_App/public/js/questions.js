(function () {
  "use strict";

  const endpoint = "/api/questions";
  const statuses = { pending: "Aguardando resposta", answered: "Respondida", resolved: "Solucionada" };
  const emptyText = {
    questions: "Nenhuma dúvida aguardando resposta.",
    answers: "Nenhuma dúvida respondida aguardando confirmação.",
    history: "Nenhuma conversa no histórico."
  };
  const intros = {
    aluno: "Envie dúvidas aos seus professores e acompanhe as respostas.",
    professor: "Responda aos alunos e envie dúvidas à administração da sua organização.",
    admin: "Responda aos professores e envie dúvidas à administração do sistema.",
    system_admin: "Responda aos administradores das organizações e acompanhe as conversas."
  };
  const destinations = {
    aluno: "Professores do vínculo selecionado",
    professor: "Administração da organização selecionada",
    admin: "Administração do sistema"
  };
  const byId = (id) => document.getElementById(id);
  const detail = () => byId("question-detail");
  let filter = "questions";
  let options = [];
  let rows = [];
  let offset = 0;
  let currentId = null;
  let listRequest = 0;
  let detailRequest = 0;

  async function api(path = "", method = "GET", body) {
    const response = await authFetch(endpoint + path, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível acessar as dúvidas.");
    return result.data;
  }

  function contextLabel(row) {
    return [row.organizationName, row.className, row.groupName].filter(Boolean).join(" › ");
  }

  function renderList() {
    byId("question-list").innerHTML = rows.map((row) => `
      <button class="btn question-row" type="button" data-thread="${escapeHtml(row.id)}"
        aria-expanded="${currentId === row.id}" aria-controls="question-detail">
        <strong class="question-preview">${escapeHtml(row.preview)}</strong>
        <span class="question-state ${row.unreadReply ? "unread" : row.status}">${row.unreadReply ? "Resposta nova"
          : row.needsAnswer ? "Aguardando sua resposta" : statuses[row.status]}</span>
        <span class="question-meta">${escapeHtml(row.ownThread ? `Para: ${roleLabel(row.recipientRole)}`
          : `${row.requesterName} · ${roleLabel(row.requesterRole)}`)}
          · ${escapeHtml(contextLabel(row))} · ${escapeHtml(formatDateTime(row.updatedAt))}</span>
      </button>`).join("");
  }

  async function loadList({ append = false } = {}) {
    const request = ++listRequest;
    const status = byId("question-list-status");
    const more = byId("question-more");
    status.hidden = false;
    status.textContent = "Carregando conversas…";
    more.hidden = true;
    if (!append) {
      rows = [];
      offset = 0;
      renderList();
    }
    try {
      const data = await api(`?filter=${filter}&offset=${offset}`);
      if (request !== listRequest) return;
      offset += data.threads.length;
      const existing = new Set(rows.map(({ id }) => id));
      rows = [...rows, ...data.threads.filter(({ id }) => !existing.has(id))];
      renderList();
      status.textContent = emptyText[filter];
      status.hidden = rows.length > 0;
      more.hidden = !data.more;
    } catch (error) {
      if (request === listRequest) status.textContent = error.message;
    }
  }

  async function loadContexts() {
    byId("question-compose").hidden = false;
    const note = byId("question-context-note");
    const select = byId("question-context");
    note.textContent = "Carregando seus vínculos…";
    try {
      options = await api("/contexts");
      select.replaceChildren(...options.map((row, index) => new Option(contextLabel(row), index)));
      byId("question-form").hidden = !options.length;
      note.textContent = options.length ? "" : "Nenhuma organização disponível com um destinatário para suas dúvidas.";
    } catch (error) { note.textContent = error.message; }
  }

  function renderThread(row, draft) {
    const { canReply, canResolve, ownThread } = row;
    detail().innerHTML = `
      <div class="card-header"><div>
        <h2 id="question-detail-title" tabindex="-1">Conversa</h2>
        <p>${escapeHtml(row.requesterName)} · ${escapeHtml(roleLabel(row.requesterRole))} → ${escapeHtml(roleLabel(row.recipientRole))}</p>
        <p>Organização: ${escapeHtml(row.organizationName)}
          ${row.requesterRole === "aluno" ? `· Turma: ${escapeHtml(row.className || "Sem turma")}
            · Grupo: ${escapeHtml(row.groupName || "Sem grupo")}` : ""}</p>
      </div><span class="question-state ${row.status}">${statuses[row.status]}</span></div>
      <div class="card-body">
        <ol class="question-messages">${row.messages.map((message) => `
          <li class="question-message ${message.authorRole === row.recipientRole ? "question-answer" : ""}">
            <strong>${escapeHtml(message.authorName || "Conta removida")}</strong>
            <span class="question-meta"> · ${escapeHtml(roleLabel(message.authorRole))} · </span>
            <time class="question-muted" datetime="${escapeHtml(message.createdAt)}">${escapeHtml(formatDateTime(message.createdAt))}</time>
            <p>${escapeHtml(message.body)}</p>
          </li>`).join("")}</ol>
        ${row.resolvedAt ? `<p class="question-muted">Marcada como solucionada em ${escapeHtml(formatDateTime(row.resolvedAt))}.</p>` : ""}
        ${canReply || canResolve ? `<form id="question-reply-form" class="question-form">
          ${canReply ? `<div class="field"><label for="question-reply">${ownThread ? "Continuar a dúvida" : "Sua resposta"}</label>
            <textarea class="input" id="question-reply" rows="3" maxlength="2000" required></textarea></div>` : ""}
          <div class="question-actions">
            ${canReply ? `<button class="btn btn-primary" type="submit">${ownThread ? "Enviar mensagem" : "Enviar resposta"}</button>` : ""}
            ${canResolve ? '<button class="btn" id="question-resolve" type="button">Dúvida solucionada</button>' : ""}
          </div></form>` : ""}
      </div>`;
    const reply = byId("question-reply");
    if (reply) reply.value = draft;
  }

  async function loadThread(id, { focus = false } = {}) {
    const draft = currentId === id ? byId("question-reply")?.value || "" : "";
    currentId = id;
    const request = ++detailRequest;
    for (const button of byId("question-list").querySelectorAll("[data-thread]")) {
      button.setAttribute("aria-expanded", String(button.dataset.thread === id));
    }
    detail().hidden = false;
    detail().innerHTML = '<p class="card-body" role="status">Carregando conversa…</p>';
    try {
      const row = await api(`/${id}`);
      if (request !== detailRequest) return;
      renderThread(row, draft);
      if (focus) byId("question-detail-title").focus();
      if (row.unreadReplyId) {
        try {
          await api(`/${id}/read`, "POST", { messageId: row.unreadReplyId });
          const listed = rows.find((thread) => thread.id === id);
          if (listed?.unreadReply) {
            listed.unreadReply = false;
            renderList();
          }
          window.dispatchEvent(new Event("synapsea:questions-changed"));
        } catch (_error) { /* Keep the reply unread if the receipt could not be saved. */ }
      }
    } catch (error) {
      if (request === detailRequest) detail().innerHTML = `<p class="card-body" role="status">${escapeHtml(error.message)}</p>`;
    }
  }

  function setFilter(value) {
    filter = value;
    for (const button of document.querySelectorAll("[data-question-filter]")) {
      button.setAttribute("aria-pressed", String(button.dataset.questionFilter === value));
    }
  }

  async function save(buttons, action) {
    buttons.forEach((button) => { button.disabled = true; });
    try { await action(); }
    catch (error) { showToast(error.message, "error"); }
    finally { buttons.forEach((button) => { button.disabled = false; }); }
  }

  function notifyChange(message) {
    showToast(message);
    window.dispatchEvent(new Event("synapsea:questions-changed"));
  }

  function init() {
    const role = getCurrentUser()?.role;
    const destination = destinations[role];
    byId("questions-intro").textContent = intros[role];
    if (destination) {
      byId("question-destination").textContent = destination;
      if (role !== "aluno") byId("question-context-label").textContent = "Organização";
      loadContexts();
    }
    const navFilter = () => location.hash === "#respostas" ? "answers" : "questions";
    setFilter(navFilter());
    loadList();
    window.addEventListener("hashchange", () => {
      if (filter === navFilter()) return;
      setFilter(navFilter());
      loadList();
    });
    byId("question-more").addEventListener("click", () => loadList({ append: true }));
    byId("question-refresh").addEventListener("click", () => {
      loadList();
      if (currentId) loadThread(currentId);
      if (destination) loadContexts();
      window.dispatchEvent(new Event("synapsea:questions-changed"));
    });
    for (const button of document.querySelectorAll("[data-question-filter]")) {
      button.addEventListener("click", () => {
        setFilter(button.dataset.questionFilter);
        loadList();
      });
    }
    byId("question-list").addEventListener("click", (event) => {
      const button = event.target.closest("[data-thread]");
      if (!button) return;
      if (button.dataset.thread !== currentId) return loadThread(button.dataset.thread, { focus: true });
      currentId = null;
      detailRequest++;
      detail().hidden = true;
      button.setAttribute("aria-expanded", "false");
    });
    byId("question-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const context = options[Number(byId("question-context").value)];
      if (!context) return;
      save([...form.querySelectorAll("button")], async () => {
        const row = await api("", "POST", { ...context, body: byId("question-text").value });
        byId("question-text").value = "";
        setFilter("questions");
        notifyChange("Dúvida enviada.");
        await Promise.all([loadList(), loadThread(row.id, { focus: true })]);
      });
    });
    const update = (action) => {
      const form = byId("question-reply-form");
      const id = currentId;
      save([...form.querySelectorAll("button")], async () => {
        const row = await api(`/${id}`, "PATCH", { action, body: byId("question-reply")?.value });
        if (currentId === id && byId("question-reply")) byId("question-reply").value = "";
        setFilter({ pending: "questions", answered: "answers", resolved: "history" }[row.status]);
        notifyChange({ pending: "Mensagem enviada.", answered: "Resposta enviada.", resolved: "Dúvida solucionada." }[row.status]);
        await Promise.all([loadList(), currentId === id ? loadThread(id, { focus: true }) : null]);
      });
    };
    detail().addEventListener("submit", (event) => {
      event.preventDefault();
      update("reply");
    });
    detail().addEventListener("click", (event) => {
      if (event.target.id === "question-resolve") update("resolve");
    });
  }

  window.addEventListener("synapsea:layout-ready", init, { once: true });
})();
