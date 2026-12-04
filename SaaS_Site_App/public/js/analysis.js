(function () {
  "use strict";

  const form = document.getElementById("analysis-form");
  const status = document.getElementById("analysis-status");
  const conversation = document.getElementById("analysis-conversation");
  const questionField = document.getElementById("analysis-question");
  const source = document.getElementById("analysis-source");
  const submit = document.getElementById("analysis-send");
  const clear = document.getElementById("analysis-clear");
  const thread = document.getElementById("analysis-thread");
  const intro = document.getElementById("analysis-intro");
  const suggestions = document.getElementById("analysis-suggestions");
  let history = [];
  let available = false;
  let busy = false;

  async function api(path, body) {
    const response = await authFetch(`/api/${path}`, body ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    } : {});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Não foi possível acessar a análise.");
    return payload.data;
  }

  function addMessage(label, message, kind) {
    const article = document.createElement("article");
    article.className = `analysis-message ${kind}`;
    const title = document.createElement("strong");
    const content = document.createElement("p");
    title.textContent = label;
    content.textContent = message;
    article.append(title, content);
    conversation.append(article);
    if (conversation.childElementCount > 24) conversation.firstElementChild.remove();
    updateWorkspace();
    article.scrollIntoView({ block: "nearest" });
    return article;
  }

  function updateWorkspace() {
    const hasConversation = conversation.childElementCount > 0;
    form.closest(".analysis-workspace").classList.toggle("has-conversation", hasConversation);
    thread.classList.toggle("hidden", !hasConversation);
    intro.classList.toggle("hidden", hasConversation);
    suggestions.classList.toggle("hidden", hasConversation);
  }

  function updateControls() {
    submit.disabled = !available || busy || !questionField.value.trim();
    questionField.readOnly = busy;
    source.disabled = busy;
    clear.disabled = busy;
  }

  function setStatus(message, tone = "") {
    status.dataset.tone = tone;
    status.textContent = message;
  }

  function clearConversation() {
    history = [];
    conversation.replaceChildren();
    updateWorkspace();
    if (available) setStatus("");
  }

  async function init() {
    if (!isAuthenticated()) return;
    try {
      const config = await api("analysis");
      if (!config.available) {
        setStatus("Serviço de IA ainda não conectado.", "unavailable");
        return;
      }
      available = true;
      setStatus("");
      updateControls();
      if (config.measurementsAvailable) {
        document.getElementById("analysis-source-field").classList.remove("hidden");
        try {
          const classes = await api("classes");
          for (const schoolClass of classes) {
            for (const group of schoolClass.groups) {
              const option = document.createElement("option");
              option.value = group.id;
              option.textContent = `${schoolClass.name} · ${group.name}`;
              source.append(option);
            }
          }
        } catch (_error) {
          setStatus("Não foi possível carregar os grupos.", "error");
        }
      }
    } catch (error) { setStatus(error.message, "error"); }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = questionField.value.trim();
    if (!question || !available || busy) return;
    busy = true;
    updateControls();
    const prompt = addMessage("Você", question, "user");
    setStatus("Aguardando a resposta…");
    try {
      const selection = source.value;
      const { answer } = await api("analysis", {
        question, history, includeMeasurements: Boolean(selection),
        ...(selection && selection !== "personal" ? { groupId: selection } : {})
      });
      history = [...history, { question, answer }].slice(-4);
      addMessage("Assistente", answer, "assistant");
      questionField.value = "";
      setStatus("");
    } catch (error) {
      prompt.remove();
      updateWorkspace();
      setStatus(error.message, "error");
    } finally {
      busy = false;
      updateControls();
      questionField.focus();
    }
  });

  questionField.addEventListener("input", updateControls);
  questionField.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || submit.disabled) return;
    event.preventDefault();
    form.requestSubmit();
  });
  suggestions.addEventListener("click", (event) => {
    const button = event.target.closest("[data-question]");
    if (!button) return;
    questionField.value = button.dataset.question;
    questionField.focus();
    updateControls();
  });
  source.addEventListener("change", clearConversation);
  clear.addEventListener("click", () => {
    questionField.value = "";
    clearConversation();
    updateControls();
    questionField.focus();
  });
  init();
})();
