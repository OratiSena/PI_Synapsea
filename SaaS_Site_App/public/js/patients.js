(function () {
  "use strict";
  let patients = [];
  let accounts = [];

  function initials(name) {
    return String(name || "P").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  }

  function renderPatients() {
    const container = document.getElementById("patients-content");
    if (!patients.length) {
      showEmptyState(container, "Nenhum paciente carregado.");
      return;
    }
    container.innerHTML = `
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Nome do paciente</th><th>E-mail da conta responsável</th><th>Dispositivo</th><th>Última sessão</th><th>Status</th></tr></thead>
        <tbody>${patients.map((patient) => `
          <tr>
            <td><div class="patient-name"><span class="patient-avatar">${escapeHtml(initials(patient.name))}</span><strong>${escapeHtml(patient.name || "Sem nome")}</strong></div></td>
            <td>${escapeHtml(patient.userEmail || "Sem e-mail exibido")}</td>
            <td>${escapeHtml(patient.devices || "Não vinculado")}</td>
            <td>${escapeHtml(formatDateTime(patient.lastSession))}</td>
            <td><span class="badge badge-${getStatusColor(patient.status)}">${escapeHtml(getStatusLabel(patient.status))}</span></td>
          </tr>`).join("")}</tbody>
      </table></div>`;
  }

  function toggleModal(open) {
    document.getElementById("patient-modal")?.classList.toggle("open", open);
  }

  async function loadPatients() {
    const result = await getPatients();
    patients = Array.isArray(result) ? result : [];
    renderPatients();
  }

  async function loadSimulations() {
    const cases = await getPatientSimulations();
    if (!Array.isArray(cases) || !cases.length) return;
    document.getElementById("patient-simulation-cases").innerHTML = cases.map((item) => `
      <article class="patient-simulation-case">
        <header class="patient-simulation-header">
          <div><h3>${escapeHtml(item.name)}</h3>
            <p>${escapeHtml(item.age)} anos · ${escapeHtml(item.organizationName)}</p></div>
          <span class="badge badge-info">Simulação</span>
        </header>
        <h4>Observações</h4>
        <p>${escapeHtml(item.observations)}</p>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Tempo no cenário</th><th>Batimentos (bpm)</th><th>SpO₂ (%)</th><th>Temp. superficial máx. (°C)</th><th>Respiração (rpm)</th><th>Estresse</th></tr></thead>
          <tbody>${item.readings.map((reading) => `<tr>
            <td>${escapeHtml(reading.minute)} min</td>
            <td>${escapeHtml(reading.bpm)}</td>
            <td>${escapeHtml(reading.spo2)}</td>
            <td>${escapeHtml(reading.thermal?.maxTemp == null ? "—" : formatValue(reading.thermal.maxTemp, 1))}</td>
            <td>${escapeHtml(reading.respiration ?? "—")}</td>
            <td>${escapeHtml(reading.stressIndex ?? "—")}</td>
          </tr>`).join("")}</tbody>
        </table></div>
      </article>`).join("");
    document.getElementById("patient-simulations").classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!isAdmin()) {
      setText("patients-list-title", "Pacientes autorizados");
      setText("patients-scope-copy", "Dados disponíveis para sua conta e seus vínculos.");
    }
    showLoading("patients-content");
    loadPatients();
    loadSimulations();
    loadUsers();
    document.getElementById("patient-search")?.addEventListener("input", (event) => {
      const term = event.target.value.trim().toLowerCase();
      document.querySelectorAll("#patients-content tbody tr").forEach((row) => {
        row.classList.toggle("hidden", !row.textContent.toLowerCase().includes(term));
      });
    });
    document.getElementById("open-patient-modal")?.addEventListener("click", () => toggleModal(true));
    document.querySelectorAll("[data-close-patient-modal]").forEach((button) => button.addEventListener("click", () => toggleModal(false)));
    document.getElementById("patient-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      const payload = Object.fromEntries(new FormData(form));
      payload.age = safeNumber(payload.age);
      const created = await createPatient(payload);
      submit.disabled = false;
      if (!created) {
        showToast("Cadastro não enviado. A API está offline ou recusou os dados.", "error");
        return;
      }
      form.reset();
      toggleModal(false);
      showToast("Paciente cadastrado.");
      await loadPatients();
    });
  });
})();
