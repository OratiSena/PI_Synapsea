(function () {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const profileForm = byId("profile-form");
  const profileFields = byId("profile-fields");
  const fileInput = byId("profile-photo");
  const removePhoto = byId("profile-remove-photo");
  const preview = byId("profile-preview");
  const dialog = byId("account-deletion");
  let photoUrl = null;
  let avatarChange;

  function showMessage(id, message, error = false) {
    const element = byId(id);
    element.textContent = message;
    element.dataset.error = String(error);
  }

  async function accountRequest(path, method, body) {
    const response = await authFetch(`/api/auth/me${path}`, body ? {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    } : { method });
    const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Não foi possível concluir. Tente novamente.");
    return payload.data;
  }

  function paintPhoto(name) {
    preview.textContent = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    if (photoUrl) {
      const image = new Image();
      image.alt = "";
      image.src = photoUrl;
      preview.replaceChildren(image);
    }
    removePhoto.hidden = !photoUrl;
  }

  function replacePhoto(url) {
    if (photoUrl?.startsWith("blob:")) URL.revokeObjectURL(photoUrl);
    photoUrl = url;
    paintPhoto(byId("profile-name").value);
  }

  function refreshHeader(profile) {
    const { birthDate, phone, ...sessionUser } = profile;
    const token = getToken();
    if (!token) return;
    saveSession(token, sessionUser);
    window.dispatchEvent(new CustomEvent("synapsea:profile-updated", {
      detail: { user: sessionUser, photoUrl }
    }));
  }

  async function loadProfile() {
    if (!isAuthenticated()) return;
    try {
      const profile = await accountRequest("/profile", "GET");
      byId("profile-name").value = profile.name;
      byId("profile-role").textContent = roleLabel(profile.role);
      byId("profile-email").value = profile.email;
      byId("profile-birth").value = profile.birthDate || "";
      byId("profile-birth").max = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format();
      byId("profile-phone").value = profile.phone || "";
      if (profile.hasAvatar) photoUrl = await fetchAccountPhoto().catch(() => null);
      paintPhoto(profile.name);
      if (!photoUrl && profile.hasAvatar) removePhoto.hidden = false;
      refreshHeader(profile);
      profileFields.disabled = false;
    } catch (error) {
      showMessage("profile-message", error.message, true);
    }
  }

  async function preparePhoto(file) {
    if (file.size > 20 * 1024 * 1024) throw new Error("Escolha uma imagem de até 20 MB.");
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    } catch (_error) {
      throw new Error("Não foi possível abrir essa foto. Escolha uma imagem em JPG, PNG ou WebP.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    profileFields.disabled = true;
    showMessage("profile-message", "Preparando foto…");
    try {
      const url = await preparePhoto(file);
      avatarChange = url.split(",")[1];
      replacePhoto(url);
      showMessage("profile-message", "Foto selecionada. Clique em Salvar perfil para aplicar.");
    } catch (error) {
      fileInput.value = "";
      showMessage("profile-message", error.message, true);
    } finally {
      profileFields.disabled = false;
    }
  });

  removePhoto.addEventListener("click", () => {
    avatarChange = null;
    fileInput.value = "";
    replacePhoto(null);
    showMessage("profile-message", "Clique em Salvar perfil para remover a foto.");
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    profileFields.disabled = true;
    showMessage("profile-message", "");
    try {
      const profile = await accountRequest("/profile", "PATCH", {
        name: byId("profile-name").value,
        birthDate: byId("profile-birth").value || null,
        phone: byId("profile-phone").value,
        avatar: avatarChange
      });
      avatarChange = undefined;
      fileInput.value = "";
      byId("profile-name").value = profile.name;
      byId("profile-phone").value = profile.phone || "";
      paintPhoto(profile.name);
      refreshHeader(profile);
      showMessage("profile-message", "Perfil salvo.");
    } catch (error) {
      showMessage("profile-message", error.message, true);
    } finally {
      profileFields.disabled = false;
    }
  });

  byId("profile-password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = byId("new-password").value;
    if (password !== byId("confirm-password").value) {
      showMessage("password-message", "As novas senhas precisam ser iguais.", true);
      return;
    }
    event.submitter.disabled = true;
    showMessage("password-message", "");
    try {
      await accountRequest("/password", "PATCH", {
        currentPassword: byId("current-password").value, newPassword: password
      });
      endSession("../login.html?account=password");
    } catch (error) {
      showMessage("password-message", error.message, true);
      event.submitter.disabled = false;
    }
  });

  const deleteForm = byId("delete-account-form");
  const confirmDeletion = deleteForm.querySelector("[type=submit]");
  const cancelDeletion = byId("cancel-account-deletion");
  byId("open-account-deletion").addEventListener("click", () => {
    deleteForm.reset();
    showMessage("delete-message", "");
    dialog.showModal();
  });
  cancelDeletion.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (confirmDeletion.disabled) event.preventDefault();
  });
  deleteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    confirmDeletion.disabled = true;
    cancelDeletion.disabled = true;
    showMessage("delete-message", "");
    try {
      await accountRequest("", "DELETE", { currentPassword: byId("delete-password").value });
      endSession("../login.html?account=deleted");
    } catch (error) {
      showMessage("delete-message", error.message, true);
      confirmDeletion.disabled = false;
      cancelDeletion.disabled = false;
    }
  });

  window.addEventListener("synapsea:layout-ready", loadProfile, { once: true });
})();
