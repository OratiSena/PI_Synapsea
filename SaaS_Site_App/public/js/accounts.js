(function () {
  "use strict";
  let accounts = [];

  async function loadUsers() {
    if (!isAdmin()) return;
    const users = await getUsers(null);
    if (!Array.isArray(users)) {
      showEmptyState("users-content", "Não foi possível carregar as contas. Tente recarregar a página.");
      return;
    }
    accounts = users;
    const filter = document.getElementById("account-role-filter");
    const roles = getCurrentUser()?.role === "system_admin"
      ? ["system_admin", "admin", "professor", "aluno", "user"]
      : ["admin", "professor", "aluno"];
    const selectedRole = filter.value;
    filter.replaceChildren(new Option("Todos os cargos", ""),
      ...roles.map((role) => new Option(roleLabel(role), role)));
    filter.value = roles.includes(selectedRole) ? selectedRole : "";
    renderUsers();
  }

  function renderUsers() {
    const role = document.getElementById("account-role-filter").value;
    const users = role ? accounts.filter((user) => user.role === role) : accounts;
    const isSystemAdmin = getCurrentUser()?.role === "system_admin";
    const container = document.getElementById("users-content");
    if (!users.length) {
      showEmptyState(container, role ? "Nenhuma conta com este cargo." : "Nenhuma conta disponível.");
      return;
    }
    container.innerHTML = `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>Nome</th><th>Email</th><th>Permissão</th><th>Status</th><th>Matrícula</th></tr></thead>
      <tbody>${users.map((user) => `<tr>
        <td><strong>${escapeHtml(user.name)}</strong></td>
        <td>${escapeHtml(user.email)}</td>
        <td>${escapeHtml(roleLabel(user.role))}${isSystemAdmin && user.role === "admin"
          ? ` <span class="muted">· ${escapeHtml(user.adminOrganizationName || "Sem organização vinculada")}</span>` : ""}
          ${user.canPromote ? `
          <button type="button" class="btn btn-sm" data-promote-user-id="${escapeHtml(user.id)}"
                  data-promote-user-name="${escapeHtml(user.name)}">Tornar professor</button>` : ""}
        </td>
        <td><span class="badge badge-${user.emailVerificationRequired ? "warning" : getStatusColor(user.status)}">${user.emailVerificationRequired ? "E-mail pendente" : escapeHtml(getStatusLabel(user.status))}</span></td>
        <td>${removalControls(user)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`;
  }

  function removalControls(user) {
    const organizations = user.studentOrganizations || [];
    if (!organizations.length) return "—";
    const choices = organizations.map(({ id, name }) =>
      `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`
    ).join("");
    const all = getCurrentUser()?.role === "system_admin" && organizations.length > 1
      ? '<option value="all">Todas as organizações</option>' : "";
    return `<div class="enrollment-removal">
      <select class="select" aria-label="Organização de ${escapeHtml(user.name)}">${choices}${all}</select>
      <button type="button" class="btn btn-danger btn-sm" data-withdraw-id="${escapeHtml(user.id)}"
        data-student-name="${escapeHtml(user.name)}">Retirar matrícula</button>
    </div>`;
  }

  async function removeEnrollment(button) {
    const select = button.parentElement.querySelector("select");
    const target = select.value;
    const place = select.selectedOptions[0].textContent;
    const impact = target === "all" ? "todas as organizações" : `“${place}”`;
    if (!window.confirm(`Retirar a matrícula de “${button.dataset.studentName}” em ${impact}?\n\nO acesso acadêmico será encerrado. A conta pessoal e as medições serão preservadas.`)) return;
    button.disabled = true;
    try {
      await SynapseaAPI.withdrawEnrollment({
        studentId: button.dataset.withdrawId,
        scope: target === "all" ? "all" : "organization",
        targetId: target === "all" ? undefined : target
      });
      showToast("Matrícula retirada.");
      await loadUsers();
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  }

  window.addEventListener("synapsea:layout-ready", () => {
    if (!isAdmin()) return;
    document.getElementById("account-role-filter").addEventListener("change", renderUsers);
    document.getElementById("users-content")?.addEventListener("click", async (event) => {
      const removal = event.target.closest("[data-withdraw-id]");
      if (removal && isAdmin()) {
        await removeEnrollment(removal);
        return;
      }
      const button = event.target.closest("[data-promote-user-id]");
      if (!button || !isAdmin() || !window.confirm(`Tornar “${button.dataset.promoteUserName}” professor?`)) return;
      button.disabled = true;
      const updated = await updateUserRole(button.dataset.promoteUserId, "professor");
      if (updated) {
        showToast("Perfil atualizado para professor.");
        await loadUsers();
      } else {
        button.disabled = false;
        showToast("Não foi possível atualizar o perfil.", "error");
      }
    });
    showLoading("users-content");
    loadUsers();
  });
})();
