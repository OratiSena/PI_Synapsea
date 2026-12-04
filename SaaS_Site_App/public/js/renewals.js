(function () {
  "use strict";

  const container = document.getElementById("renewal-requests");

  async function api(route = "", status) {
    const response = await authFetch(`/api/enrollments/renewals${route}`, status ? {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    } : {});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Não foi possível carregar as renovações.");
    return payload.data;
  }

  async function loadRenewals() {
    try {
      const rows = await api();
      if (!rows.length) {
        showEmptyState(container, "Nenhuma renovação pendente.");
        return;
      }
      container.innerHTML = rows.map((row) => `
        <article class="renewal-item" data-renewal-id="${escapeHtml(row.id)}">
          <div>
            <strong>${escapeHtml(row.studentName)}</strong>
            <p>${escapeHtml(row.studentEmail)} · ${escapeHtml(row.organizationName)}</p>
            <p>Vencimento atual em ${escapeHtml(formatDateTime(row.expiresAt))}</p>
          </div>
          <div class="renewal-actions">
            <button type="button" class="btn btn-primary btn-sm" data-renewal-decision="accepted">Aprovar</button>
            <button type="button" class="btn btn-danger btn-sm" data-renewal-decision="rejected">Recusar</button>
          </div>
        </article>`).join("");
    } catch (error) { showErrorState(container, error.message); }
  }

  container.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-renewal-decision]");
    if (!button) return;
    const row = button.closest("[data-renewal-id]");
    const buttons = row.querySelectorAll("button");
    buttons.forEach((action) => { action.disabled = true; });
    const status = button.dataset.renewalDecision;
    try {
      await api(`/${encodeURIComponent(row.dataset.renewalId)}`, status);
      showToast(status === "accepted" ? "Renovação aprovada." : "Renovação recusada.");
      await loadRenewals();
      window.dispatchEvent(new Event("synapsea:enrollments-changed"));
    } catch (error) {
      buttons.forEach((action) => { action.disabled = false; });
      showToast(error.message, "error");
    }
  });

  if (isAuthenticated()) {
    showLoading(container);
    loadRenewals();
  }
})();
