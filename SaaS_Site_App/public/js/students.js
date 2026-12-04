(function () {
  "use strict";

  const content = document.getElementById("students-content");
  const search = document.getElementById("student-search");
  let students = [];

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
          key, id: student.id, name: student.name, organization: organization.name,
          expiresAt: student.expiresAt, links: []
        });
      }
      const row = rows.get(key);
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

  function render() {
    const query = normalize(search.value.trim());
    const filtered = students.filter((student) =>
      normalize([student.name, student.organization, ...student.links.map((link) => link.name)].join(" ")).includes(query));
    if (!filtered.length) {
      showEmptyState(content, query ? "Nenhum aluno encontrado para essa busca." : "Nenhum aluno vinculado disponível.");
      return;
    }
    const scopeLabels = { organization: "Organização", class: "Turma", group: "Grupo" };
    content.innerHTML = `<div class="table-wrap"><table class="data-table" role="table" aria-label="Alunos vinculados">
      <thead role="rowgroup"><tr role="row"><th scope="col">Aluno</th><th scope="col">Organização</th><th scope="col">Turmas</th><th scope="col">Grupos</th><th scope="col">Matrícula válida até</th><th scope="col">Vínculos</th></tr></thead>
      <tbody role="rowgroup">${filtered.map((student) => `<tr role="row">
        <td role="cell"><strong>${escapeHtml(student.name)}</strong></td>
        <td role="cell" data-label="Organização"><span>${escapeHtml(student.organization)}</span></td>
        <td role="cell" data-label="Turmas"><div>${linksFor(student, "class")}</div></td>
        <td role="cell" data-label="Grupos"><div>${linksFor(student, "group")}</div></td>
        <td role="cell" data-label="Matrícula até"><span>${student.expiresAt ? escapeHtml(formatDateTime(student.expiresAt)) : "—"}</span></td>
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
      render();
    } catch (_error) {
      showEmptyState(content, "Não foi possível carregar os alunos. Tente recarregar a página.");
    }
  }

  window.addEventListener("synapsea:layout-ready", () => {
    if (getCurrentUser()?.role !== "professor") return;
    search.addEventListener("input", render);
    content.addEventListener("submit", async (event) => {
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
