(function () {
  "use strict";
  let accounts = [];
  const accessPeriods = Array.from({ length: 12 }, (_, index) => {
    const months = index + 1;
    return `<option value="${months}">${months} ${months === 1 ? "mês" : "meses"}</option>`;
  }).join("");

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
      <thead><tr><th>Nome</th><th>Email</th><th>Permissão</th>${isSystemAdmin ? "<th>Prazo de acesso</th>" : ""}
        <th>Status</th><th>${isSystemAdmin ? "Matrícula ou vínculo" : "Matrícula"}</th></tr></thead>
      <tbody>${users.map((user) => `<tr>
        <td><strong>${escapeHtml(user.name)}</strong></td>
        <td>${escapeHtml(user.email)}</td>
        <td>${escapeHtml(roleLabel(user.role))}${isSystemAdmin && user.role === "admin"
          ? ` <span class="muted">· ${escapeHtml(user.adminOrganizationName || "Sem organização vinculada")}</span>` : ""}
          ${user.canPromote ? `
          <button type="button" class="btn btn-sm" data-promote-user-id="${escapeHtml(user.id)}"
                  data-promote-user-name="${escapeHtml(user.name)}">Tornar professor</button>` : ""}
        </td>
        ${isSystemAdmin ? `<td>${user.role === "user" ? accessControls(user) : "—"}</td>` : ""}
        <td><span class="badge badge-${user.emailVerificationRequired ? "warning" : getStatusColor(user.status)}">${user.emailVerificationRequired ? "E-mail pendente" : escapeHtml(getStatusLabel(user.status))}</span></td>
        <td>${removalControls(user)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`;
  }

  function accessControls(user) {
    const expiresAt = user.personalAccessExpiresAt;
    const description = expiresAt ? `${user.personalAccessExpired ? "Venceu em" : "Válido até"} ${formatDateTime(expiresAt)}`
      : "Prazo ainda não definido";
    return `<form class="account-access-period" data-access-user-id="${escapeHtml(user.id)}">
      <div class="account-access-actions">
        <select class="select" name="months" required aria-label="Prazo de acesso de ${escapeHtml(user.name)}">
          <option value="" selected disabled>Selecione</option>${accessPeriods}
        </select>
        <button class="btn btn-sm" type="submit">Salvar prazo</button>
      </div>
      <small class="${user.personalAccessExpired ? "badge badge-warning" : "muted"}" data-access-expiry>${escapeHtml(description)}</small>
    </form>`;
  }

  async function saveAccessPeriod(form) {
    const select = form.elements.months;
    const months = Number(select.value);
    const button = form.querySelector("button");
    const user = accounts.find((account) => account.id === form.dataset.accessUserId);
    if (!user || button.disabled || !Number.isInteger(months) || months < 1 || months > 12) return;
    button.disabled = true;
    select.disabled = true;
    try {
      const response = await authFetch(`/api/auth/users/${encodeURIComponent(user.id)}/access-period`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ months })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Não foi possível salvar o prazo.");
      user.personalAccessExpiresAt = payload.data.personalAccessExpiresAt;
      user.personalAccessExpired = false;
      const expiry = form.querySelector("[data-access-expiry]");
      expiry.className = "muted";
      expiry.textContent = `Válido até ${formatDateTime(user.personalAccessExpiresAt)}`;
      select.value = "";
      showToast("Prazo de acesso atualizado.");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
      select.disabled = false;
    }
  }

  function removalControls(user) {
    const isSystemAdmin = getCurrentUser()?.role === "system_admin";
    const staff = isSystemAdmin && ["professor", "admin"].includes(user.role);
    const organizations = (staff ? user.staffOrganizations : user.studentOrganizations) || [];
    if (!organizations.length && !staff) return "—";
    const choices = organizations.map(({ id, name }) =>
      `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`
    ).join("");
    const all = isSystemAdmin && organizations.length > 1
      ? '<option value="all">Todas as organizações</option>' : "";
    return `<div class="enrollment-removal">
      ${organizations.length ? `<select class="select" aria-label="Organização de ${escapeHtml(user.name)}">${choices}${all}</select>` : ""}
      <button type="button" class="btn btn-danger btn-sm" data-withdraw-id="${escapeHtml(user.id)}"
        ${staff ? "data-withdraw-staff" : ""} data-account-name="${escapeHtml(user.name)}">${staff
          ? (organizations.length ? "Retirar vínculo" : "Retirar cargo") : "Retirar matrícula"}</button>
    </div>`;
  }

  async function removeEnrollment(button) {
    const select = button.parentElement.querySelector("select");
    const target = select?.value || "all";
    const staff = button.hasAttribute("data-withdraw-staff");
    const name = button.dataset.accountName;
    const place = target === "all" ? "todas as organizações" : `“${select.selectedOptions[0].textContent}”`;
    const question = select ? `Retirar ${staff ? "o vínculo" : "a matrícula"} de “${name}” em ${place}?`
      : `Retirar o cargo acadêmico de “${name}”?`;
    if (!window.confirm(`${question}\n\nO acesso acadêmico nesse escopo será encerrado. A conta pessoal e as medições serão preservadas.`)) return;
    const scope = target === "all" ? "all" : "organization";
    const targetId = scope === "organization" ? target : undefined;
    button.disabled = true;
    try {
      if (staff) {
        const response = await authFetch("/api/enrollments/remove-staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: button.dataset.withdrawId, scope, targetId })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Não foi possível retirar o vínculo.");
        showToast(`Vínculo retirado. Perfil atual: ${roleLabel(payload.data.role)}.`);
      } else {
        await SynapseaAPI.withdrawEnrollment({ studentId: button.dataset.withdrawId, scope, targetId });
        showToast("Matrícula retirada.");
      }
      await loadUsers();
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  }

  window.addEventListener("synapsea:layout-ready", () => {
    if (!isAdmin()) return;
    document.getElementById("account-role-filter").addEventListener("change", renderUsers);
    document.getElementById("users-content")?.addEventListener("submit", (event) => {
      const form = event.target.closest("[data-access-user-id]");
      if (!form || getCurrentUser()?.role !== "system_admin") return;
      event.preventDefault();
      saveAccessPeriod(form);
    });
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
