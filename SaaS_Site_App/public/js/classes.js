(function () {
  "use strict";

  const container = document.getElementById("classes-content");
  let role;
  let users = [];
  let joinRequests = [];

  const requestStatus = { pending: "Pendente", accepted: "Aceito", rejected: "Recusado" };
  const targetLabel = (request) => [request.organizationName, request.className, request.groupName].filter(Boolean).join(" → ");
  const isApplicant = () => role === "user" || role === "aluno";

  async function api(path, method = "GET", body) {
    const response = await authFetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Não foi possível concluir a ação.");
    return payload.data;
  }

  function listing(items, removePath, canRemove = () => true) {
    if (!items.length) return '<p class="muted">Nenhum vínculo.</p>';
    return `<ul>${items.map((item) => `<li>
      ${escapeHtml(item.name)}
      ${removePath && canRemove(item) ? `<button type="button" class="btn btn-sm" data-remove-link="${removePath}/${encodeURIComponent(item.id)}">Remover vínculo</button>` : ""}
    </li>`).join("")}</ul>`;
  }

  const removalLabels = {
    organization: "da organização",
    class: "da turma",
    group: "do grupo"
  };

  function studentsPanel(students, scope, targetId, title) {
    const items = students || [];
    return `<details class="students-panel">
      <summary>${title} (${items.length})</summary>
      ${items.length ? `<ul>${items.map((student) => `
        <li>
          <span>${escapeHtml(student.name)}${student.expiresAt ? ` · até ${escapeHtml(formatDateTime(student.expiresAt))}` : ""}</span>
          <button type="button" class="btn btn-sm btn-danger" data-remove-student="${escapeHtml(student.id)}"
            data-student-name="${escapeHtml(student.name)}" data-scope="${scope}" data-target-id="${escapeHtml(targetId)}">Retirar ${removalLabels[scope]}</button>
        </li>`).join("")}</ul>` : '<p class="muted">Nenhum aluno vinculado.</p>'}
    </details>`;
  }

  function deleteButton(kind, name, path) {
    if (kind === "organização" ? !isAdminRole(role) : role !== "professor") return "";
    const label = `Excluir ${kind} ${name}`;
    return `<button type="button" class="btn class-delete" data-delete-path="${path}"
        data-delete-kind="${kind}" data-delete-name="${escapeHtml(name)}"
        aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
           stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/>
      </svg>
    </button>`;
  }

  function renameForm(path, kind, name) {
    return `<details class="academic-action">
      <summary>Editar nome ${kind}</summary>
      <form data-class-path="${path}" data-class-method="PATCH">
        <div class="field"><label>Novo nome <input class="input" name="name" value="${escapeHtml(name)}" maxlength="120" required></label></div>
        <div class="form-actions"><button type="submit" class="btn btn-sm">Salvar nome</button></div>
      </form>
    </details>`;
  }

  function invitationForm(scope, id, destination) {
    return `<form data-class-path="/join-requests/invitations">
      <input type="hidden" name="scope" value="${scope}">
      <input type="hidden" name="targetId" value="${escapeHtml(id)}">
      <div class="field"><label>${scope === "organization" ? "E-mail da conta a convidar" : "E-mail do aluno"}
        <input class="input" name="email" type="email" required maxlength="160">
      </label></div>
      <div class="form-actions"><button class="btn btn-sm" type="submit">Convidar para ${destination}</button></div>
    </form>`;
  }

  function patientSearch(path) {
    return `<form data-patient-search="${path}">
      <div class="field"><label>Buscar paciente pelo nome
        <input class="input" name="search" type="search" maxlength="120" required>
      </label></div>
      <div class="form-actions"><button class="btn btn-sm" type="submit">Pesquisar</button></div>
      <div data-patient-results aria-live="polite"></div>
    </form>`;
  }

  function deviceReading(kind, reading) {
    const value = (input, unit) => input == null ? "—" : `${escapeHtml(input)} ${unit}`;
    return kind === "cardio"
      ? `BPM: ${value(reading.bpm, "bpm")} · SpO₂: ${value(reading.spo2, "%")}`
      : `Média: ${value(reading.avgTemp, "°C")} · Máxima: ${value(reading.maxTemp, "°C")}`;
  }

  function deviceHistory(group, device, label) {
    return `<details data-device-history="${escapeHtml(device.id)}" data-group-id="${escapeHtml(group.id)}" data-kind="${escapeHtml(device.kind)}">
      <summary>${escapeHtml(label)}</summary><div></div>
    </details>`;
  }

  function renderDevices(group) {
    const path = `/classes/groups/${encodeURIComponent(group.id)}/devices`;
    return `<div class="card-body group-pcbs">
      <h4>PCBs do grupo</h4>
      <div class="grid grid-2">${[["thermal", "Térmica"], ["cardio", "Cardíaca"]].map(([kind, label]) => {
        const device = group.devices.find((item) => item.kind === kind);
        return `<div class="card pcb-slot"><strong>${label}</strong>${device ? `
          <p>${escapeHtml(device.id)}${device.responsible ? ` · Responsável: ${escapeHtml(device.responsible)}` : ""}</p>
          <p>${device.latest ? `${deviceReading(kind, device.latest)} · ${escapeHtml(formatDateTime(device.latest.timestamp))}` : "Aguardando a primeira leitura."}</p>
          ${deviceHistory(group, device, "Histórico da placa")}
          ${device.canUnlink ? `<button type="button" class="btn btn-sm" data-remove-link="${path}/${encodeURIComponent(device.id)}">Desvincular placa</button>` : ""}
        ` : "<p>Sem placa vinculada.</p>"}</div>`;
      }).join("")}</div>
      ${group.retiredDevices.length ? `<div>
        <h5>Histórico de placas desvinculadas</h5>
        ${group.retiredDevices.map((device) => deviceHistory(group, device, device.id)).join("")}
      </div>` : ""}
      ${role === "aluno" && group.devices.length < 2 ? `<form data-class-path="${path}" data-pcb-form>
        <h5>Conectar PCB</h5>
        <div class="form-grid">
          <div class="field"><label>ID da placa
            <input class="input" name="deviceId" maxlength="80" pattern="[A-Za-z0-9][A-Za-z0-9_\\-]*" required>
          </label></div>
          <div class="field"><label>Tipo da placa
            <select class="select" name="kind" required>
              <option value="">Selecione</option>
              ${!group.devices.some((device) => device.kind === "thermal") ? '<option value="thermal">Térmica</option>' : ""}
              ${!group.devices.some((device) => device.kind === "cardio") ? '<option value="cardio">Cardíaca</option>' : ""}
            </select>
          </label></div>
        </div>
        <div class="form-actions">
          <button class="btn btn-sm" type="button" data-find-pcb>Buscar placas próximas</button>
          <button class="btn btn-sm btn-primary" type="submit">Conectar por ID</button>
        </div>
      </form>` : ""}
    </div>`;
  }

  function renderGroup(group, expanded) {
    const path = `/classes/groups/${encodeURIComponent(group.id)}`;
    return `<section class="class-entry group-entry${role === "professor" ? " class-entry-manageable" : ""}">
      <details class="card group-panel" data-group-id="${escapeHtml(group.id)}"${expanded ? " open" : ""}>
      <summary class="card-header class-summary">
        <span class="class-chevron" aria-hidden="true"></span>
        <h4>${escapeHtml(group.name)}</h4>
      </summary>
      ${renderDevices(group)}
      <div class="card-body">
        ${role === "professor" ? renameForm(path, "do grupo", group.name) : ""}
        ${role === "professor" ? studentsPanel(group.students, "group", group.id, "Alunos do grupo")
          : role !== "aluno" ? `<h4>Alunos</h4>${listing(group.students)}` : ""}
        ${role === "professor" ? invitationForm("group", group.id, "o grupo") : ""}
        <h4>Perfis de pacientes compartilhados</h4>
        ${listing(group.shares, `${path}/patients`, (patient) => patient.canRemove)}
        ${role === "professor" || role === "aluno" ? patientSearch(`${path}/patients`) : ""}
      </div>
      </details>
      ${deleteButton("grupo", group.name, path)}
    </section>`;
  }

  function renderClass(schoolClass, expanded, expandedGroups) {
    const path = `/classes/${encodeURIComponent(schoolClass.id)}`;
    const teachers = schoolClass.teacherIds.map((id) => users.find((user) => user.id === id)).filter(Boolean);
    return `<article class="class-entry${role === "professor" ? " class-entry-manageable" : ""}">
    <details class="card class-panel" data-class-id="${escapeHtml(schoolClass.id)}"${expanded ? " open" : ""}>
      <summary class="card-header class-summary">
        <span class="class-chevron" aria-hidden="true"></span>
        <h3>${escapeHtml(schoolClass.name)}</h3>
      </summary>
      <div class="card-body">
        ${isAdminRole(role) ? `
          <h3>Professores</h3>
          ${listing(teachers)}
        ` : ""}
        ${role === "professor" ? `
          ${renameForm(path, "da turma", schoolClass.name)}
          ${studentsPanel(schoolClass.students, "class", schoolClass.id, "Alunos da turma")}
          ${invitationForm("class", schoolClass.id, "a turma")}
          <form data-class-path="${path}/groups">
            <div class="field"><label>Nome do grupo <input class="input" name="name" maxlength="120" required></label></div>
            <div class="form-actions"><button type="submit" class="btn btn-sm">Criar grupo</button></div>
          </form>
        ` : ""}
        ${schoolClass.groups.map((group) => renderGroup(group, expandedGroups.has(group.id))).join("")
          || '<p class="muted">Nenhum grupo disponível.</p>'}
      </div>
    </details>
    ${deleteButton("turma", schoolClass.name, path)}
    </article>`;
  }

  function renderOrganization(organization, classes, expandedOrganizations, expandedClasses, expandedGroups) {
    const count = classes.length;
    const pending = isApplicant() ? [] : joinRequests.filter((request) => request.organizationId === organization.id);
    return `<article class="class-entry${organization.canDelete ? " class-entry-manageable" : ""}">
    <details class="card organization-panel" data-organization-id="${escapeHtml(organization.id)}"${expandedOrganizations.has(organization.id) ? " open" : ""}>
      <summary class="card-header class-summary organization-summary">
        <span class="class-chevron" aria-hidden="true"></span>
        <h2>${escapeHtml(organization.name)}</h2>
        ${pending.length ? `<span class="join-pending" title="${pending.length} pendências" aria-label="${pending.length} pedidos pendentes">${pending.length}</span>` : ""}
        <span class="organization-count">${count} ${count === 1 ? "turma" : "turmas"}</span>
      </summary>
      <div class="card-body organization-body">
        ${isAdminRole(role) ? `<details class="academic-action">
          <summary>Vincular professor</summary>
          <form data-class-path="/organizations/${encodeURIComponent(organization.id)}/teachers">
            <div class="field"><label>E-mail do professor <input class="input" name="email" type="email" maxlength="160" required></label></div>
            <div class="form-actions"><button type="submit" class="btn btn-sm">Vincular professor</button></div>
          </form>
        </details>` : ""}
        ${organization.canCreateClass ? studentsPanel(organization.students, "organization", organization.id, "Alunos da organização") : ""}
        ${organization.canCreateClass || role === "admin" ? invitationForm("organization", organization.id, "a organização") : ""}
        ${pending.length ? `<section>
          <h3>Pedidos de acesso</h3>
          ${pending.map((request) => `<div class="join-request">
            <div><strong>${escapeHtml(request.studentName)}</strong> · ${escapeHtml(request.studentEmail)}</div>
            <p>${escapeHtml(targetLabel(request))}</p>
            <button type="button" class="btn btn-sm btn-primary" data-request-id="${escapeHtml(request.id)}" data-decision="accepted">Aceitar</button>
            <button type="button" class="btn btn-sm" data-request-id="${escapeHtml(request.id)}" data-decision="rejected">Recusar</button>
          </div>`).join("")}
        </section>` : ""}
        ${organization.canCreateClass ? `<form data-class-path="/classes">
          <input type="hidden" name="organizationId" value="${escapeHtml(organization.id)}">
          <div class="field"><label>Nome da turma <input class="input" name="name" maxlength="120" required></label></div>
          <div class="form-actions"><button type="submit" class="btn btn-sm">Criar turma</button></div>
        </form>` : ""}
        ${classes.map((schoolClass) => renderClass(schoolClass, expandedClasses.has(schoolClass.id), expandedGroups)).join("")
          || '<p class="muted">Nenhuma turma disponível nesta organização.</p>'}
      </div>
    </details>
    ${organization.canDelete ? deleteButton("organização", organization.name, `/organizations/${encodeURIComponent(organization.id)}`) : ""}
    </article>`;
  }

  async function loadClasses({ organizationId, classId, groupId } = {}) {
    const [organizations, classes, requests] = await Promise.all([
      api("/organizations"), api("/classes"), api("/join-requests")
    ]);
    joinRequests = requests;
    window.dispatchEvent(new CustomEvent("synapsea:join-requests-changed", { detail: requests }));
    if (isApplicant()) renderRequestStatus();
    if (!organizations.length) {
      if (role === "user") container.innerHTML = "";
      else showEmptyState(container, role === "aluno" ? "Nenhuma turma vinculada à sua conta." : "Nenhuma organização disponível.");
      return;
    }
    const expandedOrganizations = new Set(
      Array.from(container.querySelectorAll(".organization-panel[open]"), (panel) => panel.dataset.organizationId)
    );
    const expandedClasses = new Set(
      Array.from(container.querySelectorAll(".class-panel[open]"), (panel) => panel.dataset.classId)
    );
    const expandedGroups = new Set(
      Array.from(container.querySelectorAll(".group-panel[open]"), (panel) => panel.dataset.groupId)
    );
    if (organizationId) expandedOrganizations.add(organizationId);
    if (classId) expandedClasses.add(classId);
    if (groupId) expandedGroups.add(groupId);
    const byOrganization = new Map(organizations.map((organization) => [organization.id, []]));
    for (const schoolClass of classes) byOrganization.get(schoolClass.organizationId)?.push(schoolClass);
    container.innerHTML = organizations.map((organization) => renderOrganization(
      organization, byOrganization.get(organization.id), expandedOrganizations, expandedClasses, expandedGroups
    )).join("");
  }

  function renderRequestStatus() {
    const invitations = joinRequests.filter((request) => request.isInvitation);
    const inbox = document.getElementById("invitation-inbox");
    inbox.classList.toggle("hidden", !invitations.length);
    document.getElementById("invitation-results").innerHTML = invitations.map((invitation) =>
      `<div class="join-request">
        <strong>${escapeHtml(targetLabel(invitation))}</strong>
        <p>Enviado por ${escapeHtml(invitation.invitedByName)} · ${requestStatus[invitation.status]}</p>
        ${invitation.status === "pending" ? `
          <button type="button" class="btn btn-sm btn-primary" data-invitation-id="${escapeHtml(invitation.id)}" data-decision="accepted">Aceitar</button>
          <button type="button" class="btn btn-sm" data-invitation-id="${escapeHtml(invitation.id)}" data-decision="rejected">Recusar</button>` : ""}
      </div>`
    ).join("");
    const requests = joinRequests.filter((request) => !request.isInvitation);
    const status = document.getElementById("join-request-status");
    status.innerHTML = requests.length ? `<ul>${requests.map((request) =>
      `<li>${escapeHtml(targetLabel(request))} · ${requestStatus[request.status]}</li>`
    ).join("")}</ul>` : "<p>Nenhum pedido enviado.</p>";
    document.querySelectorAll("[data-join-target]").forEach((button) => {
      const request = joinRequests.find((item) =>
        item.status === "pending" && (item.groupId || item.classId || item.organizationId) === button.dataset.joinTarget
      );
      const joined = button.dataset.joined === "true";
      button.disabled = joined || request?.status === "pending";
      button.textContent = joined ? "Vinculado" : request?.isInvitation ? "Convite recebido" : request ? "Pendente" : "Solicitar acesso";
    });
  }

  async function loadDirectory(search = "") {
    const results = document.getElementById("organization-results");
    results.textContent = "Buscando organizações…";
    const organizations = await api(`/join-requests/directory?search=${encodeURIComponent(search)}`);
    const requestButton = (scope, target) => `<button type="button" class="btn btn-sm"
      data-join-scope="${scope}" data-join-target="${escapeHtml(target.id)}" data-joined="${target.joined}">Solicitar acesso</button>`;
    results.innerHTML = organizations.length ? organizations.map((organization) => `<details class="join-directory-entry">
      <summary>${escapeHtml(organization.name)}</summary>
      <p>Organização ${requestButton("organization", organization)}</p>
      ${organization.classes.map((schoolClass) => `<details class="join-directory-entry">
        <summary>${escapeHtml(schoolClass.name)}</summary>
        <p>Turma ${requestButton("class", schoolClass)}</p>
        <ul>${schoolClass.groups.map((group) =>
          `<li>${escapeHtml(group.name)} ${requestButton("group", group)}</li>`
        ).join("")}</ul>
      </details>`).join("")}
    </details>`).join("") : "<p>Nenhuma organização encontrada.</p>";
    renderRequestStatus();
  }

  async function saveChanges(button, action) {
    button.disabled = true;
    try {
      const expanded = await action();
      await loadClasses(expanded);
      const invitation = button.form?.dataset.classPath === "/join-requests/invitations";
      showToast(expanded?.message || (invitation ? "Convite enviado. A pessoa pode aceitá-lo em Organizações." :
        button.dataset.deletePath ? "Item excluído." : "Alteração salva."));
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function showPcbCredential(result) {
    document.getElementById("pcb-credential-device").textContent = `ID da placa: ${result.id}`;
    document.getElementById("pcb-token").value = result.token;
    document.getElementById("pcb-credential").showModal();
  }

  async function connectNearby(button) {
    const form = button.closest("form[data-pcb-form]");
    button.disabled = true;
    let device;
    try {
      device = await window.SynapseaBluetooth.choose();
      const result = await api(form.dataset.classPath, "POST", { deviceId: device.id, kind: device.kind });
      try {
        await device.configure(result.token);
        showToast("PCB vinculada e configurada por Bluetooth.");
      } catch (_error) {
        showPcbCredential(result);
        showToast("PCB vinculada. Copie o token para configurar a placa manualmente.", "error");
      }
      await loadClasses();
    } catch (error) {
      const message = error.name === "NotFoundError"
        ? "Nenhuma PCB compatível foi selecionada. Você pode informar o ID da placa."
        : error.message;
      showToast(message, "error");
    } finally {
      device?.disconnect();
      button.disabled = false;
    }
  }

  let checkingApplicantRole = false;
  async function refreshApplicantRole() {
    if (document.hidden || !isApplicant() || checkingApplicantRole) return;
    checkingApplicantRole = true;
    try {
      const user = await api("/auth/me");
      if (user.role !== role) {
        saveSession(getToken(), user);
        window.location.reload();
      }
    } catch (_error) {
      // The page can retry on the next refresh.
    } finally {
      checkingApplicantRole = false;
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (!isAuthenticated()) return;
    showLoading("classes-content");
    try {
      role = (await api("/auth/me")).role;
      if (isAdminRole(role)) {
        if (role === "system_admin") {
          document.getElementById("create-organization-card").classList.remove("hidden");
        }
        users = await api("/auth/users");
      }
      const organizationId = new URLSearchParams(window.location.search).get("organization");
      await loadClasses({ organizationId });
      if (isApplicant()) {
        document.getElementById("organization-directory").classList.remove("hidden");
        await loadDirectory();
        document.addEventListener("visibilitychange", refreshApplicantRole);
        window.setInterval(refreshApplicantRole, 15000);
      }
      const anchor = window.location.hash.slice(1);
      if (["classes-content", "organization-directory", "invitation-inbox", "join-request-status"].includes(anchor)) {
        document.getElementById(anchor)?.scrollIntoView({ block: "start" });
      }
    } catch (error) { showEmptyState(container, "Não foi possível carregar as organizações e turmas."); }
  });

  document.addEventListener("submit", (event) => {
    const form = event.target.closest("form[data-class-path]");
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    saveChanges(button, async () => {
      const payload = Object.fromEntries(new FormData(form));
      const method = form.dataset.classMethod || "POST";
      const result = await api(form.dataset.classPath, method, payload);
      form.reset();
      if (method === "PATCH") return;
      if (form.matches("[data-pcb-form]")) showPcbCredential(result);
      if (form.dataset.classPath === "/organizations") return {
        organizationId: result.id,
        message: "Organização criada."
      };
      if (form.dataset.classPath === "/classes") return { organizationId: result.organizationId, classId: result.id };
      if (/^\/classes\/[^/]+\/groups$/.test(form.dataset.classPath)) return { classId: result.classId, groupId: result.id };
    });
  });

  container.addEventListener("submit", async (event) => {
    const form = event.target.closest("form[data-patient-search]");
    if (!form) return;
    event.preventDefault();
    const results = form.querySelector("[data-patient-results]");
    const search = form.elements.search.value.trim();
    if (!search) {
      results.textContent = "Informe o nome do paciente.";
      return;
    }
    results.textContent = "Buscando pacientes…";
    try {
      const matches = await api(`${form.dataset.patientSearch}?search=${encodeURIComponent(search)}`);
      results.innerHTML = matches.length ? `<ul>${matches.map((patient) => `<li>
        ${escapeHtml(patient.name)}
        <button class="btn btn-sm" type="button" data-add-patient="${escapeHtml(patient.id)}">Adicionar ao grupo</button>
      </li>`).join("")}</ul>` : "<p>Nenhum perfil disponível para adicionar. Cadastre um perfil em Pacientes ou confira os perfis já compartilhados no grupo.</p>";
    } catch (error) { results.textContent = error.message; }
  });

  document.getElementById("pcb-credential").addEventListener("close", () => {
    document.getElementById("pcb-token").value = "";
  });

  container.addEventListener("toggle", async (event) => {
    const panel = event.target;
    if (!panel.open || !panel.matches("[data-device-history]")) return;
    const target = panel.querySelector("div");
    const { deviceHistory, groupId, kind } = panel.dataset;
    const route = kind === "cardio" ? "vitals" : "temperature";
    target.textContent = "Carregando histórico…";
    try {
      const params = new URLSearchParams({ groupId, deviceId: deviceHistory, limit: "20" });
      const readings = await api(`/${route}/history?${params}`);
      target.innerHTML = readings.length ? `<ul>${readings.reverse().map((reading) =>
        `<li>${escapeHtml(formatDateTime(reading.timestamp))} · ${deviceReading(kind, reading)}</li>`
      ).join("")}</ul>` : "<p>Nenhuma leitura neste grupo.</p>";
    } catch (_error) { target.textContent = "Não foi possível carregar o histórico."; }
  }, true);

  container.addEventListener("click", (event) => {
    const removal = event.target.closest("[data-remove-student]");
    if (removal) {
      const { removeStudent: studentId, studentName, scope, targetId } = removal.dataset;
      const impact = scope === "group" ? "O acesso a este grupo será encerrado."
        : scope === "class" ? "O acesso à turma e aos grupos desta turma será encerrado."
          : "O acesso à organização, suas turmas e grupos será encerrado.";
      if (window.confirm(`Retirar “${studentName}” ${removalLabels[scope]}?\n\n${impact}\nA conta pessoal e as medições serão preservadas.`)) {
        saveChanges(removal, async () => {
          await SynapseaAPI.withdrawEnrollment({ studentId, scope, targetId });
        });
      }
      return;
    }
    const addPatient = event.target.closest("[data-add-patient]");
    if (addPatient) {
      const { patientSearch: path } = addPatient.form.dataset;
      saveChanges(addPatient, async () => {
        await api(path, "POST", { patientId: addPatient.dataset.addPatient });
      });
      return;
    }
    const findPcb = event.target.closest("[data-find-pcb]");
    if (findPcb) {
      connectNearby(findPcb);
      return;
    }
    const decision = event.target.closest("[data-request-id]");
    if (decision) {
      saveChanges(decision, async () => {
        await api(`/join-requests/${encodeURIComponent(decision.dataset.requestId)}`, "PATCH", {
          status: decision.dataset.decision
        });
      });
      return;
    }
    const deleteItem = event.target.closest("[data-delete-path]");
    if (deleteItem) {
      const { deletePath, deleteKind, deleteName } = deleteItem.dataset;
      const impacts = {
        organização: "Todas as turmas, grupos e vínculos desta organização serão removidos.",
        turma: "Os grupos da turma e os vínculos de acesso serão removidos.",
        grupo: "Os vínculos de alunos e os compartilhamentos desse grupo serão removidos."
      };
      const article = deleteKind === "grupo" ? "o" : "a";
      if (window.confirm(`Deseja realmente excluir ${article} ${deleteKind} “${deleteName}”?\n\n${impacts[deleteKind]}\nAs contas e medições serão preservadas.`)) {
        saveChanges(deleteItem, async () => { await api(deletePath, "DELETE"); });
      }
      return;
    }
    const button = event.target.closest("[data-remove-link]");
    if (button && window.confirm("Remover este vínculo? O acesso compartilhado correspondente será revogado.")) {
      saveChanges(button, async () => {
        await api(button.dataset.removeLink, "DELETE");
      });
    }
  });

  document.getElementById("invitation-results").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-invitation-id]");
    if (!button) return;
    for (const action of button.parentElement.querySelectorAll("button")) action.disabled = true;
    try {
      const result = await api(`/join-requests/${encodeURIComponent(button.dataset.invitationId)}`, "PATCH", {
        status: button.dataset.decision
      });
      if (result.role !== role) {
        const user = await api("/auth/me");
        saveSession(getToken(), user);
        window.location.reload();
        return;
      }
      await loadClasses();
      await loadDirectory(document.getElementById("organization-query").value);
      showToast(result.status === "accepted" ? "Convite aceito." : "Convite recusado.");
    } catch (error) {
      for (const action of button.parentElement.querySelectorAll("button")) action.disabled = false;
      showToast(error.message, "error");
    }
  });

  document.getElementById("organization-search").addEventListener("submit", async (event) => {
    event.preventDefault();
    try { await loadDirectory(document.getElementById("organization-query").value); }
    catch (error) { document.getElementById("organization-results").textContent = error.message; }
  });

  document.getElementById("organization-results").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-join-target]");
    if (!button) return;
    button.disabled = true;
    try {
      await api("/join-requests", "POST", { scope: button.dataset.joinScope, targetId: button.dataset.joinTarget });
      await loadClasses();
      showToast("Pedido enviado para aprovação.");
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  });
})();
