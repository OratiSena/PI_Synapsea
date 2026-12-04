(function () {
  "use strict";

  const content = document.getElementById("students-content");
  const search = document.getElementById("student-search");
  let students = [];
  let destinationsByOrganization = new Map();
  const sentInvitations = new Set();

  function normalize(text) {
    return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  }

  function collectStudents(organizations, classes) {
    const organizationsById = new Map(organizations.map((organization) => [organization.id, organization]));
    const rows = new Map();

    function add(student, organization, scope, targetId, name) {
      const key = `${student.id}:${organization.id}`;
      if (!rows.has(key)) {
        rows.set(key, {
          key, id: student.id, name: student.name, email: student.email, organization: organization.name,
          organizationId: organization.id,
          expiresAt: student.expiresAt, links: []
        });
      }
      const row = rows.get(key);
      row.email ||= student.email;
      if (!row.links.some((link) => link.scope === scope && link.targetId === targetId)) {
        row.links.push({ scope, targetId, name });
      }
    }

    for (const organization of organizations) {
      if (!organization.canCreateClass) continue;
      for (const student of organization.students || []) {
        add(student, organization, "organization", organization.id, organization.name);
      }
    }
    for (const schoolClass of classes) {
      const organization = organizationsById.get(schoolClass.organizationId);
      if (!organization) continue;
      for (const student of schoolClass.students || []) {
        add(student, organization, "class", schoolClass.id, schoolClass.name);
      }
      for (const group of schoolClass.groups || []) {
        for (const student of group.students || []) {
          add(student, organization, "class", schoolClass.id, schoolClass.name);
          add(student, organization, "group", group.id, `${schoolClass.name} · ${group.name}`);
        }
      }
    }

    return [...rows.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR") || a.organization.localeCompare(b.organization, "pt-BR"));
  }

  function linksFor(student, scope) {
    const names = student.links.filter((link) => link.scope === scope);
    return names.length ? `<ul class="student-links">${names.map(({ name }) => `<li>${escapeHtml(name)}</li>`).join("")}</ul>` : "—";
  }

  function availableDestinations(student) {
    return (destinationsByOrganization.get(student.organizationId) || []).filter(({ scope, targetId }) =>
      !student.links.some((link) => link.scope === scope && link.targetId === targetId));
  }

  function invitationKey(student, target) {
    return `${student.id}:${target.scope}:${target.targetId}`;
  }

  function invitationForm(student) {
    const destinations = availableDestinations(student);
    if (!student.email || !destinations.length) return "—";
    return `<form class="enrollment-removal" data-invite-student="${escapeHtml(student.key)}">
      <select class="select" aria-label="Turma ou grupo para ${escapeHtml(student.name)}" required>
        <option value="">Selecione turma ou grupo</option>
        ${destinations.map((target, index) => {
          const sent = sentInvitations.has(invitationKey(student, target));
          return `<option value="${index}"${sent ? " disabled" : ""}>${escapeHtml(target.name)}${sent ? " · Convite enviado" : ""}</option>`;
        }).join("")}
      </select>
      <button class="btn btn-sm btn-primary" type="submit">Enviar convite</button>
    </form>`;
  }

  function render() {
    const query = normalize(search.value.trim());
    const terms = query.split(/\s+/).filter(Boolean);
    const filtered = students.filter((student) =>
      [student.name, student.email, student.organization, ...student.links.map((link) => link.name)]
        .some((text) => text && terms.every((term) => normalize(text).includes(term))));
    if (!filtered.length) {
      showEmptyState(content, query ? "Nenhum aluno encontrado para essa busca." : "Nenhum aluno vinculado disponível.");
      return;
    }
    const scopeLabels = { organization: "Organização", class: "Turma", group: "Grupo" };
    content.innerHTML = `<div class="table-wrap"><table class="data-table" role="table" aria-label="Alunos vinculados">
      <thead role="rowgroup"><tr role="row"><th scope="col">Aluno</th><th scope="col">E-mail</th><th scope="col">Organização</th><th scope="col">Turmas</th><th scope="col">Grupos</th><th scope="col">Matrícula válida até</th><th scope="col">Enviar convite</th><th scope="col">Vínculos</th></tr></thead>
      <tbody role="rowgroup">${filtered.map((student) => `<tr role="row">
        <td role="cell"><strong>${escapeHtml(student.name)}</strong></td>
        <td role="cell" data-label="E-mail"><span class="student-email">${escapeHtml(student.email || "—")}</span></td>
        <td role="cell" data-label="Organização"><span>${escapeHtml(student.organization)}</span></td>
        <td role="cell" data-label="Turmas"><div>${linksFor(student, "class")}</div></td>
        <td role="cell" data-label="Grupos"><div>${linksFor(student, "group")}</div></td>
        <td role="cell" data-label="Matrícula até"><span>${student.expiresAt ? escapeHtml(formatDateTime(student.expiresAt)) : "—"}</span></td>
        <td role="cell" data-label="Convite">${invitationForm(student)}</td>
        <td role="cell"><form class="enrollment-removal" data-student-key="${escapeHtml(student.key)}">
          <select class="select" aria-label="Vínculo de ${escapeHtml(student.name)}" required>
            <option value="">Selecione o vínculo</option>
            ${student.links.map(({ scope, name }, index) =>
              `<option value="${index}">${scopeLabels[scope]} · ${escapeHtml(name)}</option>`).join("")}
          </select>
          <button class="btn btn-sm btn-danger" type="submit">Retirar vínculo</button>
        </form></td>
      </tr>`).join("")}</tbody>
    </table></div>`;
  }

  async function loadStudents() {
    try {
      const data = await Promise.all(["/api/organizations", "/api/classes"].map(async (path) => {
        const response = await authFetch(path);
        if (!response.ok) throw new Error("Não foi possível consultar os vínculos acadêmicos.");
        return (await response.json()).data;
      }));
      students = collectStudents(...data);
      destinationsByOrganization = new Map();
      for (const schoolClass of data[1]) {
        if (!destinationsByOrganization.has(schoolClass.organizationId)) {
          destinationsByOrganization.set(schoolClass.organizationId, []);
        }
        const destinations = destinationsByOrganization.get(schoolClass.organizationId);
        destinations.push({ scope: "class", targetId: schoolClass.id, name: `Turma · ${schoolClass.name}` });
        for (const group of schoolClass.groups || []) {
          destinations.push({ scope: "group", targetId: group.id, name: `${schoolClass.name} · ${group.name}` });
        }
      }
      render();
    } catch (_error) {
      showEmptyState(content, "Não foi possível carregar os alunos. Tente recarregar a página.");
    }
  }

  async function inviteStudent(form) {
    const student = students.find(({ key }) => key === form.dataset.inviteStudent);
    const select = form.querySelector("select");
    const target = student && select.value ? availableDestinations(student)[Number(select.value)] : null;
    if (!student?.email || !target) return;
    const key = invitationKey(student, target);
    if (sentInvitations.has(key)) return;
    const button = form.querySelector("button");
    button.disabled = select.disabled = true;
    try {
      const response = await authFetch("/api/join-requests/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: student.email, scope: target.scope, targetId: target.targetId })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Não foi possível enviar o convite.");
      sentInvitations.add(key);
      showToast("Convite enviado. O aluno pode aceitá-lo em Organizações.");
      render();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = select.disabled = false;
    }
  }

  window.addEventListener("synapsea:layout-ready", () => {
    if (getCurrentUser()?.role !== "professor") return;
    search.addEventListener("input", render);
    content.addEventListener("submit", async (event) => {
      const invitation = event.target.closest("[data-invite-student]");
      if (invitation) {
        event.preventDefault();
        await inviteStudent(invitation);
        return;
      }
      const form = event.target.closest("[data-student-key]");
      if (!form) return;
      event.preventDefault();
      const student = students.find(({ key }) => key === form.dataset.studentKey);
      const value = form.querySelector("select").value;
      const link = value ? student?.links[Number(value)] : null;
      if (!link) return;
      const impact = { organization: "da organização, incluindo suas turmas e grupos",
        class: "da turma e de seus grupos", group: "do grupo" }[link.scope];
      if (!window.confirm(`Retirar “${student.name}” de “${link.name}”? O acesso será encerrado ${impact}.`)) return;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await SynapseaAPI.withdrawEnrollment({ studentId: student.id, scope: link.scope, targetId: link.targetId });
        showToast("Vínculo retirado.");
        await loadStudents();
      } catch (error) {
        button.disabled = false;
        showToast(error.message, "error");
      }
    });
    showLoading(content);
    loadStudents();
  });
})();
