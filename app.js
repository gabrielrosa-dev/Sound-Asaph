"use strict";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const KEYS = {
  profile: "sound-asaph-profile-v2",
  local: "sound-asaph-local-songs",
  edits: "sound-asaph-song-edits",
  deleted: "sound-asaph-demo-deleted-songs",
  setlist: "sound-asaph-sunday-setlist",
  schedule: "sound-asaph-schedule",
  legacyShared: "sound-asaph-shared-repertoire-backup-v1",
  personal: "sound-asaph-personal-repertoire-v1:",
  googleSession: "sound-asaph-google-session-v1",
  googleCredential: "sound-asaph-google-credential-v1",
  keepGoogleSession: "sound-asaph-keep-google-session-v1",
  theme: "sound-asaph-stage-mode"
};
const INSTRUMENTS = ["Teclado", "Violão", "Guitarra", "Guitarra base", "Baixo", "Bateria", "Flauta"];
const VOCALS = ["Melodia", "Contralto", "Tenor"];
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const ENHARMONIC = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E", "E#": "F", "B#": "C" };
const CHORD = /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g;
const KEY = /^[A-G](?:#|b)?(?:m|min|maj|sus|dim|aug)?$/;
const apiUrl = (window.SOUND_ASAPH_CONFIG || {}).scheduleApiUrl || "";
const driveAudioEnabled = (window.SOUND_ASAPH_CONFIG || {}).driveAudioEnabled === true;
const googleClientId = (window.SOUND_ASAPH_CONFIG || {}).googleClientId || "";
const emptySchedule = () => ({ version: 0, morningEnabled: false, members: [], dates: [], availability: {}, availabilityBySession: {}, assignments: {}, occupations: {}, sharedSongs: {}, sharedSongTransposes: {}, songLinks: {}, periods: {}, repertoires: {}, dateDescriptions: {}, rehearsalTimes: {}, programDetails: {} });

let profile = readStored(KEYS.profile, null);
let localSongs = readStored(KEYS.local, []);
let edits = readStored(KEYS.edits, {});
let deleted = readStored(KEYS.deleted, []);
let setlist = readStored(KEYS.setlist, []);
let schedule = readStored(KEYS.schedule, emptySchedule());
let legacyShared = readStored(KEYS.legacyShared, null);
let personal = { version: 0, repertoires: {} };
let personalAvailable = false;
let personalBusy = false;
let personalReadId = 0;
let bundled = [];
let published = { songs: [], edits: {}, deleted: [] };
let songs = [];
let audioIndex = [];
let currentId = "";
let editorId = "";
let transpose = 0;
let fontSize = 17;
let presentFont = 22;
let presentIds = [];
let presentEntries = [];
let presentIndex = 0;
let catalogCategory = "all";
let catalogLoading = true;
let repertoireSession = "evening";
let repertoireReturnToSchedule = false;
let instrumentPriority = [];
let vocalPriority = [];
let timer = null;
let timerTarget = null;
let cultHighlightTimer = null;
let audioUrls = [];
const driveAudioIds = new Map();
let scheduleBusy = false;
let scheduleReadId = 0;
let schedulePlanningActor = "";
let votingScheduleActor = "";
let activeVotingPrompt = null;
let votingPromptUpgradeNotified = false;
const deferredVotingPrompts = new Set();
let scheduleTab = "dates";
let leaderUnlocked = !!(profile && profile.role !== "member" && readStored(leaderTokenKey(profile.id), ""));
let adminUsers = [];
let adminUsersLoaded = false;
let adminUsersLoading = null;
let showInactiveUsers = false;
let adminUsersMessage = "Os cadastros serão carregados automaticamente.";
let adminUserBeingEdited = null;
let reopenVotingMonth = "";
let pendingScheduleSuggestion = null;
const expandedScheduleDates = new Set();
const openScheduleEditors = new Set();
let scheduleSupportsRepertoires = !apiUrl;
let scheduleSupportsDescriptions = !apiUrl;
let scheduleSupportsPlanning = !apiUrl;
let scheduleSupportsSharedKeys = !apiUrl;
let scheduleSupportsPersonalSync = !apiUrl;
let scheduleSupportsMorningPolicy = !apiUrl;
let toastTimer;
let googleCredentialExpiresAt = 0;
let googleCredential = restoreGoogleCredential(profile);
let googleLoginBusy = false;
let pendingGoogleRegistration = false;
let pendingProfilePhoto = null;
let profilePhotoLoading = false;
let profilePhotoReadId = 0;

function readStored(key, fallback) {
  try {
    const temporary = (key === KEYS.profile || key.startsWith("sound-asaph-leader-session:")) &&
      localStorage.getItem(KEYS.keepGoogleSession) === "false";
    const value = (temporary ? sessionStorage : localStorage).getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch (error) {
    console.error(`Não foi possível ler ${key}.`, error);
    return fallback;
  }
}

function persist(key, value) {
  try {
    const temporary = (key === KEYS.profile || key.startsWith("sound-asaph-leader-session:")) &&
      localStorage.getItem(KEYS.keepGoogleSession) === "false";
    (temporary ? sessionStorage : localStorage).setItem(key, JSON.stringify(value));
    if (temporary) localStorage.removeItem(key);
  } catch (error) {
    console.error(`Não foi possível salvar ${key}.`, error);
    throw new Error("Não foi possível salvar neste aparelho. Verifique o espaço disponível.");
  }
}

function notify(message, type = "info") {
  const toast = $("#toast");
  toast.textContent = message;
  toast.dataset.type = type;
  toast.hidden = false;
  clearTimeout(toastTimer);
  if (type !== "loading") toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
}

function validProfile(value) {
  return value && typeof value.id === "string" && typeof value.name === "string" && value.name.trim() &&
    value.name.trim().length <= 80 && !/[\u0000-\u001f\u007f]/.test(value.name) &&
    ["member", "admin", "subleader"].includes(value.role) && Array.isArray(value.instruments) &&
    value.instruments.every(item => INSTRUMENTS.includes(item)) &&
    Array.isArray(value.vocals) && value.vocals.every(item => VOCALS.includes(item)) &&
    (value.email === undefined || (typeof value.email === "string" && (!value.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)))) &&
    (value.photo === undefined || validProfilePhoto(value.photo)) &&
    (value.role === "member" || value.instruments.length > 0 || value.vocals.length > 0);
}

function validProfilePhoto(value) {
  return typeof value === "string" && (value === "" ||
    (value.length <= 16000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)));
}

function restoreGoogleCredential(currentProfile) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEYS.googleCredential) || "null");
    if (saved && currentProfile && saved.apiUrl === apiUrl && saved.profileId === currentProfile.id &&
        saved.email === currentProfile.email?.toLowerCase() && typeof saved.token === "string" &&
        Number.isFinite(saved.expiresAt) && saved.expiresAt * 1000 > Date.now() + 30000) {
      googleCredentialExpiresAt = saved.expiresAt;
      return saved.token;
    }
    sessionStorage.removeItem(KEYS.googleCredential);
  } catch (error) {
    console.error("Não foi possível restaurar a confirmação Google nesta aba.", error);
  }
  return "";
}

function rememberGoogleCredential(account, email, expiresAt) {
  googleCredentialExpiresAt = Number.isFinite(expiresAt) ? expiresAt : 0;
  try {
    if (!account?.profile?.id || !Number.isFinite(expiresAt) || expiresAt * 1000 <= Date.now() + 30000) {
      sessionStorage.removeItem(KEYS.googleCredential);
      return;
    }
    sessionStorage.setItem(KEYS.googleCredential, JSON.stringify({
      token: googleCredential, expiresAt, email: email.toLowerCase(), profileId: account.profile.id, apiUrl
    }));
  } catch (error) {
    console.error("Não foi possível manter a confirmação Google nesta aba.", error);
    notify("Conta confirmada, mas será necessário confirmá-la novamente após atualizar a página.", "warning");
  }
}

function profileInitials(name) {
  return (name || "").split(/[.\s]+/).filter(Boolean).slice(0, 2).map(part => part[0].toLocaleUpperCase("pt-BR")).join("") || "?";
}

function renderProfileAvatar(container, name, photo) {
  container.replaceChildren();
  if (photo) {
    const image = element("img");
    image.alt = "";
    image.src = photo;
    container.append(image);
  } else container.textContent = profileInitials(name);
}

function resetProfilePhotoEditor(value) {
  profilePhotoReadId++;
  profilePhotoLoading = false;
  pendingProfilePhoto = null;
  $("#profile-photo").value = "";
  renderProfileAvatar($("#profile-photo-preview"), value?.name, value?.photo);
}

async function prepareProfilePhoto(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Escolha uma imagem JPEG, PNG ou WebP de até 10 MB.");
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Este navegador não consegue preparar a foto.");
    const side = Math.min(image.width, image.height);
    if (!side) throw new Error("A imagem escolhida é inválida.");
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 128, 128);
    let photo = canvas.toDataURL("image/jpeg", 0.7);
    if (photo.length > 16000) photo = canvas.toDataURL("image/jpeg", 0.4);
    if (!validProfilePhoto(photo)) throw new Error("Não foi possível reduzir a foto. Escolha outra imagem.");
    return photo;
  } finally { image.close(); }
}

$("#profile-photo").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  const readId = ++profilePhotoReadId;
  profilePhotoLoading = true;
  $("#profile-error").textContent = "";
  try {
    const photo = await prepareProfilePhoto(file);
    if (readId !== profilePhotoReadId) return;
    pendingProfilePhoto = photo;
    renderProfileAvatar($("#profile-photo-preview"), $("#profile-name").value, photo);
  } catch (error) {
    if (readId !== profilePhotoReadId) return;
    $("#profile-error").textContent = `Não foi possível carregar a foto: ${error.message}`;
    event.target.value = "";
  } finally {
    if (readId === profilePhotoReadId) profilePhotoLoading = false;
  }
});
$("#remove-profile-photo").addEventListener("click", () => {
  profilePhotoReadId++;
  profilePhotoLoading = false;
  pendingProfilePhoto = "";
  $("#profile-photo").value = "";
  renderProfileAvatar($("#profile-photo-preview"), $("#profile-name").value, "");
});

function validRegistrationName(name) {
  const value = typeof name === "string" ? name.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  return value.length <= 80 && /^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*\.[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*$/u.test(value);
}

if (profile && !Array.isArray(profile.vocals) && (profile.vocal === "" || VOCALS.includes(profile.vocal))) {
  profile = { ...profile, vocals: profile.vocal ? [profile.vocal] : [] };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, handler) {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", handler);
  return node;
}

function showPage(name) {
  stopScroll();
  if (name !== "repertoire") repertoireReturnToSchedule = false;
  $("#catalogo").hidden = name !== "catalog";
  $("#song-view").hidden = name !== "song";
  $("#schedule-view").hidden = name !== "schedule";
  $("#repertoire-view").hidden = name !== "repertoire";
  $("#repertoire-back-schedule").hidden = name !== "repertoire" || !repertoireReturnToSchedule;
  $("#nav-catalog").classList.toggle("active", name === "catalog" || name === "song");
  $("#nav-repertoire").classList.toggle("active", name === "repertoire");
  $("#nav-schedule").classList.toggle("active", name === "schedule");
  window.scrollTo(0, 0);
}

function openProfile() {
  if (validProfile(profile)) {
    renderProfileAvatar($("#account-photo"), profile.name, profile.photo);
    $("#account-dialog-name").textContent = profile.name;
    $("#account-dialog-email").textContent = profile.email || "E-mail não informado";
    $("#account-dialog-role").textContent = profile.role === "admin" ? "Líder" : profile.role === "subleader" ? "Sublíder" : "Membro";
    if (!$("#account-dialog").open) $("#account-dialog").showModal();
    return;
  }
  const existing = validProfile(profile) ? profile : null;
  $("#profile-name").value = existing?.name || "";
  $("#profile-email").value = existing?.email || "";
  resetProfilePhotoEditor(existing);
  $("#profile-google-photo").checked = false;
  $("#profile-google-photo-option").hidden = !existing;
  $("#profile-role").value = existing?.role || "member";
  $("#profile-role").value = existing?.role === "admin" ? "admin" : "member";
  $("#profile-role-field").hidden = true;
  $("#profile-role").dataset.changed = "";
  $("#switch-account").hidden = !existing;
  $("#profile-create-new-label").hidden = !existing;
  $("#profile-create-new").checked = false;
  instrumentPriority = [...(existing?.instruments || [])];
  vocalPriority = [...(existing?.vocals || [])];
  $$("[name=instrument]").forEach(input => { input.checked = !!existing?.instruments.includes(input.value); });
  $$("[name=vocal]").forEach(input => { input.checked = !!existing?.vocals.includes(input.value); });
  renderPriorities();
  $("#cancel-profile").hidden = !existing;
  $("#profile-error").textContent = "";
  if (!$("#profile-dialog").open) $("#profile-dialog").showModal();
  setTimeout(initGoogleSignIn, 100);
}

function openProfileEditor() {
  if (!validProfile(profile)) {
    openProfile();
    return;
  }
  $("#profile-name").value = profile.name;
  $("#profile-email").value = profile.email || "";
  resetProfilePhotoEditor(profile);
  $("#profile-google-photo").checked = false;
  $("#profile-google-photo-option").hidden = false;
  $("#profile-email").readOnly = false;
  $("#profile-role").value = profile.role === "admin" ? "admin" : "member";
  $("#profile-role-field").hidden = true;
  $("#profile-role").dataset.changed = "";
  $("#switch-account").hidden = false;
  $("#profile-create-new-label").hidden = true;
  $("#switch-account").hidden = true;
  instrumentPriority = [...profile.instruments];
  vocalPriority = [...profile.vocals];
  $$("[name=instrument]").forEach(input => { input.checked = profile.instruments.includes(input.value); });
  $$("[name=vocal]").forEach(input => { input.checked = profile.vocals.includes(input.value); });
  renderPriorities();
  $("#cancel-profile").hidden = false;
  $("#profile-error").textContent = "";
  if (!$("#profile-dialog").open) $("#profile-dialog").showModal();
  setTimeout(initGoogleSignIn, 100);
}

function persistGoogleSession(profileValue, email) {
  const keep = $("#keep-google-login")?.checked !== false;
  persist(KEYS.keepGoogleSession, keep);
  if (keep) persist(KEYS.googleSession, { email: String(email || "").toLowerCase(), profileId: profileValue?.id || "", name: profileValue?.name || "" });
  else {
    try { localStorage.removeItem(KEYS.googleSession); } catch (error) { console.error("Não foi possível limpar a sessão Google.", error); }
  }
}

function clearGoogleSession() {
  try {
    if (profile && profile.role !== "member") {
      localStorage.removeItem(leaderTokenKey(profile.id));
      sessionStorage.removeItem(leaderTokenKey(profile.id));
    }
    localStorage.removeItem(KEYS.googleSession);
    localStorage.removeItem(KEYS.keepGoogleSession);
    localStorage.removeItem(KEYS.profile);
    sessionStorage.removeItem(KEYS.profile);
    sessionStorage.removeItem(KEYS.googleCredential);
  } catch (error) { console.error("Não foi possível limpar o acesso salvo.", error); }
  if (typeof google === "object" && google.accounts?.id?.disableAutoSelect) google.accounts.id.disableAutoSelect();
  profile = null;
  leaderUnlocked = false;
  googleCredential = "";
  googleCredentialExpiresAt = 0;
  pendingGoogleRegistration = false;
  personal = { version: 0, repertoires: {} };
  personalAvailable = false;
  applyProfile();
  if (!$("#google-login-dialog").open) $("#google-login-dialog").showModal();
}

async function importLeadershipGooglePhoto(verified) {
  if (!verified.needsPhotoImport) return verified;
  const credentials = await leaderCredentials(verified.account.profile);
  const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "googleLogin", idToken: googleCredential, leaderToken: credentials.leaderToken }) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  if (result.account?.profile?.id !== verified.account.profile.id ||
      result.account.profile.role !== verified.account.profile.role || result.email !== verified.email || result.needsPhotoImport ||
      !validProfile(result.account.profile) || !validPersonal(result.account, result.account.profile.name)) {
    throw new Error("Não foi possível confirmar a foto do perfil de liderança.");
  }
  return result;
}

async function importSelectedGooglePhoto(verified) {
  const credentials = verified.account.profile.role === "member" ? {} : await leaderCredentials(verified.account.profile);
  const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "googlePhotoImport", idToken: googleCredential,
      profileId: verified.account.profile.id, leaderToken: credentials.leaderToken }) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  if (result.email !== verified.email || result.account?.profile?.id !== verified.account.profile.id ||
      result.account.profile.role !== verified.account.profile.role || !validProfile(result.account.profile) ||
      !validPersonal(result.account, result.account.profile.name) ||
      (!result.photoWarning && !result.account.profile.photo)) throw new Error("Não foi possível confirmar a foto do perfil.");
  return result;
}

function initGoogleSignIn() {
  if (!googleClientId) return;
  const containers = ["#google-signin-button", "#google-login-button"];
  if (typeof google !== "object" || !google.accounts?.id) return;
  google.accounts.id.initialize({
    client_id: googleClientId,
    callback: async response => {
      if (googleLoginBusy) return;
      googleLoginBusy = true;
      try {
        $("#google-login-error").textContent = "";
        googleCredential = response.credential;
        if (apiUrl) {
          const capabilitiesUrl = new URL(apiUrl);
          capabilitiesUrl.searchParams.set("action", "capabilities");
          const capabilitiesResponse = await fetchPersonal(capabilitiesUrl.href, { cache: "no-store" });
          if (!capabilitiesResponse.ok) throw new Error(`O serviço respondeu ${capabilitiesResponse.status}.`);
          const capabilities = await capabilitiesResponse.json();
          if (capabilities.error) throw new Error(capabilities.error);
          if (capabilities.googleRegistration !== true) throw new Error("Atualize e reimplante o Apps Script para usar o login.");
          const wantsGooglePhoto = $("#profile-dialog").open && validProfile(profile) && $("#profile-google-photo").checked;
          if (wantsGooglePhoto && capabilities.googlePhotoImport !== true) throw new Error("Atualize e reimplante o Apps Script para buscar novamente a foto do Google.");
          const result = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "googleLogin", idToken: googleCredential }) });
          if (!result.ok) throw new Error(`O serviço respondeu ${result.status}.`);
          let verified = await result.json();
          if (verified.error) throw new Error(verified.error);
          if (typeof verified.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verified.email)) throw new Error("O serviço não confirmou o e-mail.");
          if ($("#profile-dialog").open && validProfile(profile)) {
            if (verified.account?.profile?.id !== profile.id) {
              throw new Error("Esta conta Google não corresponde ao perfil aberto. Para trocar de conta, saia do perfil primeiro.");
            }
            if (!validProfile(verified.account.profile) || !validPersonal(verified.account, verified.account.profile.name) ||
                verified.account.profile.email?.toLowerCase() !== verified.email.toLowerCase()) {
              throw new Error("Cadastro inválido. Peça à liderança para revisá-lo.");
            }
            verified = wantsGooglePhoto ? await importSelectedGooglePhoto(verified) : await importLeadershipGooglePhoto(verified);
            rememberGoogleCredential(verified.account, verified.email, verified.expiresAt);
            profile = { ...profile, email: verified.email, photo: verified.account.profile.photo,
              photoRemoved: verified.account.profile.photoRemoved === true };
            persist(KEYS.profile, profile);
            if (wantsGooglePhoto && !verified.photoWarning) {
              profilePhotoReadId++;
              profilePhotoLoading = false;
              pendingProfilePhoto = null;
              $("#profile-photo").value = "";
              $("#profile-google-photo").checked = false;
            }
            if (pendingProfilePhoto === null) renderProfileAvatar($("#profile-photo-preview"), profile.name, profile.photo);
            applyProfile();
            $("#profile-email").value = verified.email;
            $("#profile-error").textContent = "";
            notify(verified.photoWarning || (wantsGooglePhoto ? "Foto do Google atualizada." : "Conta Google confirmada. Salve as alterações do perfil."), verified.photoWarning ? "warning" : "success");
            return;
          }
          persist(KEYS.keepGoogleSession, $("#keep-google-login")?.checked !== false);
          if (!verified.account?.profile) {
            pendingGoogleRegistration = true;
            const parts = typeof verified.name === "string" ? verified.name.trim().split(/\s+/).filter(Boolean) : [];
            $("#profile-name").value = parts.length >= 2 ? `${parts[0]}.${parts[parts.length - 1]}` : "";
            $("#profile-email").value = verified.email;
            $("#profile-email").readOnly = true;
            resetProfilePhotoEditor(null);
            $("#profile-google-photo").checked = false;
            $("#profile-google-photo-option").hidden = true;
            $("#profile-error").textContent = "";
            $("#profile-role-field").hidden = true;
            $("#switch-account").hidden = true;
            $("#profile-create-new-label").hidden = true;
            $("#cancel-profile").hidden = false;
            instrumentPriority = [];
            vocalPriority = [];
            $$("[name=instrument], [name=vocal]").forEach(input => { input.checked = false; });
            renderPriorities();
            if ($("#google-login-dialog").open) $("#google-login-dialog").close();
            if (!$("#profile-dialog").open) $("#profile-dialog").showModal();
            notify("E-mail confirmado. Complete seu cadastro.");
          } else {
            if (!validProfile(verified.account.profile) ||
                !validPersonal(verified.account, verified.account.profile.name) ||
                verified.account.profile.email?.toLowerCase() !== verified.email.toLowerCase()) {
              throw new Error("Cadastro inválido. Peça à liderança para revisá-lo.");
            }
            if (verified.account.profile.role !== "member") await leaderCredentials(verified.account.profile);
            verified = await importLeadershipGooglePhoto(verified);
            await activatePersonalAccount(verified.account);
            persistGoogleSession(verified.account.profile, verified.email);
            rememberGoogleCredential(verified.account, verified.email, verified.expiresAt);
            pendingGoogleRegistration = false;
            if ($("#profile-dialog").open) $("#profile-dialog").close();
            if ($("#google-login-dialog").open) $("#google-login-dialog").close();
            notify(verified.photoWarning || "Login Google confirmado.", verified.photoWarning ? "warning" : "success");
          }
        } else {
          throw new Error("Configure o Apps Script para acessar com o Google.");
        }
      } catch (error) {
        googleCredential = "";
        googleCredentialExpiresAt = 0;
        try { sessionStorage.removeItem(KEYS.googleCredential); } catch (storageError) { console.error("Não foi possível limpar a confirmação Google.", storageError); }
        if ($("#profile-dialog").open) $("#profile-error").textContent = error.message;
        else $("#google-login-error").textContent = error.message;
        notify(`Não foi possível conectar o Google: ${error.message}`, "error");
      } finally {
        googleLoginBusy = false;
      }
    }
  });
  containers.forEach(selector => {
    const container = $(selector);
    if (container) {
      container.replaceChildren();
      google.accounts.id.renderButton(container, { theme: "outline", size: "large", width: 280, text: "continue_with", locale: "pt-BR" });
    }
  });
}

function renderPriorities() {
  for (const [name, order] of [["instrument", instrumentPriority], ["vocal", vocalPriority]]) {
    const container = $(`#${name}-priority`);
    container.replaceChildren();
    if (order.length < 2) continue;
    container.append(element("p", "hint", "Prioridade: a primeira função é a preferida."));
    order.forEach((value, index) => {
      const row = element("div", "priority-row");
      const up = button("↑", "subtle", () => { [order[index - 1], order[index]] = [order[index], order[index - 1]]; renderPriorities(); });
      const down = button("↓", "subtle", () => { [order[index], order[index + 1]] = [order[index + 1], order[index]]; renderPriorities(); });
      up.disabled = index === 0; down.disabled = index === order.length - 1;
      up.setAttribute("aria-label", `Subir ${value}`); down.setAttribute("aria-label", `Descer ${value}`);
      row.append(element("span", "", `${index + 1}. ${value}`), up, down);
      container.append(row);
    });
  }
}
$$("[name=instrument], [name=vocal]").forEach(input => input.addEventListener("change", () => {
  const order = input.name === "instrument" ? instrumentPriority : vocalPriority;
  if (input.checked) order.push(input.value);
  else order.splice(order.indexOf(input.value), 1);
  renderPriorities();
}));

function applyProfile() {
  $("#app").hidden = !validProfile(profile);
  $$(".admin-only").forEach(node => { node.hidden = !isManager(); });
  setScheduleTab(scheduleTab);
  const control = $("#profile-button");
  control.textContent = profile?.name ? `⚙ ${profile.name}` : "⚙ Meu perfil";
  if (profile?.photo) {
    const image = element("img", "profile-button-photo");
    image.alt = "";
    image.src = profile.photo;
    control.prepend(image);
  }
}
function isManager() { return ["admin", "subleader"].includes(profile?.role) && leaderUnlocked; }
function setScheduleTab(tab) {
  scheduleTab = isManager() && ["planning", "team"].includes(tab) ? tab : "dates";
  for (const name of ["planning", "dates", "team"]) {
    const active = name === scheduleTab;
    $(`#schedule-panel-${name}`).hidden = !active;
    const control = $(`#schedule-tab-${name}`);
    control.classList.toggle("active", active);
    control.setAttribute("aria-pressed", String(active));
  }
}
function leaderTokenKey(id) { return `sound-asaph-leader-session:${apiUrl}:${id}`; }
async function ensureLeadershipConfigured() {
  if (!apiUrl) throw new Error("Configure o Apps Script para administrar a equipe.");
  const url = new URL(apiUrl);
  url.searchParams.set("action", "capabilities");
  const response = await fetchPersonal(url.href, { cache: "no-store" });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  if (result.uniqueLeader !== true) throw new Error("Configure LEADER_NAME e reimplante o Apps Script antes de administrar a equipe.");
  if (result.multipleLeaders !== true) throw new Error("Atualize e reimplante o Apps Script para usar os novos cargos.");
}
async function leaderCredentials(accountProfile = profile, suppliedPassword = "") {
  await ensureLeadershipConfigured();
  if (accountProfile?.role === "member") return { actor: accountProfile.name };
  const key = leaderTokenKey(accountProfile.id);
  let token = readStored(key, "");
  if (!token) {
    const password = suppliedPassword || prompt("Senha administrativa:") || "";
    if (!password) throw new Error("Informe a senha para acessar o perfil de liderança.");
    const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "leaderLogin", name: accountProfile.name, password }) });
    if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    if (typeof result.token !== "string" || !result.token) throw new Error("Resposta inválida ao autenticar o líder.");
    token = result.token;
    persist(key, token);
  }
  if (profile?.id === accountProfile.id) leaderUnlocked = true;
  return { actor: accountProfile.name, leaderToken: token };
}
function clearLeaderSession(accountProfile = profile) {
  if (accountProfile && accountProfile.role !== "member") {
    localStorage.removeItem(leaderTokenKey(accountProfile.id));
    sessionStorage.removeItem(leaderTokenKey(accountProfile.id));
    leaderUnlocked = false;
    applyProfile();
    setTimeout(initGoogleSignIn, 500);
  }
}

async function activatePersonalAccount(account) {
  const next = account.profile;
  const changed = !validProfile(profile) || profile.id !== next.id ||
    personalName(profile.name) !== personalName(next.name) || profile.role !== next.role;
  if (changed) {
    scheduleReadId++;
    schedulePlanningActor = "";
    adminUsers = [];
    adminUsersLoaded = false;
    adminUsersMessage = "Os cadastros serão carregados automaticamente.";
    expandedScheduleDates.clear();
    openScheduleEditors.clear();
  }
  persist(personalKey(next.name), account);
  persist(KEYS.profile, next);
  profile = next;
  leaderUnlocked = !!(next.role !== "member" && readStored(leaderTokenKey(next.id), ""));
  personal = account;
  personalAvailable = true;
  applyProfile();
  personalStatus(apiUrl ? "Repertório sincronizado por nome. Os dados podem ser consultados por outras pessoas." :
    "Repertório pessoal somente neste aparelho. Configure o Apps Script para sincronizar. O nome não tem senha.");
  if (!$("#repertoire-view").hidden) renderSetlist();
  if (changed) {
    renderSchedule();
    await loadSchedule();
  }
  if (!$("#schedule-view").hidden) {
    const registered = await registerMember();
    if (isManager()) await loadAdminUsers();
    return registered;
  }
  return true;
}

$("#profile-role").addEventListener("change", () => { $("#profile-role").dataset.changed = "true"; });
$("#profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (personalBusy) { $("#profile-error").textContent = "Aguarde a operação do repertório terminar."; return; }
  if (profilePhotoLoading) { $("#profile-error").textContent = "Aguarde o processamento da foto."; return; }
  const name = $("#profile-name").value.trim();
  const emailNode = $("#profile-email");
  const email = emailNode?.value?.trim().toLowerCase() || "";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    $("#profile-error").textContent = "Informe um e-mail válido.";
    return;
  }
  const sameExistingName = validProfile(profile) && personalName(profile.name) === personalName(name);
  if ((!validRegistrationName(name) && !sameExistingName) || /[\u0000-\u001f\u007f]/.test(name)) {
    $("#profile-error").textContent = "Use o formato Nome.Sobrenome, por exemplo, Ana.Silva.";
    return;
  }
  const switching = !validProfile(profile) || personalName(profile.name) !== personalName(name);
  $("#profile-error").textContent = "";
  personalReadId++;
  personalBusy = true;
  await withButtonBusy(event.submitter || $("#profile-form button[type=submit]"), "Salvando perfil…", async () => {
    try {
      if (pendingProfilePhoto !== null && apiUrl) {
        const url = new URL(apiUrl);
        url.searchParams.set("action", "capabilities");
        const response = await fetchPersonal(url.href, { cache: "no-store" });
        if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
        const capabilities = await response.json();
        if (capabilities.error) throw new Error(capabilities.error);
        if (capabilities.profilePhotos !== true) throw new Error("Atualize e reimplante o Apps Script para salvar fotos.");
      }
      if (pendingGoogleRegistration) {
        const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "googleRegister", idToken: googleCredential,
            profile: { name, instruments: [...instrumentPriority], vocals: [...vocalPriority],
              ...(pendingProfilePhoto !== null ? { photo: pendingProfilePhoto } : {}) } }) });
        if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
        const result = await response.json();
        if (result.error) throw new Error(result.error);
        if (!result.account?.profile || !validPersonal(result.account, name) || result.email !== email) throw new Error("Resposta inválida ao cadastrar o perfil.");
        await activatePersonalAccount(result.account);
        persistGoogleSession(result.account.profile, result.email);
        rememberGoogleCredential(result.account, result.email, result.expiresAt);
        pendingGoogleRegistration = false;
        $("#profile-email").readOnly = false;
        $("#profile-dialog").close();
        notify(result.photoWarning || "Cadastro concluído.", result.photoWarning ? "warning" : "success");
        return true;
      }
      let account = await fetchPersonalAccount(name);
      let next;
      let renamed = false;
      let password = "";
      const creatingAnother = switching && validProfile(profile) && $("#profile-create-new").checked;
      if (creatingAnother && (account.profile || account.version || Object.keys(account.repertoires).length)) {
        throw new Error("Já existe um cadastro ou repertório com esse nome. Escolha outro nome.");
      }
      if (switching && validProfile(profile) && !account.profile && !creatingAnother) {
        const source = await fetchPersonalAccount(profile.name);
        next = {
          ...source.profile,
          name,
          email,
          instruments: [...instrumentPriority],
          vocals: [...vocalPriority]
        };
        if (pendingProfilePhoto !== null) next.photo = pendingProfilePhoto;
        if (!validProfile(next)) throw new Error("Não foi possível validar o perfil atual para alterar o usuário de acesso.");
        account = await renamePersonalProfile(profile.name, name, next, source.version, account);
        next = account.profile;
        renamed = true;
      } else {
        next = switching && account.profile ? {
          ...account.profile,
          name,
          email
        } : {
          ...account.profile,
          id: account.profile?.id || (switching ? crypto.randomUUID() : profile.id),
          name, email, role: account.profile?.role || "member", instruments: [...instrumentPriority], vocals: [...vocalPriority]
        };
      }
      if (pendingProfilePhoto !== null) next.photo = pendingProfilePhoto;
      if (!validProfile(next)) throw new Error("Informe seu nome válido para criar o perfil.");
      const roleChanged = account.profile ? account.profile.role !== next.role : next.role !== "member";
      if (roleChanged) {
        if (!apiUrl) throw new Error("Configure o Apps Script para alterar cargos.");
        await ensureLeadershipConfigured();
        password = prompt("Senha administrativa para alterar o cargo:") || "";
        if (!password) throw new Error("Informe a senha administrativa para alterar o cargo.");
      }
      if (account.profile && account.profile.role !== "member") await leaderCredentials(account.profile, password);
      if (!renamed && (!switching || !account.profile || roleChanged)) {
        if (googleCredentialExpiresAt && googleCredentialExpiresAt * 1000 <= Date.now() + 30000) googleCredential = "";
        if (email && !googleCredential) throw new Error("Seu e-mail está vinculado. Para salvar com segurança, confirme novamente a conta no botão do Google.");
        account = await savePersonalProfile(name, next, !account.profile, account.version, account.profile, password);
        next = account.profile;
      }
      if (next.role !== "member") await leaderCredentials(next, password);
      const updated = await activatePersonalAccount(account);
      $("#profile-dialog").close();
      if (!updated) {
        notify("Perfil salvo, mas não foi possível atualizar a escala. Confira a conexão e tente novamente.", "error");
        return true;
      }
      notify("Perfil salvo. O nome identifica seu repertório; os dados não são privados.", "success");
      return true;
    } catch (error) {
      console.error("Não foi possível acessar o perfil.", error);
      $("#profile-error").textContent = error.message;
      notify(`Não foi possível salvar o perfil: ${error.message}`, "error");
      return false;
    } finally { personalBusy = false; }
  });
});
$("#switch-account").addEventListener("click", () => {
  if (personalBusy) { $("#profile-error").textContent = "Aguarde a operação do repertório terminar."; return; }
  $("#profile-dialog").close();
  $("#switch-account-name").value = "";
  $("#switch-account-error").textContent = "";
  $("#switch-account-dialog").showModal();
});
function cancelAccountSwitch() {
  if (personalBusy) { $("#switch-account-error").textContent = "Aguarde a operação do repertório terminar."; return; }
  $("#switch-account-dialog").close();
  openProfile();
}
$("#cancel-switch-account").addEventListener("click", cancelAccountSwitch);
$("#switch-account-dialog").addEventListener("cancel", event => { event.preventDefault(); cancelAccountSwitch(); });
$("#switch-account-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (personalBusy) { $("#switch-account-error").textContent = "Aguarde a operação do repertório terminar."; return; }
  const name = $("#switch-account-name").value.trim();
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
    $("#switch-account-error").textContent = "Informe um nome de acesso válido.";
    return;
  }
  personalReadId++;
  personalBusy = true;
  await withButtonBusy(event.submitter || $("#switch-account-form button[type=submit]"), "Entrando…", async () => {
    try {
      const account = await fetchPersonalAccount(name);
      if (!account.profile) throw new Error("Cadastro não encontrado. Nenhum cadastro foi alterado.");
      if (account.profile.role !== "member") await leaderCredentials(account.profile);
      const updated = await activatePersonalAccount(account);
      $("#switch-account-dialog").close();
      if (!updated) {
        notify("Conta acessada, mas não foi possível atualizar a escala. Confira a conexão e tente novamente.", "error");
        return true;
      }
      notify("Conta acessada. O nome identifica seu repertório; os dados não são privados.", "success");
      return true;
    } catch (error) {
      console.error("Não foi possível trocar de conta.", error);
      $("#switch-account-error").textContent = error.message;
      notify(`Não foi possível trocar de conta: ${error.message}`, "error");
      return false;
    } finally { personalBusy = false; }
  });
});
$("#profile-dialog").addEventListener("cancel", event => {
  if (pendingGoogleRegistration) {
    event.preventDefault();
    $("#cancel-profile").click();
  } else if (!validProfile(profile) || personalBusy) event.preventDefault();
});
$("#cancel-profile").addEventListener("click", () => {
  if (personalBusy) { $("#profile-error").textContent = "Aguarde a operação do repertório terminar."; return; }
  $("#profile-dialog").close();
  if (pendingGoogleRegistration) {
    pendingGoogleRegistration = false;
    googleCredential = "";
    $("#profile-email").readOnly = false;
    $("#google-login-dialog").showModal();
  }
});
$("#profile-button").addEventListener("click", openProfile);
$("#account-dialog").addEventListener("click", event => {
  const dialog = $("#account-dialog");
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
$("#account-dialog").addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    $("#account-dialog").close();
  }
});
$("#edit-profile").addEventListener("click", () => {
  $("#account-dialog").close();
  openProfileEditor();
});
$("#logout-profile").addEventListener("click", () => {
  $("#account-dialog").close();
  clearGoogleSession();
});
$("#google-switch-account").addEventListener("click", () => {
  if (typeof google === "object" && google.accounts?.id?.prompt) google.accounts.id.prompt();
  if (typeof google === "object" && google.accounts?.id?.disableAutoSelect) google.accounts.id.disableAutoSelect();
});
$("#google-logout").addEventListener("click", clearGoogleSession);
$("#nav-catalog").addEventListener("click", () => showPage("catalog"));
$("#back-catalog").addEventListener("click", () => showPage("catalog"));
$$("[data-close]").forEach(node => node.addEventListener("click", () => $(`#${node.dataset.close}`).close()));

function normalizeText(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function sameCatalogSong(a, b) {
  return a.title.trim() === b.title.trim();
}

function catalogVersionScore(song) {
  const changed = localSongs.some(item => item.id === song.id) || published.songs.some(item => item.id === song.id) ||
    edits[song.id] || published.edits[song.id];
  return ((song.lyrics.match(CHORD) || []).length ? 10000000 : 0) + (changed ? 1000000 : 0) +
    Math.min((song.lyrics.match(CHORD) || []).length, 10000) * 100 +
    Math.min(song.lyrics.length, 10000) + (song.artist ? 10 : 0);
}

function uniqueCatalogSongs(list) {
  const groups = [];
  for (const song of list) {
    const group = groups.find(items => sameCatalogSong(items[0], song));
    if (group) group.push(song);
    else groups.push([song]);
  }
  return groups.map(group => group.reduce((best, song) =>
    catalogVersionScore(song) > catalogVersionScore(best) ? song : best));
}

function rebuildCatalog() {
  const map = new Map();
  for (const song of [...bundled, ...published.songs, ...localSongs]) {
    if (song && typeof song.id === "string" && typeof song.title === "string" && typeof song.lyrics === "string") {
      map.set(song.id, { ...song, ...(published.edits[song.id] || {}), ...(edits[song.id] || {}) });
    }
  }
  songs = [...map.values()].filter(song => !published.deleted.includes(song.id) && !deleted.includes(song.id))
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
}

function matchesCatalogCategory(song, category) {
  if (category === "all") return true;
  if (category === "repertorio") return !["hinario", "preparacao", "datas-especiais"].includes(song.category);
  return song.category === category;
}

function renderCatalog() {
  const query = normalizeText($("#search").value.trim());
  const visible = uniqueCatalogSongs(songs.filter(song => normalizeText(`${song.title} ${song.artist || ""}`).includes(query) &&
    matchesCatalogCategory(song, catalogCategory)));
  $("#song-count").textContent = `· ${visible.length}`;
  const list = $("#song-list");
  list.replaceChildren();
  if (!visible.length) list.append(element("p", "hint", catalogLoading ? "Carregando músicas..." : "Nenhuma música encontrada."));
  for (const song of visible) {
    const card = button("", "song-card", () => selectSong(song.id));
    const info = element("span");
    info.append(element("strong", "", song.title), element("small", "", song.artist || song.folder || "Cifra"));
    card.append(info, element("span", "", "›"));
    list.append(card);
  }
}
$("#search").addEventListener("input", renderCatalog);
$("#catalog-filters").addEventListener("click", event => {
  const target = event.target.closest("[data-category]");
  if (!target) return;
  catalogCategory = target.dataset.category;
  $$("#catalog-filters [data-category]").forEach(node => node.classList.toggle("active", node === target));
  renderCatalog();
});
$("#export-catalog").addEventListener("click", () => {
  if (!isManager()) return;
  const allSongs = new Map([...published.songs, ...localSongs].map(song => [song.id, song]));
  const data = { songs: [...allSongs.values()], edits: { ...published.edits, ...edits }, deleted: [...new Set([...published.deleted, ...deleted])] };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url; link.download = "catalog-overrides.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("Arquivo exportado. Para compartilhar, publique-o na pasta data do GitHub.");
});

function noteIndex(note) {
  return NOTES.indexOf(ENHARMONIC[note] || note);
}
function transposeChord(chord, steps) {
  return chord.replace(/(^|\/)([A-G](?:#|b)?)/g, (match, prefix, note) => {
    const index = noteIndex(note);
    if (index < 0) return match;
    const transposed = NOTES[(index + steps % 12 + 12) % 12];
    const flats = { "C#": "Db", "D#": "Eb", "F#": "Gb", "G#": "Ab", "A#": "Bb" };
    return prefix + (note.includes("b") ? flats[transposed] || transposed : transposed);
  });
}
function transposeKey(key, steps) {
  return key && KEY.test(key) ? transposeChord(key, steps) : "—";
}
function appendChords(container, text, steps, lyricsOnly) {
  let position = 0;
  for (const match of text.matchAll(CHORD)) {
    container.append(document.createTextNode(text.slice(position, match.index)));
    if (!lyricsOnly) container.append(element("span", "chord", transposeChord(match[1], steps)));
    position = match.index + match[0].length;
  }
  container.append(document.createTextNode(text.slice(position)));
}
function appendPlainChordLine(container, text, steps, lyricsOnly, allowSingle = false) {
  const commentIndex = text.search(/\|(?=[a-zà-ÿ])/);
  const chordText = commentIndex < 0 ? text : text.slice(0, commentIndex);
  const tokens = [...chordText.matchAll(/\S+/g)];
  const chordPattern = /^[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add|[0-9+#b()\-])*?(?:\/[A-G](?:#|b)?)?$/;
  const chords = [];
  for (const token of tokens) {
    if (/^[|,;]+$/.test(token[0]) || /^\(?\d+x\)?$/i.test(token[0])) continue;
    const parts = /^([|,;]*)(.+?)([|,;]*)$/.exec(token[0]);
    const core = parts[2];
    const wrapped = /^(\[|\()(.+)(\]|\))$/.exec(core);
    const chord = wrapped && ((wrapped[1] === "[" && wrapped[3] === "]") || (wrapped[1] === "(" && wrapped[3] === ")"))
      ? wrapped[2] : core;
    if (!chordPattern.test(chord)) return false;
    chords.push({ token, chord, core, before: parts[1], after: parts[3], wrapped: chord !== core });
  }
  if (!chords.length || (!allowSingle && chords.length < 2 && !/^\[/.test(chords[0].core))) return false;
  let position = 0;
  let displacement = 0;
  for (const { token, chord, core, before, after, wrapped } of chords) {
    let gap = text.slice(position, token.index);
    if (position && displacement && !lyricsOnly) {
      const spaces = / *$/.exec(gap)[0].length;
      const minimum = gap.trim() ? 0 : 1;
      const adjusted = Math.max(minimum, spaces - displacement);
      gap = gap.slice(0, gap.length - spaces) + " ".repeat(adjusted);
      displacement += adjusted - spaces;
    }
    container.append(document.createTextNode(gap));
    if (!lyricsOnly) {
      const prefix = wrapped && core.startsWith("(") ? "(" : "";
      const suffix = prefix ? ")" : "";
      const transposed = transposeChord(chord, steps);
      container.append(element("span", "chord", `${before}${prefix}${transposed}${suffix}${after}`));
      displacement += transposed.length - chord.length;
    }
    position = token.index + token[0].length;
  }
  container.append(document.createTextNode(text.slice(position)));
  return true;
}
function makeLyrics(container, text, steps, lyricsOnly, title = "") {
  container.replaceChildren();
  const lines = text.split("\n");
  let sectionIndex = 0;
  let alignedChords = false;
  lines.forEach((line, index) => {
    if (/^\s*Tom\s*:\s*[A-G](?:#|b)?(?:m|min|maj|sus|dim|aug)?\s*$/i.test(line)) return;
    if (index === 0 && title && normalizeText(line.slice(0, title.length)) === normalizeText(title) &&
        /^\s+(?:\[|\()?intro/i.test(line.slice(title.length))) {
      container.append(document.createTextNode(line.slice(0, title.length) + "\n"));
      line = line.slice(title.length).trimStart();
    }
    const heading = /^(\s*(?:\[|\()?(?:introdução|intro|verso|estrofe|pré[- ]?refrão|refrão|interlúdio|ponte|final|solo)(?:\s+\d+)?(?:\]|\))?\s*:?)(?=\s|$)/i.exec(line);
    const remainder = heading ? line.slice(heading[0].length).trim() : "";
    const chordLine = /^(?:\[?[A-G](?:#|b)?[a-zA-Z0-9+#b()/-]*\]?|[|,]|\(?\d+x\)?)(?:\s+(?:\[?[A-G](?:#|b)?[a-zA-Z0-9+#b()/-]*\]?|[|,]|\(?\d+x\)?))*$/i;
    if (heading && (!remainder || chordLine.test(remainder))) {
      sectionIndex++;
      const headingText = heading[0].trim();
      const section = element("span", "lyrics-section", headingText);
      if (section.dataset) {
        section.dataset.section = headingText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        section.dataset.sectionIndex = String(sectionIndex);
      }
      container.append(section);
      if (remainder) container.append(document.createTextNode(" "));
      const content = line.slice(heading[0].length);
      if (!appendPlainChordLine(container, content, steps, lyricsOnly, true)) appendChords(container, content, steps, lyricsOnly);
    } else {
      if (appendPlainChordLine(container, line, steps, lyricsOnly)) alignedChords = true;
      else appendChords(container, line, steps, lyricsOnly);
    }
    if (index < lines.length - 1) container.append(document.createTextNode("\n"));
  });
  container.classList?.toggle("lyrics-aligned", alignedChords && !lyricsOnly);
}
function currentSong() { return songs.find(song => song.id === currentId); }

function renderSong() {
  const song = currentSong();
  if (!song) return;
  const capo = Number($("#capo").value);
  $("#song-title").textContent = song.title;
  $("#song-artist").textContent = song.artist || song.folder || "CIFRA";
  $("#current-key").textContent = transposeKey(song.key, transpose);
  $("#key-summary").textContent = `Tom: ${transposeKey(song.key, transpose)}${capo ? ` · Formas: ${transposeKey(song.key, transpose - capo)} · Capo ${capo}` : ""}`;
  $("#setlist-toggle").textContent = "＋ Repertório";
  $("#lyrics").style.setProperty("--lyric-size", `${fontSize}px`);
  makeLyrics($("#lyrics"), song.lyrics, transpose - capo, false, song.title);
}
function selectSong(id, entry, fromRepertoire = false) {
  if (!songs.some(song => song.id === id)) return;
  currentId = id;
  transpose = entry?.transpose || 0;
  $("#capo").value = String(entry?.capo || 0);
  showPage("song");
  renderSong();
  $("#audio-section").hidden = fromRepertoire;
  if (fromRepertoire) {
    $("#audio-list").replaceChildren();
    audioUrls.forEach(url => URL.revokeObjectURL(url)); audioUrls = [];
  } else renderAudio(currentSong()).catch(error => notify(`Áudios: ${error.message}`));
}
$("#transpose-down").addEventListener("click", () => { transpose--; renderSong(); });
$("#transpose-up").addEventListener("click", () => { transpose++; renderSong(); });
$("#capo").addEventListener("change", renderSong);
$("#font-down").addEventListener("click", () => { fontSize = Math.max(12, fontSize - 1); renderSong(); });
$("#font-up").addEventListener("click", () => { fontSize = Math.min(36, fontSize + 1); renderSong(); });
$("#setlist-toggle").addEventListener("click", async () => {
  if (apiUrl) await loadSchedule();
  await loadPersonal();
  $("#add-date-repertoire").value = $("#repertoire-date").value;
  $("#add-session").value = repertoireSession;
  updateAddRepertoireSessions();
  $("#add-to-repertoire").showModal();
});

function normalizeLyrics(value) {
  const cleaned = value.replace(/<br\s*\/?>/gi, "\n")
    .replace(/<b[^>]*>([A-G](?:#|b)?(?:[^/<\s]+)?(?:\/[A-G](?:#|b)?)?)<\/b>/gi, "[$1]")
    .replace(/<\/?(?:pre|div|span|b|strong|i|em|p)[^>]*>/gi, "")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const lines = cleaned.split("\n");
  return lines.map((line, index) => {
    if (line.includes("[")) return line;
    const trimmed = line.trim();
    if (!trimmed) return line;
    const tokens = trimmed.split(/\s+/);
    const chordToken = /^[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add|[0-9+#b()\-])*?(?:\/[A-G](?:#|b)?)?$/;
    const followedByLyrics = lines[index + 1] && /[a-zÀ-ÿ]/.test(lines[index + 1]) && !chordToken.test(lines[index + 1].trim());
    if ((tokens.length > 1 || followedByLyrics) && tokens.every(token => chordToken.test(token))) {
      return line.replace(/\S+/g, token => `[${token}]`);
    }
    return line;
  }).join("\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
}
function openEditor(song) {
  editorId = song?.id || "";
  $("#editor-title").textContent = song ? "Editar música" : "Adicionar música";
  $("#edit-title").value = song?.title || "";
  $("#edit-artist").value = song?.artist || "";
  $("#edit-key").value = song?.key || "";
  $("#edit-lyrics").value = song?.lyrics || "";
  $("#editor-error").textContent = "";
  $("#editor-dialog").showModal();
}
$("#add-song").addEventListener("click", () => openEditor(null));
$("#edit-song").addEventListener("click", () => openEditor(currentSong()));
$("#section-buttons").addEventListener("click", event => {
  const target = event.target.closest("[data-section]");
  if (!target) return;
  const input = $("#edit-lyrics");
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const before = start > 0 && input.value[start - 1] !== "\n" ? "\n" : "";
  const existingNewline = input.value[end] === "\n";
  input.setRangeText(`${before}[${target.dataset.section}]${existingNewline ? "" : "\n"}`, start, end, "end");
  if (existingNewline) input.setSelectionRange(input.selectionEnd + 1, input.selectionEnd + 1);
  input.focus();
});
$("#external-search").addEventListener("click", () => {
  const query = $("#external-query").value.trim();
  if (!query) { $("#editor-error").textContent = "Digite uma música ou artista para pesquisar."; return; }
  let destination = `https://www.google.com/search?q=${encodeURIComponent(`site:cifraclub.com.br ${query}`)}`;
  if (/^https?:\/\//i.test(query)) {
    try {
      const url = new URL(query);
      if (url.protocol !== "https:" || !["cifraclub.com.br", "www.cifraclub.com.br"].includes(url.hostname)) throw new Error("URL inválida");
      destination = url.href;
    } catch (error) {
      $("#editor-error").textContent = "Informe um link HTTPS válido do Cifra Club.";
      return;
    }
  }
  window.open(destination, "_blank", "noopener,noreferrer");
});
$("#normalize-song").addEventListener("click", () => { $("#edit-lyrics").value = normalizeLyrics($("#edit-lyrics").value); });
$("#editor-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!isManager()) return;
  const title = $("#edit-title").value.trim();
  const artist = $("#edit-artist").value.trim();
  const key = $("#edit-key").value.trim();
  const lyrics = normalizeLyrics($("#edit-lyrics").value);
  if (!title || !lyrics.trim() || (key && !KEY.test(key))) {
    $("#editor-error").textContent = "Informe título, cifra e um tom válido, como G, F#m ou Bb.";
    return;
  }
  const id = editorId || `local-${crypto.randomUUID()}`;
  const record = { title, artist, key, lyrics };
  try {
    if (editorId && !localSongs.some(song => song.id === id)) {
      const next = { ...edits, [id]: record };
      persist(KEYS.edits, next); edits = next;
    } else {
      const previous = localSongs.find(song => song.id === id) || {};
      const next = [...localSongs.filter(song => song.id !== id), { ...previous, id, ...record }];
      persist(KEYS.local, next); localSongs = next;
    }
    rebuildCatalog(); renderCatalog(); $("#editor-dialog").close(); selectSong(id);
    notify("Música salva somente neste aparelho.");
  } catch (error) { $("#editor-error").textContent = error.message; }
});
$("#delete-song").addEventListener("click", () => {
  const song = currentSong();
  if (!isManager() || !song || !confirm(`Remover “${song.title}” deste aparelho?`)) return;
  try {
    const next = [...new Set([...deleted, song.id])];
    persist(KEYS.deleted, next); deleted = next;
    rebuildCatalog(); renderCatalog(); showPage("catalog");
    notify("Música removida somente deste aparelho.");
  } catch (error) { notify(error.message); }
});

function renderSetlist() {
  const list = $("#setlist-list");
  list.replaceChildren();
  const date = $("#repertoire-date").value;
  const available = updateRepertoireSessions(date);
  const session = repertoireSession;
  const selected = available ? repertoireEntries(date, session) : [];
  const published = schedule.periods?.[date.slice(0, 7)]?.locked === true;
  const assigned = published && schedule.occupations?.[date]?.[session]?.find(item => item.memberId === profile?.id);
  const occupation = assigned ? [assigned.instrument, assigned.vocal].filter(Boolean).join(" + ") : "";
  $("#shared-occupation").hidden = !assigned;
  $("#shared-occupation").textContent = assigned ? `Sua ocupação: ${occupation}` : "";
  $("#setlist-count").textContent = `${selected.length} ${selected.length === 1 ? "música" : "músicas"}`;
  if (!selected.length) {
    const empty = element("div", "setlist-empty");
    empty.append(element("span", "setlist-empty-icon", "♫"), element("strong", "", available ? "Seu repertório começa aqui" : "Não há turno ativo nesta data"),
      element("p", "hint", available ? "Adicione músicas do catálogo para preparar este turno." : "Escolha outra data ou configure uma data especial."));
    list.append(empty);
  }
  for (const [index, entry] of selected.entries()) {
    const song = songs.find(item => item.id === entry.id);
    const row = element("div", "setlist-row");
    row.append(element("span", "setlist-number", String(index + 1).padStart(2, "0")));
    if (song) {
      const open = button("", "setlist-song", () => selectSong(song.id, entry, true));
      const details = [song.artist || song.folder || "Cifra", `Tom ${transposeKey(song.key, entry.transpose || 0)}`];
      if (entry.capo) details.push(`Capo ${entry.capo}`);
      open.append(element("strong", "", song.title), element("span", "", details.join(" · ")));
      row.append(open);
    } else row.append(element("span", "setlist-unavailable", `Música indisponível neste aparelho (${entry.id}). Atualize o catálogo.`));
    if (assigned && (schedule.sharedSongs?.[date]?.[session] || []).includes(entry.id)) {
      const links = schedule.songLinks?.[entry.id] || {};
      const linkGroup = element("div", "setlist-links");
      for (const [url, label] of [[links.youtube, "Vídeo"], [links.slides, "Slides"]]) {
        if (!url || !validSharedLink(url)) continue;
        const link = element("a", "text-button", label);
        link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
        linkGroup.append(link);
      }
      if (linkGroup.childElementCount) row.append(linkGroup);
    }
    row.append(button("Remover", "subtle setlist-remove", async () => {
      await updatePersonal("personalRemove", { date, session, id: entry.id });
      renderSetlist(); renderCatalog();
    }));
    list.append(row);
  }
  const legacy = $("#legacy-setlist-list");
  legacy.replaceChildren();
  $("#legacy-setlist").hidden = !setlist.length;
  for (const id of setlist) {
    const song = songs.find(item => item.id === id);
    const row = element("div", "member-line");
    if (song) row.append(button(song.title, "text-button", () => selectSong(id, null, true)));
    else row.append(element("span", "hint", `Música indisponível (${id})`));
    row.append(button("Remover da lista antiga", "subtle", () => {
      try { const next = setlist.filter(item => item !== id); persist(KEYS.setlist, next); setlist = next; renderSetlist(); }
      catch (error) { notify(error.message); }
    }));
    legacy.append(row);
  }
  $("#shared-repertoire-legacy").hidden = !previousRepertoireEntries(date, session).length;
}
function sharedProgramEntry(date, session, id) {
  const values = schedule.sharedSongTransposes?.[date]?.[session];
  const transpose = values && Object.prototype.hasOwnProperty.call(values, id) ? values[id] : 0;
  return { id, transpose, capo: 0 };
}
$("#repertoire-back-schedule").addEventListener("click", () => showPage("schedule"));
$("#repertoire-go-catalog").addEventListener("click", () => showPage("catalog"));
$("#copy-shared-repertoire").addEventListener("click", async () => {
  const date = $("#repertoire-date").value;
  if (!validDate(date)) { notify("Escolha uma data válida."); return; }
  if (await updatePersonal("personalImportShared", { date, session: repertoireSession,
    entries: previousRepertoireEntries(date, repertoireSession) })) {
    renderSetlist();
    notify("Músicas anteriores copiadas para seu repertório pessoal.");
  }
});
function repertoireEntries(date, session) {
  return personal.repertoires?.[date]?.[session] || [];
}
function previousRepertoireEntries(date, session) {
  const saved = legacyShared?.[date]?.[session];
  const shared = schedule.repertoires?.[date]?.[session];
  const local = apiUrl && validProfile(profile) ? readStored(personalKey(profile.name, "local"), null) : null;
  if (local && !validPersonal(local, profile.name)) {
    console.error("Cópia anterior do repertório local inválida.");
    notify("Não foi possível ler o repertório pessoal anterior deste aparelho.");
  }
  const localEntries = local && validPersonal(local, profile.name) ? local.repertoires?.[date]?.[session] : null;
  const entries = [...(Array.isArray(saved) ? saved : []), ...(Array.isArray(shared) ? shared : []),
    ...(Array.isArray(localEntries) ? localEntries : [])];
  return entries.filter((entry, index) => entries.findIndex(item => item.id === entry.id) === index);
}
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  const [year, month, day] = value.split("-").map(Number);
  return !Number.isNaN(date.getTime()) && date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day;
}
function isSunday(value) {
  return validDate(value) && new Date(`${value}T12:00:00`).getDay() === 0;
}
$("#confirm-add-repertoire").addEventListener("click", async () => {
  const date = $("#add-date-repertoire").value;
  const session = $("#add-session").value;
  if (!validDate(date)) { notify("Escolha uma data válida.", "warning"); return; }
  if (!personalSessionEnabled(date, session)) { notify("Este turno não está ativo nesta data.", "warning"); return; }
  const entry = { id: currentId, transpose, capo: Number($("#capo").value) };
  await withButtonBusy($("#confirm-add-repertoire"), "Salvando no repertório…", async () => {
    const saved = await updatePersonal("personalSet", { date, session, entry });
    if (!saved) return false;
    $("#repertoire-date").value = date;
    setRepertoireSession(session);
    $("#add-to-repertoire").close();
    renderCatalog();
    notify("Música e ajustes salvos no repertório.", "success");
    return true;
  });
});
$("#nav-repertoire").addEventListener("click", async () => {
  repertoireReturnToSchedule = false;
  showPage("repertoire");
  await loadSchedule();
  await loadPersonal();
  renderSetlist();
});
function setRepertoireSession(session) {
  repertoireSession = session;
  $$("#repertoire-sessions [data-session]").forEach(node => {
    const active = node.dataset.session === session;
    node.classList.toggle("active", active);
    node.setAttribute("aria-pressed", String(active));
  });
}
function updateRepertoireSessions(date) {
  const available = ["morning", "evening"].filter(session => validDate(date) && personalSessionEnabled(date, session));
  if (!available.includes(repertoireSession) && available.length) setRepertoireSession(available[0]);
  $$("#repertoire-sessions [data-session]").forEach(node => {
    node.hidden = !available.includes(node.dataset.session);
    node.disabled = !available.includes(node.dataset.session);
  });
  return available.length > 0;
}
function updateAddRepertoireSessions() {
  const date = $("#add-date-repertoire").value;
  const select = $("#add-session");
  const available = ["morning", "evening"].filter(session => validDate(date) && personalSessionEnabled(date, session));
  for (const option of select.options) {
    option.disabled = !available.includes(option.value);
    option.hidden = option.disabled;
  }
  if (!available.includes(select.value)) select.value = available[0] || "";
  $("#confirm-add-repertoire").disabled = !available.length;
}
$("#add-date-repertoire").addEventListener("change", updateAddRepertoireSessions);
$("#repertoire-date").addEventListener("change", renderSetlist);
$("#repertoire-sessions").addEventListener("click", event => {
  const target = event.target.closest("[data-session]");
  if (!target) return;
  setRepertoireSession(target.dataset.session);
  renderSetlist();
});
function nextAssignedSessions(fromDate, memberId) {
  for (const date of Object.keys(schedule.occupations).sort()) {
    if (date < fromDate || !schedule.periods[date.slice(0, 7)]?.locked) continue;
    const sessions = ["morning", "evening"].filter(session =>
      sessionEnabled(date, session) && (schedule.occupations[date][session] || []).some(item => item.memberId === memberId));
    if (sessions.length) return { date, sessions };
  }
  return null;
}
function openCultRepertoire(date, session) {
  $("#repertoire-date").value = date;
  setRepertoireSession(session);
  renderSetlist();
  return openPresentation(repertoireEntries(date, session));
}
$("#nav-cult").addEventListener("click", async () => {
  if (!await loadSchedule() || !await loadPersonal()) {
    notify("Não foi possível atualizar a escala e o repertório. Verifique a conexão.", "error");
    return;
  }
  if (!scheduleSupportsPersonalSync) {
    notify("Atualize e reimplante o Apps Script para sincronizar o repertório da escala.", "warning");
    return;
  }
  const next = nextAssignedSessions(today(), profile.id);
  if (!next) { notify("Você não possui uma próxima escala publicada.", "info"); return; }
  if (next.sessions.length === 1) {
    openCultRepertoire(next.date, next.sessions[0]);
    return;
  }
  $("#cult-date").value = next.date;
  $("#cult-date-label").textContent = `Você está escalado nos dois turnos de ${dateLabel(next.date)}.`;
  $("#cult-session").value = next.sessions[0];
  $("#cult-dialog").showModal();
});
$("#start-cult").addEventListener("click", () => {
  const date = $("#cult-date").value;
  if (!validDate(date)) { notify("Escolha uma data válida."); return; }
  if (openCultRepertoire(date, $("#cult-session").value)) $("#cult-dialog").close();
});

function stopScroll() {
  if (timer !== null) clearInterval(timer);
  timer = null; timerTarget = null;
  $("#scroll-button").setAttribute("aria-pressed", "false");
  $("#scroll-button").textContent = "▶ Auto-scroll";
  $("#present-scroll").textContent = "▶ Rolagem";
}
function toggleScroll(target) {
  if (timer !== null && timerTarget === target) { stopScroll(); return; }
  stopScroll();
  timerTarget = target;
  const scrollButton = target === window ? $("#scroll-button") : $("#present-scroll");
  scrollButton.textContent = "❚❚ Pausar";
  if (target === window) scrollButton.setAttribute("aria-pressed", "true");
  timer = setInterval(() => {
    const distance = Number($("#scroll-speed").value);
    if (target === window) {
      if (window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2) { stopScroll(); return; }
      window.scrollBy(0, distance);
    } else {
      if (target.scrollTop + target.clientHeight >= target.scrollHeight - 2) { stopScroll(); return; }
      target.scrollTop += distance;
    }
  }, 50);
}
$("#scroll-button").addEventListener("click", () => toggleScroll(window));
$("#present-scroll").addEventListener("click", () => toggleScroll($("#presentation")));
function renderPresentation() {
  const entry = presentEntries[presentIndex];
  const song = songs.find(item => item.id === entry.id);
  if (!song) return;
  const content = $("#present-content");
  content.replaceChildren(element("h1", "", song.title));
  const lyrics = element("div", "lyrics");
  lyrics.style.setProperty("--lyric-size", `${presentFont}px`);
  const onlyLyrics = profile.vocals.length && !profile.instruments.length;
  makeLyrics(lyrics, song.lyrics, entry.transpose - entry.capo, onlyLyrics, song.title);
  content.append(element("p", "presentation-summary", `Tom: ${transposeKey(song.key, entry.transpose)}${entry.capo ? ` · Formas: ${transposeKey(song.key, entry.transpose - entry.capo)} · Capo ${entry.capo}` : ""}`), lyrics);
  $("#present-position").textContent = `${presentIndex + 1} / ${presentIds.length}`;
  $("#present-prev").disabled = presentIndex === 0;
  $("#present-next").disabled = presentIndex === presentIds.length - 1;
  $("#presentation").scrollTop = 0;
}
function openPresentation(entries) {
  if (!entries.length) { notify("Adicione músicas ao repertório primeiro."); return false; }
  if (entries.some(entry => !songs.some(song => song.id === entry.id))) {
    notify("Há músicas indisponíveis neste aparelho. Atualize o catálogo antes de apresentar.");
    return false;
  }
  presentEntries = entries;
  presentIds = entries.map(entry => entry.id);
  presentIndex = 0;
  $("#presentation").hidden = false;
  renderPresentation();
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(error => console.warn("Tela cheia indisponível; apresentação aberta na página.", error));
  }
  return true;
}
function closePresentation() {
  stopScroll();
  $("#presentation").hidden = true;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(error => console.warn(error));
}
$("#presentation-button").addEventListener("click", () => openPresentation([{ id: currentId, transpose, capo: Number($("#capo").value) }]));
$("#present-setlist").addEventListener("click", () => {
  const date = $("#repertoire-date").value;
  if (!validDate(date)) { notify("Escolha uma data válida."); return; }
  openPresentation(repertoireEntries(date, repertoireSession));
});
$("#present-close").addEventListener("click", closePresentation);
$("#present-prev").addEventListener("click", () => { if (presentIndex > 0) { stopScroll(); presentIndex--; renderPresentation(); } });
$("#present-next").addEventListener("click", () => { if (presentIndex < presentIds.length - 1) { stopScroll(); presentIndex++; renderPresentation(); } });
let touchStart = null;
$("#present-content").addEventListener("touchstart", event => {
  if (event.touches.length === 1) touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
}, { passive: true });
$("#present-content").addEventListener("touchend", event => {
  if (!touchStart || event.changedTouches.length !== 1) { touchStart = null; return; }
  const dx = event.changedTouches[0].clientX - touchStart.x;
  const dy = event.changedTouches[0].clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) >= 70 && Math.abs(dx) > Math.abs(dy) * 1.5) $(dx < 0 ? "#present-next" : "#present-prev").click();
}, { passive: true });
$("#present-font-down").addEventListener("click", () => { presentFont = Math.max(14, presentFont - 2); renderPresentation(); });
$("#present-font-up").addEventListener("click", () => { presentFont = Math.min(48, presentFont + 2); renderPresentation(); });
document.addEventListener("keydown", event => { if (event.key === "Escape" && !$("#presentation").hidden) closePresentation(); });
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !$("#presentation").hidden) closePresentation(); });
$("#theme-button").addEventListener("click", () => {
  const enabled = !document.body.classList.contains("stage");
  try { persist(KEYS.theme, enabled); document.body.classList.toggle("stage", enabled); $("#theme-button").setAttribute("aria-pressed", String(enabled)); }
  catch (error) { notify(error.message); }
});

function openAudioDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("sound-asaph-audio-library", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("tracks")) request.result.createObjectStore("tracks", { keyPath: "id" }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function audioRequest(method, value) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("tracks", method === "getAll" ? "readonly" : "readwrite");
    const request = value === undefined ? transaction.objectStore("tracks")[method]() : transaction.objectStore("tracks")[method](value);
    let result;
    request.onsuccess = () => { result = request.result; };
    transaction.oncomplete = () => { database.close(); resolve(result); };
    transaction.onerror = () => { database.close(); reject(transaction.error); };
    transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Operação cancelada.")); };
  });
}
async function findDriveAudio(path) {
  if (!apiUrl) throw new Error("Configure o Apps Script para consultar os áudios do Drive.");
  if (driveAudioIds.has(path)) return driveAudioIds.get(path);
  const url = new URL(apiUrl);
  url.searchParams.set("action", "audioFile");
  url.searchParams.set("path", path);
  const response = await fetchPersonal(url.href, { cache: "no-store" });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  if (typeof result.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(result.id)) {
    throw new Error("Atualize e reimplante o Apps Script para acessar os áudios do Drive.");
  }
  driveAudioIds.set(path, result.id);
  return result.id;
}
async function renderAudio(song) {
  audioUrls.forEach(url => URL.revokeObjectURL(url)); audioUrls = [];
  const list = $("#audio-list");
  list.replaceChildren(element("p", "audio-empty", "Carregando áudios..."));
  const tracks = await audioRequest("getAll");
  if (song.id !== currentId || $("#audio-section").hidden) return;
  const matching = tracks.filter(track => track.songId === song.id ||
    (song.folderId && track.folderId === song.folderId && track.audioKey === song.audioKey));
  const published = audioIndex.filter(track => song.folderId && track.folderId === song.folderId && track.audioKey === song.audioKey);
  list.replaceChildren();
  if (!matching.length && !published.length) list.append(element("p", "audio-empty", "Nenhum áudio disponível para esta música."));
  for (const [index, track] of [...matching, ...published].entries()) {
    const row = element("div", "audio-row");
    const name = track.label || track.fileName || "Áudio";
    const heading = element("div", "audio-row-heading");
    const headingContent = element("div", "audio-heading-content");
    const icon = element("span", "audio-icon", "♫");
    icon.setAttribute("aria-hidden", "true");
    const info = element("div", "audio-info");
    info.append(element("strong", "audio-name", name),
      element("span", "audio-source", track.blob ? "Neste dispositivo" : "Catálogo"));
    headingContent.append(icon, info);
    heading.append(headingContent);
    const fromDrive = !track.blob && driveAudioEnabled;
    const player = document.createElement(fromDrive ? "div" : "audio");
    if (!fromDrive) { player.controls = true; player.preload = "none"; }
    else player.className = "drive-audio";
    player.id = `audio-player-${index}`;
    player.setAttribute("aria-label", `Reproduzir ${name}`);
    if (track.blob) { const url = URL.createObjectURL(track.blob); audioUrls.push(url); player.src = url; }
    else if (!fromDrive) player.src = `musicas/${track.path.split("/").map(encodeURIComponent).join("/")}`;
    if (!fromDrive) player.addEventListener("error", () => notify("Áudio indisponível. Confira se o arquivo foi publicado ou adicione-o neste aparelho."));
    else {
      player.append(element("p", "hint", "Localizando áudio no Google Drive..."));
      findDriveAudio(track.path).then(id => {
        if (song.id !== currentId || $("#audio-section").hidden) return;
        const frame = document.createElement("iframe");
        frame.src = `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
        frame.title = `Áudio ${name} no Google Drive`;
        frame.loading = "lazy";
        frame.allow = "autoplay";
        const link = element("a", "text-button", "Abrir no Google Drive");
        link.href = `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        player.replaceChildren(frame, link);
      }).catch(error => {
        console.error(`Não foi possível localizar o áudio ${name}.`, error);
        player.replaceChildren(element("p", "error", `Áudio indisponível: ${error.message}`));
      });
    }
    if (track.blob && isManager()) {
      const remove = button("Remover", "subtle audio-remove", async () => {
        if (!confirm("Remover este áudio do aparelho?")) return;
        try { await audioRequest("delete", track.id); await renderAudio(song); }
        catch (error) { notify(`Não foi possível remover o áudio: ${error.message}`); }
      });
      remove.setAttribute("aria-label", `Remover áudio ${name}`);
      heading.append(remove);
    }
    const toggle = button("", "audio-toggle", () => {
      const expanded = row.classList.toggle("is-expanded");
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.setAttribute("aria-label", `${expanded ? "Recolher" : "Expandir"} áudio ${name}`);
    });
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", player.id);
    toggle.setAttribute("aria-label", `Expandir áudio ${name}`);
    headingContent.append(toggle);
    row.append(heading, player);
    list.append(row);
  }
}
$("#audio-add").addEventListener("click", () => $("#audio-input").click());
$("#audio-section-toggle").addEventListener("click", () => {
  const expanded = $("#audio-section-toggle").getAttribute("aria-expanded") === "true";
  const nextExpanded = !expanded;
  $("#audio-section-toggle").setAttribute("aria-expanded", String(nextExpanded));
  $("#audio-section-content").hidden = !nextExpanded;
  $("#audio-section").classList.toggle("is-expanded", nextExpanded);
  $("#audio-section-chevron").textContent = nextExpanded ? "⌃" : "⌄";
  if (nextExpanded && currentSong()) renderAudio(currentSong()).catch(error => notify(`Áudios: ${error.message}`));
});
$("#audio-input").addEventListener("change", async event => {
  if (!isManager() || !currentSong()) return;
  if (!event.target.files.length) return;
  const song = currentSong();
  try {
    for (const file of event.target.files) {
      if (file.size > 100 * 1024 * 1024) throw new Error(`${file.name}: limite de 100 MB.`);
      await audioRequest("put", { id: `local-${crypto.randomUUID()}`, songId: song.id, label: file.name, blob: file });
    }
    await renderAudio(song); notify("Áudios salvos neste aparelho.");
  } catch (error) { notify(`Não foi possível salvar o áudio: ${error.message}`); }
  event.target.value = "";
});

function normalizeSchedule(value) {
  const base = emptySchedule();
  if (!value || typeof value !== "object") return base;
  return {
    version: Number.isSafeInteger(value.version) ? value.version : 0,
    morningEnabled: value.morningEnabled === true,
    members: Array.isArray(value.members) ? value.members : [],
    dates: Array.isArray(value.dates) ? value.dates : [],
    availability: value.availability && typeof value.availability === "object" ? value.availability : {},
    availabilityBySession: value.availabilityBySession && typeof value.availabilityBySession === "object" ? value.availabilityBySession : {},
    assignments: value.assignments && typeof value.assignments === "object" ? value.assignments : {},
    occupations: value.occupations && typeof value.occupations === "object" ? value.occupations : {},
    sharedSongs: value.sharedSongs && typeof value.sharedSongs === "object" ? value.sharedSongs : {},
    sharedSongTransposes: value.sharedSongTransposes && typeof value.sharedSongTransposes === "object" ? value.sharedSongTransposes : {},
    songLinks: value.songLinks && typeof value.songLinks === "object" ? value.songLinks : {},
    periods: value.periods && typeof value.periods === "object" ? value.periods : {},
    repertoires: value.repertoires && typeof value.repertoires === "object" ? value.repertoires : {},
    dateDescriptions: value.dateDescriptions && typeof value.dateDescriptions === "object" ? value.dateDescriptions : {},
    rehearsalTimes: value.rehearsalTimes && typeof value.rehearsalTimes === "object" ? value.rehearsalTimes : {},
    programDetails: value.programDetails && typeof value.programDetails === "object" ? value.programDetails : {}
  };
}
schedule = normalizeSchedule(schedule);
if (!legacyShared && Object.keys(schedule.repertoires).length) {
  try { persist(KEYS.legacyShared, schedule.repertoires); legacyShared = schedule.repertoires; }
  catch (error) { notify("Não foi possível preservar o repertório anterior neste aparelho."); }
}
function personalName(name) {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}
function personalKey(name, source = apiUrl || "local") {
  return KEYS.personal + encodeURIComponent(`${source}:${personalName(name)}`);
}
function validPersonal(value, name) {
  if (!value || value.name !== personalName(name) || !Number.isSafeInteger(value.version) || value.version < 0 ||
      !value.repertoires || typeof value.repertoires !== "object" || Array.isArray(value.repertoires) ||
      (value.votingPromptMonths !== undefined && (!Array.isArray(value.votingPromptMonths) ||
        value.votingPromptMonths.length > 1000 || new Set(value.votingPromptMonths).size !== value.votingPromptMonths.length ||
        value.votingPromptMonths.some(month => typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))) ||
      (value.profile !== null && (!validProfile(value.profile) || personalName(value.profile.name) !== personalName(name)))) return false;
  return Object.entries(value.repertoires).every(([date, day]) =>
    validDate(date) && day && typeof day === "object" && ["morning", "evening"].every(session => {
      if (!Array.isArray(day[session]) || day[session].length > 200) return false;
      const ids = new Set();
      return day[session].every(entry => {
        if (!entry || typeof entry.id !== "string" || !entry.id || entry.id.length > 500 || ids.has(entry.id) ||
            !Number.isSafeInteger(entry.transpose) || Math.abs(entry.transpose) > 10000 ||
            !Number.isSafeInteger(entry.capo) || entry.capo < 0 || entry.capo > 12) return false;
        ids.add(entry.id);
        return true;
      });
    }));
}
function restorePersonal() {
  personalReadId++;
  personalAvailable = false;
  if (!validProfile(profile)) { personal = { version: 0, repertoires: {} }; return; }
  const empty = { name: personalName(profile.name), version: 0, repertoires: {}, profile: null };
  const stored = readStored(personalKey(profile.name), empty);
  if (!validPersonal(stored, profile.name)) {
    console.error("Cópia local do repertório pessoal inválida.");
    notify("Não foi possível ler a cópia local do repertório pessoal.");
    personal = empty;
  } else personal = stored;
}
function personalStatus(message) { $("#personal-status").textContent = message; }
async function fetchPersonal(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Tempo de espera esgotado.");
    throw error;
  } finally { clearTimeout(timeout); }
}
async function fetchPersonalAccount(name) {
  if (!apiUrl) {
    const empty = { name: personalName(name), version: 0, repertoires: {}, profile: null };
    const stored = readStored(personalKey(name), empty);
    if (!validPersonal(stored, name)) throw new Error("Cópia local do repertório pessoal inválida.");
    return stored;
  }
  const url = new URL(apiUrl);
  url.searchParams.set("action", "personalRepertoire");
  url.searchParams.set("name", personalName(name));
  const response = await fetchPersonal(url.href, { cache: "no-store" });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  if (!validPersonal(result, name)) throw new Error("Atualize e reimplante o Apps Script para usar repertórios pessoais.");
  return result;
}
async function savePersonalProfile(name, next, createOnly, expectedVersion, existingProfile = null, password = "") {
  if (!apiUrl) {
    const account = await fetchPersonalAccount(name);
    if (account.profile && (next.id !== account.profile.id || next.role !== account.profile.role)) {
      throw new Error("Somente a administração pode alterar o papel do cadastro.");
    }
    if (!account.profile && next.role !== "member") throw new Error("Configure o Apps Script para criar um perfil de liderança.");
    if (!createOnly || !account.profile) { account.profile = next; account.version++; }
    return account;
  }
  const credentials = existingProfile && existingProfile.role !== "member" ? await leaderCredentials(existingProfile, password) : {};
  const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "personalProfile", name: personalName(name), profile: next, createOnly, expectedVersion, password, googleIdToken: googleCredential, ...credentials }) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) {
    if (/acesso exclusivo do líder/i.test(result.error)) clearLeaderSession(next);
    throw new Error(result.error);
  }
  if (!validPersonal(result, name) || !result.profile) throw new Error("Resposta inválida do serviço de perfis.");
  return result;
}
async function renamePersonalProfile(oldName, name, next, expectedVersion, destination) {
  if (!apiUrl) {
    if (destination.profile || destination.version !== 0 || Object.keys(destination.repertoires).length) {
      throw new Error("Já existe um cadastro ou repertório com esse nome.");
    }
    const source = await fetchPersonalAccount(oldName);
    const renamed = { ...source, name: personalName(name), version: source.version + 1, profile: next };
    persist(personalKey(name), renamed);
    return renamed;
  }
  const credentials = next.role !== "member" ? await leaderCredentials({ ...next, name: oldName }) : {};
  const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "personalRename", oldName: personalName(oldName), name, profile: next, expectedVersion, ...credentials }) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) {
    if (/acesso exclusivo do líder/i.test(result.error)) clearLeaderSession(next);
    if (/ação inválida/i.test(result.error)) throw new Error("Atualize e reimplante o Apps Script para permitir a troca do usuário de acesso.");
    throw new Error(result.error);
  }
  if (!validPersonal(result, name) || !result.profile) throw new Error("Resposta inválida ao alterar o usuário de acesso.");
  return result;
}
async function loadPersonal() {
  if (!validProfile(profile)) return false;
  const name = personalName(profile.name);
  const readId = ++personalReadId;
  if (!apiUrl) {
    if (!personal.profile) {
      personal.profile = profile;
      personal.version++;
      try { persist(personalKey(name), personal); }
      catch (error) { personalAvailable = false; personalStatus(error.message); return false; }
    }
    personalAvailable = true;
    personalStatus("Repertório pessoal somente neste aparelho. Configure o Apps Script para sincronizar. O nome não tem senha.");
    if (!$("#repertoire-view").hidden) renderSetlist();
    maybeShowVotingPrompt();
    return true;
  }
  if (personalBusy) return false;
  try {
    let result = await fetchPersonalAccount(name);
    if (readId !== personalReadId || !validProfile(profile) || personalName(profile.name) !== name) return false;
    if (!result.profile) result = await savePersonalProfile(name, profile, true, result.version);
    if (result.profile && result.profile.role !== "member") await leaderCredentials(result.profile);
    if (readId !== personalReadId || !validProfile(profile) || personalName(profile.name) !== name) return false;
    if (JSON.stringify(result.profile) !== JSON.stringify(profile)) {
      persist(KEYS.profile, result.profile);
      profile = result.profile;
    }
    applyProfile();
    persist(personalKey(name), result);
    personal = result;
    personalAvailable = true;
    personalStatus("Repertório sincronizado por nome. Os dados podem ser consultados por outras pessoas.");
    if (!$("#schedule-view").hidden && isManager() && !adminUsersLoaded) {
      loadAdminUsers().catch(error => console.error("Falha ao carregar cadastros da equipe.", error));
    }
    if (!$("#repertoire-view").hidden) renderSetlist();
    maybeShowVotingPrompt();
    return true;
  } catch (error) {
    if (readId !== personalReadId || !validProfile(profile) || personalName(profile.name) !== name) return false;
    personalAvailable = false;
    console.error("Falha ao carregar repertório pessoal.", error);
    personalStatus(`Não foi possível sincronizar: ${error.message}. Exibindo a última cópia local; alterações exigem conexão.`);
    return false;
  }
}
async function updatePersonal(action, data) {
  if (!validProfile(profile)) { notify("Informe seu perfil antes de alterar o repertório."); return false; }
  if (personalBusy) { notify("Aguarde a operação anterior terminar."); return false; }
  if (!personalAvailable) { notify("Não foi possível sincronizar o repertório. Conecte-se e tente novamente."); return false; }
  const name = personalName(profile.name);
  personalReadId++;
  personalBusy = true;
  try {
    let updated;
    if (["personalSet", "personalRemove", "personalImportShared"].includes(action) &&
        !personalSessionEnabled(data.date, data.session)) throw new Error("Este turno não está ativo nesta data.");
    if (apiUrl) {
      const credentials = profile.role !== "member" ? await leaderCredentials() : {};
      const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, name, ...data, ...credentials }) });
      if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
      updated = await response.json();
      if (updated.error) {
        if (/acesso exclusivo do líder/i.test(updated.error)) clearLeaderSession();
        throw new Error(updated.error);
      }
      if (!validPersonal(updated, name)) throw new Error("Resposta inválida do serviço de repertórios.");
      if (action === "personalVotingPrompt" && !updated.votingPromptMonths?.includes(data.month)) {
        throw new Error("O serviço não confirmou o aviso. Atualize e reimplante o Apps Script.");
      }
    } else {
      updated = structuredClone(personal);
      if (action === "personalVotingPrompt") {
        if (profile.id !== data.memberId || !periodOpen(data.month)) throw new Error("A votação deste mês não está aberta.");
        const months = updated.votingPromptMonths || [];
        if (!months.includes(data.month)) months.push(data.month);
        updated.votingPromptMonths = months;
      } else {
        const day = updated.repertoires[data.date] || { morning: [], evening: [] };
        const entries = day[data.session];
        if (action === "personalSet") {
          const index = entries.findIndex(item => item.id === data.entry.id);
          if (index < 0) entries.push(data.entry); else entries[index] = data.entry;
        } else if (action === "personalRemove") {
          if (!entries.some(item => item.id === data.id)) throw new Error("Música não encontrada no repertório.");
          day[data.session] = entries.filter(item => item.id !== data.id);
        } else if (action === "personalImportShared") {
          const shared = data.entries;
          if (!shared.length) throw new Error("Não há músicas anteriores para copiar neste turno.");
          shared.forEach(entry => { if (!entries.some(item => item.id === entry.id)) entries.push(entry); });
        } else throw new Error("Ação inválida.");
        updated.repertoires[data.date] = day;
      }
      updated.version++;
      if (!validPersonal(updated, name)) throw new Error("Repertório inválido ou limite de músicas atingido.");
    }
    try { persist(personalKey(name), updated); }
    catch (error) {
      if (!apiUrl) throw error;
      if (validProfile(profile) && personalName(profile.name) === name) personal = updated;
      personalStatus("Alteração salva no serviço, mas não foi possível atualizar a cópia local.");
      notify("Alteração salva no serviço, mas não foi possível atualizar a cópia local.");
      return false;
    }
    if (validProfile(profile) && personalName(profile.name) === name) personal = updated;
    return true;
  } catch (error) {
    const label = action === "personalVotingPrompt" ? "aviso de votação" : "repertório";
    console.error(`Não foi possível salvar ${label}.`, error);
    notify(`Não foi possível salvar ${label}: ${error.message}`, "error");
    return false;
  } finally { personalBusy = false; }
}
function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function scheduleDates(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const [year, part] = month.split("-").map(Number);
  const dates = [];
  const date = new Date(year, part - 1, 1, 12);
  while (date.getMonth() === part - 1) {
    if (date.getDay() === 0 && date.getDate() < 29) dates.push(`${month}-${String(date.getDate()).padStart(2, "0")}`);
    date.setDate(date.getDate() + 1);
  }
  return [...new Set([...dates, ...schedule.dates.filter(item => item.startsWith(month))])].sort();
}
function dateLabel(date) {
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(year, month - 1, day, 12);
  const label = parsed.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
  return parsed.getDay() === 0 ? `${Math.ceil(day / 7)}º ${label}` : label;
}
function isFifthSunday(date) {
  return isSunday(date) && Number(date.slice(8, 10)) >= 29 && !schedule.dates.includes(date);
}
function rehearsalTime(date, session) {
  if (schedule.dates.includes(date)) return schedule.rehearsalTimes?.[date]?.[session];
  if (!isSunday(date)) return undefined;
  const ordinal = Math.ceil(Number(date.slice(8, 10)) / 7);
  if (ordinal === 5) return undefined;
  return session === "morning" ? "08:30" : ordinal % 2 ? "11:20" : "17:20";
}
function sessionEnabled(date, session) {
  if (schedule.dates.includes(date)) {
    const times = schedule.rehearsalTimes?.[date];
    return !times || !!times[session];
  }
  if (isFifthSunday(date)) return false;
  if (session === "morning") {
    const period = schedule.periods?.[date.slice(0, 7)];
    return period && !period.followMorningSetting ? true : schedule.morningEnabled === true;
  }
  return session === "evening";
}
function personalSessionEnabled(date, session) {
  if (!schedule.periods?.[date.slice(0, 7)] && !schedule.dates.includes(date) && !isFifthSunday(date)) return true;
  return sessionEnabled(date, session);
}
function shouldHighlightCult(now, memberId) {
  if (!memberId) return false;
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (!schedule.periods?.[date.slice(0, 7)]?.locked) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  return ["morning", "evening"].some(session => {
    if (!sessionEnabled(date, session) ||
        !(schedule.occupations?.[date]?.[session] || []).some(item => item.memberId === memberId)) return false;
    const time = rehearsalTime(date, session);
    if (!time || !/^\d{2}:\d{2}$/.test(time)) return false;
    const [hours, part] = time.split(":").map(Number);
    return hours < 24 && part < 60 && minutes >= hours * 60 + part - 60;
  });
}
function updateCultHighlight() {
  const highlighted = shouldHighlightCult(new Date(), profile?.id);
  const control = $("#nav-cult");
  control.classList.toggle("cult-highlight", highlighted);
  control.setAttribute("aria-label", highlighted ? "Modo Culto — ensaio agendado para hoje" : "Modo Culto");
}
function refreshCultHighlight() {
  updateCultHighlight();
  clearTimeout(cultHighlightTimer);
  const now = new Date();
  cultHighlightTimer = setTimeout(refreshCultHighlight, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshCultHighlight();
});
function memberRoles(member) {
  if (Array.isArray(member.instruments)) {
    const roles = [...member.instruments, ...(Array.isArray(member.vocals) ? member.vocals : (member.vocal ? [member.vocal] : []))];
    if (roles.length || !member.role) return roles;
  }
  return String(member.role || "").split(/[,;+]/).map(role => role.trim()).filter(Boolean);
}
function periodOpen(month) {
  const period = schedule.periods[month];
  return !!period && !period.locked && !period.votingClosed && period.start <= today() && today() <= period.end;
}
function maybeShowVotingPrompt() {
  if (!validProfile(profile) || !personalAvailable || votingScheduleActor !== profile.id || document.querySelector("dialog[open]")) return;
  const months = personal.votingPromptMonths;
  const month = Object.keys(schedule.periods).sort().find(item => periodOpen(item) &&
    !(months || []).includes(item) && !deferredVotingPrompts.has(`${profile.id}:${item}`));
  if (!month) return;
  if (apiUrl && !Array.isArray(months)) {
    if (!votingPromptUpgradeNotified) {
      votingPromptUpgradeNotified = true;
      notify("Atualize e reimplante o Apps Script para ativar os avisos de votação.", "warning");
    }
    return;
  }
  activeVotingPrompt = { month, memberId: profile.id };
  const [year, part] = month.split("-").map(Number);
  const label = new Date(year, part - 1, 1, 12).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  $("#voting-prompt-message").textContent = `A votação de ${label} está aberta. Você participará da escala neste mês?`;
  $("#voting-prompt-error").textContent = "";
  $("#voting-prompt-later").hidden = true;
  $("#voting-prompt-dialog").showModal();
}
async function answerVotingPrompt(participate) {
  const prompt = activeVotingPrompt;
  if (!prompt || personalBusy) return;
  const buttons = [$("#voting-prompt-yes"), $("#voting-prompt-no"), $("#voting-prompt-later")];
  buttons.forEach(control => { control.disabled = true; });
  try {
    const saved = await updatePersonal("personalVotingPrompt", prompt);
    if (!saved) {
      $("#voting-prompt-error").textContent = "Não foi possível salvar sua resposta. Verifique a conexão e tente novamente.";
      $("#voting-prompt-later").hidden = false;
      return;
    }
    $("#voting-prompt-dialog").close();
    activeVotingPrompt = null;
    if (profile?.id !== prompt.memberId) { notify("O perfil mudou. Atualize a escala antes de votar.", "warning"); return; }
    if (participate) {
      $("#schedule-month").value = prompt.month;
      setScheduleTab("dates");
      showPage("schedule");
      renderSchedule();
      await registerMember();
    }
  } finally { buttons.forEach(control => { control.disabled = false; }); }
}
$("#voting-prompt-yes").addEventListener("click", () => answerVotingPrompt(true));
$("#voting-prompt-no").addEventListener("click", () => answerVotingPrompt(false));
$("#voting-prompt-dialog").addEventListener("cancel", event => event.preventDefault());
$("#voting-prompt-later").addEventListener("click", () => {
  if (activeVotingPrompt) deferredVotingPrompts.add(`${activeVotingPrompt.memberId}:${activeVotingPrompt.month}`);
  activeVotingPrompt = null;
  $("#voting-prompt-dialog").close();
});
document.addEventListener("close", event => {
  if (event.target instanceof HTMLDialogElement && event.target.id !== "voting-prompt-dialog") {
    maybeShowVotingPrompt();
  }
}, true);
function votingClosedMessage(period) {
  if (period && !period.locked && period.end < today()) {
    return `Prazo de votação encerrado em ${period.end.split("-").reverse().join("/")}.`;
  }
  if (period && !period.locked && !period.votingClosed && period.start > today()) {
    return `Votação abre em ${period.start.split("-").reverse().join("/")}.`;
  }
  return "Votação fechada";
}
function scheduleStatus(message, type = "info") {
  const status = $("#schedule-status");
  status.textContent = message;
  status.dataset.type = type;
  status.classList.toggle("is-loading", type === "loading");
}
async function postSchedule(body) {
  const response = await fetch(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  return normalizeSchedule(result);
}
async function postAdmin(body) {
  if (!isManager()) throw new Error("Somente líder ou sublíder pode administrar cadastros.");
  if (!apiUrl) throw new Error("Configure o Apps Script para administrar cadastros compartilhados.");
  const credentials = await leaderCredentials();
  const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, ...credentials }) });
  if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
  const result = await response.json();
  if (result.error) {
    if (/acesso exclusivo do líder/i.test(result.error)) clearLeaderSession();
    if (/ação inválida/i.test(result.error)) throw new Error("Atualize e reimplante o Apps Script para administrar cadastros.");
    throw new Error(result.error);
  }
  return result;
}
function cacheSchedule(value) {
  if (!apiUrl || !isManager()) persist(KEYS.schedule, value);
  schedule = value;
}
async function loadSchedule() {
  if (!apiUrl) {
    scheduleStatus("Modo local: esta escala existe apenas neste aparelho. Configure o Apps Script para compartilhar.", "warning");
    votingScheduleActor = profile?.id || "";
    renderSchedule();
    maybeShowVotingPrompt();
    return true;
  }
  const readId = ++scheduleReadId;
  const actorId = profile?.id || "";
  const manager = isManager();
  votingScheduleActor = "";
  let loaded = false;
  scheduleStatus("Carregando a escala compartilhada…", "loading");
  try {
    let result;
    if (manager) result = await postAdmin({ action: "adminGetPlanning" });
    else {
      const url = new URL(apiUrl);
      if (profile?.id) url.searchParams.set("memberId", profile.id);
      const response = await fetch(url.href, { cache: "no-store" });
      if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
      result = await response.json();
    }
    if (readId !== scheduleReadId || profile?.id !== actorId || isManager() !== manager) return;
    if (result.error) throw new Error(result.error);
    scheduleSupportsRepertoires = Object.prototype.hasOwnProperty.call(result, "repertoires");
    scheduleSupportsDescriptions = Object.prototype.hasOwnProperty.call(result, "dateDescriptions");
    scheduleSupportsPlanning = Object.prototype.hasOwnProperty.call(result, "occupations") &&
      Object.prototype.hasOwnProperty.call(result, "availabilityBySession") &&
      Object.prototype.hasOwnProperty.call(result, "rehearsalTimes");
    scheduleSupportsSharedKeys = Object.prototype.hasOwnProperty.call(result, "sharedSongTransposes");
    scheduleSupportsPersonalSync = result.personalScheduleSync === true;
    scheduleSupportsMorningPolicy = result.morningPolicy === true;
    if (!scheduleSupportsPlanning) throw new Error("Atualize e reimplante o Apps Script para usar os horários de ensaio.");
    cacheSchedule(normalizeSchedule(result));
    schedulePlanningActor = manager ? actorId : "";
    votingScheduleActor = actorId;
    loaded = true;
    scheduleStatus(scheduleSupportsRepertoires ? "Escala compartilhada atualizada. Alterações exigem conexão." : "Atualize e reimplante o Apps Script antes de salvar repertórios ou perfis com vários vocais.", scheduleSupportsRepertoires ? "success" : "warning");
  } catch (error) {
    if (readId !== scheduleReadId || profile?.id !== actorId || isManager() !== manager) return;
    schedulePlanningActor = "";
    scheduleSupportsRepertoires = false;
    scheduleSupportsDescriptions = false;
    scheduleSupportsPlanning = false;
    scheduleSupportsSharedKeys = false;
    scheduleSupportsPersonalSync = false;
    scheduleSupportsMorningPolicy = false;
    console.error("Falha ao carregar escala compartilhada.", error);
    scheduleStatus(`Sem acesso à escala compartilhada: ${error.message}. Exibindo a última cópia local; alterações não serão enviadas offline.`, "error");
  }
  renderSchedule();
  refreshNextServiceCard();
  if (loaded) maybeShowVotingPrompt();
  return loaded;
}
function prepareLocalPublishedRepertoires(next) {
  const months = Object.keys(next.periods).filter(month => next.periods[month].locked && !schedule.periods[month]?.locked);
  const changes = new Map();
  for (const date of Object.keys(next.occupations)) {
    if (!months.includes(date.slice(0, 7))) continue;
    for (const session of ["morning", "evening"]) {
      if (!sessionEnabled(date, session)) continue;
      const entries = (next.sharedSongs[date]?.[session] || []).map(id => ({
        id, transpose: next.sharedSongTransposes[date]?.[session]?.[id] ?? 0, capo: 0
      }));
      for (const occupation of next.occupations[date][session]) {
        const member = next.members.find(item => item.id === occupation.memberId);
        if (!member) throw new Error("Integrante escalado não encontrado na equipe.");
        const key = personalKey(member.name);
        if (!changes.has(key)) {
          const previous = readStored(key, null);
          if (!validPersonal(previous, member.name) || previous.profile?.id !== member.id) {
            throw new Error(`O repertório local de ${member.name} não está disponível neste aparelho.`);
          }
          changes.set(key, { key, previous, updated: structuredClone(previous) });
        }
        const account = changes.get(key).updated;
        const day = account.repertoires[date] || { morning: [], evening: [] };
        day[session] = entries.map(entry => ({ ...entry }));
        account.repertoires[date] = day;
        account.version++;
      }
    }
  }
  return [...changes.values()];
}
async function updateSchedule(kind, data) {
  if (scheduleBusy) { notify("Aguarde a operação anterior terminar.", "warning"); return false; }
  scheduleBusy = true;
  const actorId = profile?.id;
  const manager = isManager();
  scheduleReadId++;
  try {
    let updated;
    if (apiUrl) {
      if (!scheduleSupportsPlanning) throw new Error("Atualize e reimplante o Apps Script e conecte-se à escala antes de salvar.");
      const credentials = manager ? await leaderCredentials() : {};
      try {
        updated = await postSchedule({ action: kind, ...data, ...credentials });
      } catch (error) {
        if (kind === "addRepertoire" && /ação inválida/i.test(error.message)) throw new Error("Atualize e reimplante o Apps Script para permitir adições por membros.");
        if (/acesso exclusivo do líder/i.test(error.message)) clearLeaderSession();
        throw error;
      }
    } else {
      updated = normalizeSchedule(structuredClone(schedule));
      if (kind === "register") {
        updated.members = [...updated.members.filter(member => member.id !== data.member.id), data.member];
      } else if (kind === "availabilitySession") {
        const votes = updated.availabilityBySession[data.memberId] || { morning: [], evening: [] };
        const values = new Set(votes[data.session] || []);
        if (data.available) values.add(data.date); else values.delete(data.date);
        votes[data.session] = [...values].sort();
        updated.availabilityBySession[data.memberId] = votes;
      } else if (kind === "addRepertoire") {
        const existing = updated.repertoires[data.date] || { morning: [], evening: [] };
        if (existing[data.session].some(entry => entry.id === data.entry.id)) throw new Error("A música já está neste turno.");
        existing[data.session].push(data.entry);
        updated.repertoires[data.date] = existing;
      } else if (kind === "save") {
        updated = normalizeSchedule(data.schedule);
      }
      updated.version++;
    }
    if (kind === "save" && scheduleSupportsSharedKeys &&
        !Object.prototype.hasOwnProperty.call(updated, "sharedSongTransposes")) {
      throw new Error("O serviço não confirmou os tons da escala. Atualize e reimplante o Apps Script.");
    }
    if (profile?.id !== actorId || isManager() !== manager) throw new Error("O perfil mudou durante a operação; ela pode ter sido salva. Atualize a escala.");
    const localChanges = !apiUrl && kind === "save" ? prepareLocalPublishedRepertoires(updated) : [];
    const applied = [];
    try {
      for (const change of localChanges) { persist(change.key, change.updated); applied.push(change); }
      cacheSchedule(updated);
    } catch (error) {
      try { for (const change of applied) persist(change.key, change.previous); }
      catch (restoreError) { throw new Error(`Não foi possível restaurar os repertórios locais: ${restoreError.message}. Erro original: ${error.message}`); }
      throw error;
    }
    const ownChange = localChanges.find(change => change.key === personalKey(profile.name));
    if (ownChange) personal = ownChange.updated;
    schedulePlanningActor = manager ? actorId : "";
    scheduleStatus(apiUrl ? "Escala compartilhada atualizada." : "Modo local: alterações ficam somente neste aparelho.", "success");
    renderSchedule();
    maybeShowVotingPrompt();
    return true;
  } catch (error) {
    console.error("Não foi possível salvar escala.", error);
    scheduleStatus(`Não foi possível salvar a alteração: ${error.message}`, "error");
    notify(`Não foi possível salvar: ${error.message}`, "error");
    if (apiUrl) await loadSchedule();
    return false;
  } finally { scheduleBusy = false; }
}
async function registerMember() {
  const member = { id: profile.id, name: profile.name, instruments: profile.instruments, vocals: profile.vocals };
  const old = schedule.members.find(item => item.id === member.id);
  if (old && JSON.stringify({ id: old.id, name: old.name, instruments: old.instruments, vocals: old.vocals }) === JSON.stringify(member)) return true;
  const registered = await updateSchedule("register", { member });
  if (registered) notify("Seu perfil foi adicionado à equipe da escala.", apiUrl ? "success" : "warning");
  return registered;
}
async function saveAdmin(mutator) {
  if (!isManager()) return false;
  if (apiUrl && schedulePlanningActor !== profile.id) {
    await loadSchedule();
    if (schedulePlanningActor !== profile.id) {
      notify("Não foi possível carregar o planejamento atualizado para este perfil.", "error");
      return false;
    }
  }
  const next = structuredClone(schedule);
  mutator(next);
  return updateSchedule("save", { expectedVersion: schedule.version, schedule: next });
}
async function withButtonBusy(buttonElement, pendingText, action, restoreText) {
  if (buttonElement.disabled) return false;
  const originalText = buttonElement.textContent;
  buttonElement.disabled = true;
  buttonElement.classList.add("is-loading");
  buttonElement.setAttribute("aria-busy", "true");
  buttonElement.textContent = pendingText;
  try {
    return await action();
  } finally {
    buttonElement.disabled = false;
    buttonElement.classList.remove("is-loading");
    buttonElement.removeAttribute("aria-busy");
    buttonElement.textContent = restoreText ? restoreText() : originalText;
  }
}
async function runScheduleAction(buttonElement, pendingText, successText, action, restoreText) {
  return withButtonBusy(buttonElement, pendingText, async () => {
    notify(pendingText, "loading");
    const saved = await action();
    if (saved) {
      const message = apiUrl ? `${successText} Sincronizado com a equipe.` : `${successText} Salvo apenas neste aparelho.`;
      scheduleStatus(message, apiUrl ? "success" : "warning");
      notify(message, apiUrl ? "success" : "warning");
    } else if ($("#toast").dataset.type === "loading") {
      notify("Não foi possível concluir esta ação. Confira sua permissão e tente novamente.", "error");
    }
    return saved;
  }, restoreText);
}
function rolePriority(member, role) {
  const order = INSTRUMENTS.includes(role) ? member.instruments : (member.vocals || (member.vocal ? [member.vocal] : []));
  const index = Array.isArray(order) ? order.indexOf(role) : -1;
  return index < 0 ? 999 : index;
}
function createScheduleSuggestion(month) {
  const dates = scheduleDates(month).filter(date => date >= today());
  const counts = Object.fromEntries(schedule.members.map(member => [member.id, 0]));
  const assignments = {};
  const occupations = {};
  for (const date of dates) {
    occupations[date] = {};
    for (const session of ["morning", "evening"]) {
      if (!sessionEnabled(date, session)) { occupations[date][session] = []; continue; }
      const candidates = schedule.members.filter(member =>
        (schedule.availabilityBySession[member.id]?.[session] || []).includes(date));
      const selected = new Map();
      const usedRoles = new Set();
      for (const [roles, field] of [[INSTRUMENTS, "instrument"], [VOCALS, "vocal"]]) {
        const availableRoles = roles.filter(role => candidates.some(member => memberRoles(member).includes(role)));
        availableRoles.sort((a, b) => candidates.filter(member => memberRoles(member).includes(a)).length -
          candidates.filter(member => memberRoles(member).includes(b)).length);
        for (const role of availableRoles) {
          if (usedRoles.has(role)) continue;
          const eligible = candidates.filter(member => !selected.get(member.id)?.[field] && memberRoles(member).includes(role))
            .sort((a, b) => rolePriority(a, role) - rolePriority(b, role) ||
              counts[a.id] - counts[b.id] || a.name.localeCompare(b.name, "pt-BR"));
          if (!eligible.length) continue;
          const member = eligible[0];
          if (!selected.has(member.id)) {
            selected.set(member.id, { memberId: member.id, instrument: "", vocal: "" });
            counts[member.id]++;
          }
          selected.get(member.id)[field] = role;
          usedRoles.add(role);
        }
      }
      occupations[date][session] = [...selected.values()];
    }
    assignments[date] = [...new Set(["morning", "evening"].flatMap(session =>
      occupations[date][session].map(item => item.memberId)))];
  }
  const assignedDateCount = dates.filter(date => assignments[date].length > 0).length;
  return {
    month,
    dates,
    assignments,
    occupations,
    assignedDateCount,
    emptyDates: dates.filter(date => assignments[date].length === 0),
    assignmentCount: Object.values(assignments).reduce((sum, ids) => sum + ids.length, 0)
  };
}
function renderScheduleSuggestion(suggestion) {
  const [year, month] = suggestion.month.split("-").map(Number);
  const monthLabel = new Date(year, month - 1, 1, 12).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  $("#suggestion-title").textContent = `Sugestão — ${monthLabel}`;
  const complete = suggestion.dates.length > 0 && suggestion.emptyDates.length === 0;
  $("#suggestion-summary").textContent = !suggestion.dates.length
    ? "Não há datas futuras neste mês para sugerir."
    : suggestion.assignmentCount
      ? `${suggestion.assignedDateCount} de ${suggestion.dates.length} datas futuras com equipe · ${suggestion.assignmentCount} ${suggestion.assignmentCount === 1 ? "participação" : "participações"} sugeridas.`
      : "Nenhuma equipe foi sugerida para as datas futuras.";
  $("#suggestion-summary").dataset.type = suggestion.assignmentCount ? (complete ? "success" : "warning") : "error";
  $("#suggestion-guidance").textContent = !suggestion.dates.length
    ? "As datas passadas são preservadas. Selecione outro mês para gerar uma nova sugestão."
    : suggestion.assignmentCount
      ? (suggestion.emptyDates.length
      ? `${suggestion.emptyDates.length} ${suggestion.emptyDates.length === 1 ? "data ficou" : "datas ficaram"} sem equipe. Revise as disponibilidades antes de aplicar.`
      : "Confira os nomes abaixo. A escala atual só será alterada quando você aplicar a sugestão.")
      : "Ninguém marcou disponibilidade nas datas futuras. Abra a votação e peça que a equipe marque os dias em que pode servir.";
  const preview = $("#suggestion-preview-list");
  preview.replaceChildren();
  const members = new Map(schedule.members.map(member => [member.id, member]));
  for (const date of suggestion.dates) {
    const row = element("div", "suggestion-preview-row");
    const header = element("div", "suggestion-preview-heading");
    header.append(element("strong", "", dateLabel(date)));
    if (schedule.dates.includes(date)) header.append(element("span", "date-kind", "Data especial"));
    row.append(header);
    const turns = element("div", "suggestion-turns");
    for (const [session, label] of [["morning", "Manhã"], ["evening", "Noite"]]) {
      if (!sessionEnabled(date, session)) continue;
      const turn = element("section", "suggestion-turn");
      turn.append(element("h4", "suggestion-turn-title", `${session === "morning" ? "☀" : "☾"} ${label}`));
      const entries = suggestion.occupations[date][session];
      if (!entries.length) {
        turn.append(element("p", "suggestion-empty", "Nenhuma pessoa sugerida."));
      } else {
        const people = element("div", "suggestion-people");
        for (const item of entries) {
          const person = element("div", "suggestion-person");
          const memberName = members.get(item.memberId)?.name || "Cadastro não encontrado";
          const rolesText = [item.instrument, item.vocal].filter(Boolean).join(", ");
          person.append(element("strong", "suggestion-person-name", `${memberName}${rolesText ? ` - ${rolesText}` : ""}`));
          people.append(person);
        }
        turn.append(people);
      }
      turns.append(turn);
    }
    row.append(turns);
    preview.append(row);
  }
  const applyButton = $("#apply-schedule-suggestion");
  $("#suggestion-save-error").hidden = true;
  $("#suggestion-save-error").textContent = "";
  applyButton.disabled = suggestion.assignmentCount === 0;
  applyButton.textContent = suggestion.assignmentCount ? "Aplicar e substituir equipes" : "Sem equipe para aplicar";
}
function roleIcon(role) {
  if (VOCALS.includes(role)) return "🎤";
  if (role === "Teclado") return "🎹";
  if (role === "Bateria") return "🥁";
  if (role === "Flauta") return "🎵";
  return "🎸";
}
function updateDateAssignments(next, date) {
  const day = next.occupations[date] || {};
  next.assignments[date] = [...new Set(["morning", "evening"].flatMap(session =>
    (day[session] || []).map(item => item.memberId)))];
}
function renderTurnTeam(date, session, members, editable) {
  const section = element("section", "schedule-turn");
  section.append(element("h4", "", session === "morning" ? "☀ Manhã" : "☾ Noite"));
  section.append(element("p", "hint", `Ensaio: ${rehearsalTime(date, session) || "horário não informado"}`));
  const entries = schedule.occupations[date]?.[session] || [];
  const list = element("div", "occupation-list");
  for (const role of [...INSTRUMENTS, ...VOCALS]) {
    const names = entries.filter(item => item.instrument === role || item.vocal === role)
      .map(item => members.get(item.memberId)?.name || "Cadastro não encontrado");
    if (!names.length) continue;
    const line = element("div", "occupation-line");
    const icon = element("span", "occupation-icon", roleIcon(role));
    icon.setAttribute("aria-hidden", "true");
    const people = element("span", "occupation-names");
    names.forEach(name => people.append(element("span", "occupation-person", name)));
    line.append(icon, element("strong", "", role), people);
    list.append(line);
  }
  section.append(list.childElementCount ? list : element("p", "occupation-empty", "Nenhuma ocupação definida neste turno."));
  if (editable) {
    const voteSession = session;
    const available = schedule.members.filter(member =>
      (schedule.availabilityBySession[member.id]?.[voteSession] || []).includes(date));
    section.append(element("p", "hint", `Votaram disponíveis: ${available.map(member => member.name).join(", ") || "ninguém"}.`));
    const editor = element("details", "occupation-editor");
    const editorKey = `${date}:${session}`;
    editor.open = openScheduleEditors.has(editorKey);
    editor.addEventListener("toggle", () => {
      if (editor.open) openScheduleEditors.add(editorKey);
      else openScheduleEditors.delete(editorKey);
    });
    editor.append(element("summary", "", "Ajustar ocupações"));
    if (!available.length) editor.append(element("p", "hint", "Ninguém marcou disponibilidade neste turno."));
    if (entries.some(item => !available.some(member => member.id === item.memberId))) {
      editor.append(element("p", "hint", "Ocupações já salvas de pessoas sem voto permanecem na escala. Para ajustá-las, reabra a votação e peça que marquem disponibilidade."));
    }
    for (const member of available) {
      const current = entries.find(item => item.memberId === member.id) || { instrument: "", vocal: "" };
      const line = element("div", "occupation-editor-row");
      const label = element("strong", "", member.name);
      const instrument = document.createElement("select");
      const vocal = document.createElement("select");
      instrument.setAttribute("aria-label", `Instrumento de ${member.name} em ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
      vocal.setAttribute("aria-label", `Vocal de ${member.name} em ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
      instrument.append(new Option("Sem instrumento", ""), ...INSTRUMENTS.map(role => new Option(role, role)));
      vocal.append(new Option("Sem vocal", ""), ...VOCALS.map(role => new Option(role, role)));
      instrument.value = current.instrument || "";
      vocal.value = current.vocal || "";
      const save = async () => {
        const instrumentValue = instrument.value;
        const vocalValue = vocal.value;
        instrument.disabled = true; vocal.disabled = true;
        const ok = await saveAdmin(next => {
          const day = next.occupations[date] || { morning: [], evening: [] };
          day[session] = (day[session] || []).filter(item => item.memberId !== member.id);
          if (instrumentValue || vocalValue) day[session].push({ memberId: member.id, instrument: instrumentValue, vocal: vocalValue });
          next.occupations[date] = day;
          updateDateAssignments(next, date);
        });
        if (!ok) renderSchedule();
      };
      instrument.addEventListener("change", save);
      vocal.addEventListener("change", save);
      line.append(label, instrument, vocal);
      editor.append(line);
    }
    section.append(editor);
    section.append(renderProgramEditor(date, session));
  }
  return section;
}
function validSharedLink(value) {
  if (!value) return true;
  try { return value.length <= 2000 && new URL(value).protocol === "https:"; }
  catch (error) { return false; }
}
function configureSharedKeySelect(select, song, steps = 0) {
  select.replaceChildren();
  select.disabled = !scheduleSupportsSharedKeys || !song || !song.key || !KEY.test(song.key);
  if (!scheduleSupportsSharedKeys) select.append(new Option("Atualize o Apps Script para definir o tom", ""));
  else if (!song) select.append(new Option("Escolha uma música primeiro", ""));
  else if (!song.key || !KEY.test(song.key)) select.append(new Option("Tom original não informado no catálogo", ""));
  else {
    for (let offset = 0; offset < 12; offset++) select.append(new Option(transposeKey(song.key, offset), String(offset)));
    select.value = String(steps);
  }
}
function setSharedTranspose(next, date, session, id, steps) {
  const day = next.sharedSongTransposes[date] || { morning: {}, evening: {} };
  const values = day[session] || {};
  Object.defineProperty(values, id, { value: steps, enumerable: true, writable: true, configurable: true });
  day[session] = values;
  next.sharedSongTransposes[date] = day;
}
function renderProgramEditor(date, session) {
  const box = element("div", "program-editor");
  box.append(element("strong", "", "Músicas do turno"));
  if (!scheduleSupportsSharedKeys) box.append(element("p", "hint", "Atualize e reimplante o Apps Script para salvar os tons da escala."));
  const details = schedule.programDetails?.[date]?.[session] || { prelude: "", postlude: "" };
  const prelude = document.createElement("input");
  const postlude = document.createElement("input");
  prelude.type = postlude.type = "text";
  prelude.maxLength = postlude.maxLength = 250;
  prelude.placeholder = "Ex.: mensagem de abertura";
  postlude.placeholder = "Ex.: aviso e oração";
  prelude.value = details.prelude || "";
  postlude.value = details.postlude || "";
  prelude.setAttribute("aria-label", `Pré-lúdio de ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
  postlude.setAttribute("aria-label", `Pós-lúdio de ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
  const preludeLabel = element("label", "", "Pré-lúdio");
  const postludeLabel = element("label", "", "Pós-lúdio");
  preludeLabel.append(prelude);
  postludeLabel.append(postlude);
  box.append(preludeLabel, postludeLabel);
  box.append(button("Salvar pré-lúdio e pós-lúdio", "subtle", async event => {
    await runScheduleAction(event.currentTarget, "Salvando programação…", "Pré-lúdio e pós-lúdio salvos.",
      () => saveAdmin(next => {
        const day = next.programDetails[date] || { morning: { prelude: "", postlude: "" }, evening: { prelude: "", postlude: "" } };
        day[session] = { prelude: prelude.value.trim(), postlude: postlude.value.trim() };
        next.programDetails[date] = day;
      }));
  }));
  const ids = schedule.sharedSongs[date]?.[session] || [];
  for (const [songIndex, id] of ids.entries()) {
    const song = songs.find(item => item.id === id);
    const item = element("div", "program-song");
    item.append(element("strong", "", song?.title || `Música indisponível (${id})`));
    if (songIndex > 0) item.append(button("↑ Subir", "subtle", async event => {
      await runScheduleAction(event.currentTarget, "Reordenando…", "Ordem atualizada.",
        () => saveAdmin(next => {
          const list = next.sharedSongs[date][session];
          [list[songIndex - 1], list[songIndex]] = [list[songIndex], list[songIndex - 1]];
        }));
    }));
    if (songIndex < ids.length - 1) item.append(button("↓ Descer", "subtle", async event => {
      await runScheduleAction(event.currentTarget, "Reordenando…", "Ordem atualizada.",
        () => saveAdmin(next => {
          const list = next.sharedSongs[date][session];
          [list[songIndex], list[songIndex + 1]] = [list[songIndex + 1], list[songIndex]];
        }));
    }));
    const keyLabel = element("label", "", "Tom da escala");
    const keySelect = document.createElement("select");
    keySelect.setAttribute("aria-label", `Tom de ${song?.title || id} em ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
    configureSharedKeySelect(keySelect, song, sharedProgramEntry(date, session, id).transpose);
    keySelect.addEventListener("change", async () => {
      const steps = Number(keySelect.value);
      keySelect.disabled = true;
      const saved = await saveAdmin(next => setSharedTranspose(next, date, session, id, steps));
      if (!saved) renderSchedule();
    });
    keyLabel.append(keySelect);
    const youtube = document.createElement("input");
    const slides = document.createElement("input");
    youtube.type = slides.type = "url";
    youtube.placeholder = "Link HTTPS do YouTube";
    slides.placeholder = "Link HTTPS dos slides";
    youtube.setAttribute("aria-label", `Link de vídeo: ${song?.title || id}`);
    slides.setAttribute("aria-label", `Link dos slides: ${song?.title || id}`);
    youtube.value = schedule.songLinks[id]?.youtube || "";
    slides.value = schedule.songLinks[id]?.slides || "";
    const saveLinks = button("Salvar links", "subtle", async event => {
      const video = youtube.value.trim();
      const slide = slides.value.trim();
      if (!validSharedLink(video) || !validSharedLink(slide)) { notify("Informe links HTTPS válidos ou deixe o campo vazio.", "warning"); return; }
      await runScheduleAction(event.currentTarget, "Salvando links…", "Links salvos.",
        () => saveAdmin(next => { next.songLinks[id] = { youtube: video, slides: slide }; }));
    });
    const remove = button("Remover música", "subtle", async event => {
      await runScheduleAction(event.currentTarget, "Removendo música…", "Música removida.",
        () => saveAdmin(next => {
          next.sharedSongs[date][session] = next.sharedSongs[date][session].filter(itemId => itemId !== id);
          if (next.sharedSongTransposes[date]?.[session]) delete next.sharedSongTransposes[date][session][id];
        }));
    });
    item.append(keyLabel, youtube, slides, saveLinks, remove);
    box.append(item);
  }
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Adicionar música para ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
  select.append(new Option("Escolha uma música…", ""));
  songs.filter(song => !ids.includes(song.id)).forEach(song => select.append(new Option(song.title, song.id)));
  const keyLabel = element("label", "", "Tom da escala");
  const keySelect = document.createElement("select");
  keySelect.setAttribute("aria-label", `Tom da música a adicionar em ${dateLabel(date)} ${session === "morning" ? "manhã" : "noite"}`);
  configureSharedKeySelect(keySelect, null);
  select.addEventListener("change", () => configureSharedKeySelect(keySelect, songs.find(song => song.id === select.value)));
  keyLabel.append(keySelect);
  const add = button("Adicionar música", "subtle", async event => {
    if (!select.value) { notify("Escolha uma música.", "warning"); return; }
    const id = select.value;
    const steps = keySelect.disabled ? null : Number(keySelect.value);
    await runScheduleAction(event.currentTarget, "Adicionando música…", "Música adicionada.", () => saveAdmin(next => {
      const day = next.sharedSongs[date] || { morning: [], evening: [] };
      day[session] = [...(day[session] || []), id];
      next.sharedSongs[date] = day;
      if (steps !== null) setSharedTranspose(next, date, session, id, steps);
    }));
  });
  box.append(select, keyLabel, add);
  return box;
}
function renderSchedule() {
  updateCultHighlight();
  if (typeof refreshNextServiceCard === "function") refreshNextServiceCard();
  if (!validProfile(profile)) return;
  const month = $("#schedule-month").value;
  const period = schedule.periods[month];
  $("#period-start").value = period?.start || "";
  $("#period-end").value = period?.end || "";
  $("#close-voting").textContent = period?.votingClosed ? "Reabrir votação" : "Encerrar votação";
  $("#close-voting").disabled = !!period?.locked;
  $("#reopen-expired-voting").hidden = !period || period.locked || period.votingClosed || period.end >= today();
  $("#lock-schedule").textContent = period?.locked ? "Reabrir planejamento" : "Publicar escala";
  $("#morning-policy-controls").hidden = !isManager() || profile.role !== "admin";
  $("#toggle-morning-policy").textContent = schedule.morningEnabled ? "Desativar manhã nos novos meses" : "Ativar manhã nos novos meses";
  $("#copy-schedule-morning").hidden = !scheduleDates(month).some(date => sessionEnabled(date, "morning"));
  const members = new Map(schedule.members.map(member => [member.id, member]));
  const list = $("#schedule-dates");
  list.replaceChildren();
  const visibleDates = scheduleDates(month);
  if (!visibleDates.length) list.append(element("p", "hint", "Não há datas cadastradas neste mês."));
  for (const date of visibleDates) {
    const row = element("div", "schedule-day");
    if (date < today() && row.classList) row.classList.add("is-past");
    const specialDate = schedule.dates.includes(date);
    if (specialDate) row.classList.add("is-special");
    const header = element("div", "schedule-day-header");
    const details = element("div", "schedule-day-details");
    details.id = `schedule-day-details-${date}`;
    const canView = isManager() || period?.locked === true;
    details.hidden = !canView || !expandedScheduleDates.has(date);
    const toggle = button("", "schedule-day-toggle", () => {
      if (details.hidden) expandedScheduleDates.add(date);
      else expandedScheduleDates.delete(date);
      details.hidden = !expandedScheduleDates.has(date);
      toggle.setAttribute("aria-expanded", String(!details.hidden));
    });
    toggle.setAttribute("aria-controls", details.id);
    toggle.setAttribute("aria-expanded", String(!details.hidden));
    toggle.disabled = !canView;
    const title = element("span", "schedule-day-title");
    title.append(element("strong", "", dateLabel(date)));
    if (schedule.dateDescriptions[date]) title.append(element("span", "schedule-day-description", schedule.dateDescriptions[date]));
    toggle.append(title);
    header.append(toggle);
    if (specialDate) header.append(element("span", "date-kind", "Data especial"));
    if (specialDate && isManager() && !period?.locked) {
      header.append(button("Editar descrição", "subtle", async event => {
        if (!scheduleSupportsDescriptions) { notify("Atualize e reimplante o Apps Script para salvar descrições.", "warning"); return; }
        const description = prompt("Descrição da data especial (até 250 caracteres):", schedule.dateDescriptions[date] || "");
        if (description === null) return;
        if (description.length > 250) { notify("A descrição deve ter no máximo 250 caracteres.", "warning"); return; }
        await runScheduleAction(event.currentTarget, "Salvando descrição…", "Descrição atualizada.",
          () => saveAdmin(next => {
            if (description.trim()) next.dateDescriptions[date] = description.trim();
            else delete next.dateDescriptions[date];
          }));
      }));
    }
    if (canView) header.append(button("Repertório", "subtle", () => {
      $("#repertoire-date").value = date;
      repertoireReturnToSchedule = true;
      showPage("repertoire");
      renderSetlist();
    }));
    if (schedule.dates.includes(date) && isManager()) {
      header.append(button("Remover data", "subtle", async event => {
        if (!confirm("Remover esta data especial e sua escala?")) return;
        await runScheduleAction(event.currentTarget, "Removendo data…", "Data especial removida.",
          () => saveAdmin(next => {
            next.dates = next.dates.filter(item => item !== date);
            if (isSunday(date)) updateDateAssignments(next, date); else delete next.assignments[date];
            delete next.dateDescriptions[date]; delete next.rehearsalTimes[date];
          }));
      }));
    }
    row.append(header);
    if (specialDate && isManager() && !period?.locked) {
      const editor = element("details", "special-time-editor");
      editor.append(element("summary", "", "Definir horários de ensaio"));
      editor.append(element("p", "hint", "Preencha ao menos um horário. Um turno vazio fica desativado; seus dados anteriores são preservados."));
      const inputs = {};
      for (const [session, label] of [["morning", "Manhã"], ["evening", "Noite"]]) {
        const field = element("label", "", `${label} `);
        const input = document.createElement("input");
        input.type = "time";
        input.value = schedule.rehearsalTimes?.[date]?.[session] || "";
        input.setAttribute("aria-label", `Ensaio ${label.toLowerCase()} em ${dateLabel(date)}`);
        field.append(input);
        inputs[session] = input;
        editor.append(field);
      }
      editor.append(button("Salvar horários", "subtle", async event => {
        const times = { morning: inputs.morning.value, evening: inputs.evening.value };
        if (!times.morning && !times.evening) { notify("Informe o horário de pelo menos um turno.", "warning"); return; }
        await runScheduleAction(event.currentTarget, "Salvando horários…", "Horários salvos.",
          () => saveAdmin(next => { next.rehearsalTimes[date] = times; }));
      }));
      row.append(editor);
    }
    if (specialDate && !schedule.rehearsalTimes?.[date]) row.append(element("p", "hint", "Horários de ensaio ainda não informados."));
    if (canView) {
      details.append(element("strong", "schedule-team-heading", "Ocupações"));
      const turns = element("div", "schedule-turns");
      for (const session of ["morning", "evening"]) {
        if (sessionEnabled(date, session)) turns.append(renderTurnTeam(date, session, members, isManager() && !period?.locked));
      }
      details.append(turns);
    }
    row.append(details);
    const votingOpen = periodOpen(month);
    const votes = element("div", "schedule-votes");
    for (const [session, label] of [["morning", "Manhã"], ["evening", "Noite"]]) {
      if (!sessionEnabled(date, session)) continue;
      const availability = element("label", "choices");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = (schedule.availabilityBySession[profile.id]?.[session] || []).includes(date);
      input.disabled = !votingOpen;
      input.addEventListener("change", async () => {
        const selected = input.checked;
        input.disabled = true;
        notify("Salvando disponibilidade…", "loading");
        const updated = await registerMember() && await updateSchedule("availabilitySession", { memberId: profile.id, date, session, available: selected });
        if (!updated) renderSchedule();
        else notify("Disponibilidade atualizada.", apiUrl ? "success" : "warning");
      });
      availability.append(input, document.createTextNode(`${label} · ensaio ${rehearsalTime(date, session) || "a definir"}`));
      votes.append(availability);
    }
    row.append(votes);
    if (!votingOpen) row.append(element("p", "hint", votingClosedMessage(period)));
    if (!canView) row.append(element("p", "hint", "Ocupações e músicas aparecem após a publicação da escala."));
    row.addEventListener("click", event => {
      if (!event.target.closest("button, input, select, label, a, .schedule-day-details, .special-time-editor")) toggle.click();
    });
    list.append(row);
  }
  renderTeamManagement();
}
async function removeScheduleMember(member, buttonElement) {
  if (!confirm(`Remover ${member.name} da escala?`)) return;
  await runScheduleAction(buttonElement, "Removendo membro…", "Membro removido da escala.", () => saveAdmin(next => {
    next.members = next.members.filter(item => item.id !== member.id);
    delete next.availability[member.id];
    Object.keys(next.assignments).forEach(date => { next.assignments[date] = next.assignments[date].filter(id => id !== member.id); });
  }));
}
function renderTeamManagement() {
  const list = $("#team-management-list");
  list.replaceChildren();
  $("#team-management-status").textContent = adminUsersMessage;
  const toggleInactive = $("#toggle-inactive-users");
  toggleInactive.hidden = !adminUsersLoaded;
  const inactiveCount = adminUsers.filter(user => !user.active).length;
  const toggleIcon = toggleInactive.querySelector(".inactive-icon");
  const inactiveBadge = $("#inactive-users-count");
  if (toggleIcon) toggleIcon.textContent = showInactiveUsers ? "◉" : "◌";
  if (inactiveBadge) {
    inactiveBadge.textContent = String(inactiveCount);
    inactiveBadge.hidden = inactiveCount === 0;
  }
  toggleInactive.title = showInactiveUsers ? "Ocultar desativados" : `Mostrar desativados (${inactiveCount})`;
  toggleInactive.setAttribute("aria-label", toggleInactive.title);
  toggleInactive.setAttribute("aria-pressed", String(showInactiveUsers));
  const listedMembers = new Set(adminUsersLoaded ? adminUsers.map(user => user.profile.id) : []);
  const entries = adminUsersLoaded ? adminUsers.filter(user => user.active || showInactiveUsers).map(user => {
    const member = schedule.members.find(item => item.id === user.profile.id) || null;
    return { user, member };
  }) : [];
  schedule.members.forEach(member => {
    if (!listedMembers.has(member.id)) entries.push({ user: null, member });
  });
  entries.sort((a, b) => (a.user?.name || a.member?.name || "").localeCompare(b.user?.name || b.member?.name || "", "pt-BR"));
  if (!entries.length) {
    list.append(element("p", "hint", adminUsersLoaded ? "Nenhum cadastro ativo ou membro na escala." : "Nenhum membro na escala ainda."));
    return;
  }
  for (const { user, member } of entries) {
    const name = user?.name || member.name;
    const roles = user
      ? [...user.profile.instruments, ...user.profile.vocals].join(", ") || "Sem função"
      : memberRoles(member).join(", ") || "Sem função";
    const row = element("div", "member-line team-management-row");
    const identity = element("div", "team-person");
    identity.append(element("strong", "", name), element("span", "hint", roles));
    if (user) identity.append(element("span", "team-state team-state-pending", user.profile.role === "admin" ? "Líder" : user.profile.role === "subleader" ? "Sublíder" : "Membro"));
    const state = !user ? adminUsersLoaded ? "Na escala · cadastro não localizado" : "Na escala"
      : !user.active ? "Cadastro inativo"
        : member ? "Na escala" : "Cadastro ativo · fora da escala";
    const stateClass = !user || (user.active && member) ? "team-state-on"
      : user.active ? "team-state-pending" : "team-state-off";
    row.append(identity, element("span", `team-state ${stateClass}`, state));
    const actions = element("div", "team-actions");
    if (user && (user.profile.role !== "admin" || profile?.role === "admin")) {
      const editAction = button("✎", "team-icon-action", () => openAdminUserEditor(user));
      editAction.setAttribute("aria-label", `Editar perfil de ${name}`);
      editAction.title = "Editar perfil";
      actions.append(editAction);
      if (user.profile.role !== "admin" || profile?.role === "admin") {
        const statusAction = button(user.active ? "⊘" : "✓", "team-icon-action", event =>
          setAdminUserActive(user, !user.active, event.currentTarget));
        statusAction.setAttribute("aria-label", user.active ? `Desativar cadastro de ${name}` : `Reativar cadastro de ${name}`);
        statusAction.title = user.active ? "Desativar cadastro" : "Reativar cadastro";
        actions.append(statusAction);
      }
    } else if (!user && adminUsersLoaded && isManager()) {
      const removeAction = button("×", "team-icon-action team-icon-danger", event => removeScheduleMember(member, event.currentTarget));
      removeAction.setAttribute("aria-label", `Remover ${name} da escala`);
      removeAction.title = "Remover da escala";
      actions.append(removeAction);
    }
    if (actions.childElementCount) row.append(actions);
    list.append(row);
  }
}
async function loadAdminUsers() {
  while (adminUsersLoading) await adminUsersLoading;
  if (!isManager()) return;
  let release;
  adminUsersLoading = new Promise(resolve => { release = resolve; });
  const actorId = profile.id;
  try {
    adminUsersMessage = adminUsersLoaded ? "Atualizando cadastros…" : "Carregando cadastros…";
    renderTeamManagement();
    const result = await postAdmin({ action: "adminListUsers" });
    if (!isManager() || profile.id !== actorId) return;
    if (!Array.isArray(result.users) || result.users.some(user =>
      !user || typeof user.name !== "string" || !Number.isSafeInteger(user.version) ||
      typeof user.active !== "boolean" || !validProfile(user.profile))) {
      throw new Error("Resposta inválida ao carregar os cadastros.");
    }
    adminUsers = result.users;
    adminUsersLoaded = true;
    const count = adminUsers.length;
    adminUsersMessage = count ? `${count} ${count === 1 ? "cadastro carregado" : "cadastros carregados"}.` : "Nenhum perfil cadastrado na planilha.";
    renderTeamManagement();
  } catch (error) {
    console.error("Não foi possível carregar os cadastros da equipe.", error);
    if (isManager() && profile.id === actorId) {
      adminUsersMessage = `Não foi possível carregar cadastros: ${error.message}`;
      renderTeamManagement();
    }
  } finally { adminUsersLoading = null; release(); }
}
function openAdminUserEditor(user = null) {
  adminUserBeingEdited = user;
  $("#admin-user-title").textContent = user ? "Editar cadastro" : "Cadastrar membro";
  $("#admin-user-name").value = user?.profile.name || "";
  $("#admin-user-email").value = user?.profile.email || "";
  $("#admin-user-role").value = user?.profile.role || "member";
  $("#admin-role-leader").disabled = profile?.role !== "admin";
  $("#admin-user-role").disabled = profile?.role !== "admin";
  $$("[name=admin-instrument]").forEach(input => { input.checked = !!user?.profile.instruments.includes(input.value); });
  $$("[name=admin-vocal]").forEach(input => { input.checked = !!user?.profile.vocals.includes(input.value); });
  $("#admin-user-error").textContent = "";
  $("#admin-user-dialog").showModal();
}
$("#admin-user-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("#admin-user-name").value.trim();
  const email = $("#admin-user-email").value.trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    $("#admin-user-error").textContent = "Informe um e-mail válido.";
    return;
  }
  const instruments = $$("[name=admin-instrument]:checked").map(input => input.value);
  const vocals = $$("[name=admin-vocal]:checked").map(input => input.value);
  if (!validRegistrationName(name)) {
    $("#admin-user-error").textContent = "Use o formato Nome.Sobrenome, por exemplo, Ana.Silva.";
    return;
  }
  await withButtonBusy(event.submitter || $("#admin-user-form button[type=submit]"), "Salvando cadastro…", async () => {
    try {
      const result = await postAdmin(adminUserBeingEdited ? {
        action: "adminUpdateUser", name: adminUserBeingEdited.name, expectedVersion: adminUserBeingEdited.version,
        profile: { ...adminUserBeingEdited.profile, name, email, role: $("#admin-user-role").value, instruments, vocals }
      } : { action: "adminCreateUser", profile: { name, email, role: $("#admin-user-role").value, instruments, vocals } });
      if (profile?.id === result.user.profile.id) {
        profile = result.user.profile;
        persist(KEYS.profile, profile);
        applyProfile();
        await loadPersonal();
      }
      $("#admin-user-dialog").close();
      adminUserBeingEdited = null;
      notify(`Cadastro de ${result.user.name} atualizado.`, "success");
      await loadSchedule();
      await loadAdminUsers();
      return true;
    } catch (error) {
      console.error("Não foi possível atualizar o cadastro.", error);
      $("#admin-user-error").textContent = error.message;
      notify(`Não foi possível atualizar o cadastro: ${error.message}`, "error");
      return false;
    }
  });
});
async function setAdminUserActive(user, active, buttonElement) {
  const message = active
    ? `Reativar ${user.name}? A pessoa poderá se cadastrar novamente na escala.`
    : `Desativar o cadastro de ${user.name}? A pessoa, suas disponibilidades e alocações serão removidas da escala. O cadastro e o repertório pessoal serão mantidos para possível reativação.`;
  if (!confirm(message)) return;
  await withButtonBusy(buttonElement, active ? "Reativando…" : "Desativando…", async () => {
    try {
      const result = await postAdmin({ action: "adminSetUserActive", name: user.name, expectedVersion: user.version, active });
      notify(active ? `Cadastro de ${result.user.name} reativado.` : `Cadastro de ${result.user.name} desativado.`, "success");
      await loadSchedule();
      await loadAdminUsers();
      return true;
    } catch (error) {
      console.error("Não foi possível alterar o status do cadastro.", error);
      notify(`Não foi possível alterar o cadastro: ${error.message}`, "error");
      return false;
    }
  });
}
$("#nav-schedule").addEventListener("click", async () => {
  showPage("schedule");
  await loadSchedule();
  await registerMember();
  if (isManager()) await loadAdminUsers();
});
for (const tab of ["planning", "dates", "team"]) {
  $(`#schedule-tab-${tab}`).addEventListener("click", () => setScheduleTab(tab));
}
$("#refresh-schedule").addEventListener("click", event => withButtonBusy(event.currentTarget, "Atualizando…", async () => {
  await loadSchedule();
  await registerMember();
  if (isManager()) await loadAdminUsers();
}));
$("#refresh-users").addEventListener("click", event => withButtonBusy(event.currentTarget, "Carregando…", loadAdminUsers));
$("#toggle-inactive-users").addEventListener("click", () => { showInactiveUsers = !showInactiveUsers; renderTeamManagement(); });
$("#create-user").addEventListener("click", () => openAdminUserEditor());
$("#send-invites").addEventListener("click", () => {
  if (!isManager() || profile.role !== "admin") { notify("Somente o líder pode enviar convites.", "warning"); return; }
  $("#send-invites-error").textContent = "";
  $("#send-invites-emails").value = [
    "gabriel030203.GB@gmail.com",
    "danisalles622@gmail.com",
    "gabriellouvor03@gmail.com",
    "daniel.vseduardo@gmail.com"
  ].join("\n");
  $("#send-invites-dialog").showModal();
});
$("#send-invites-form").addEventListener("submit", async event => {
  event.preventDefault();
  const emails = $("#send-invites-emails").value;
  if (!emails.trim()) { $("#send-invites-error").textContent = "Informe os e-mails autorizados."; return; }
  if (!confirm("Enviar os convites somente para os e-mails informados?")) return;
  await withButtonBusy(event.submitter || $("#send-invites-form button[type=submit]"), "Enviando convites…", async () => {
    try {
      const result = await postAdmin({ action: "adminSendInvites", emails });
      $("#send-invites-dialog").close();
      $("#send-invites-emails").value = "";
      notify(`${result.sentCount} convite(s) enviado(s).`, "success");
    } catch (error) {
      console.error("Falha ao enviar convites.", error);
      $("#send-invites-error").textContent = error.message;
    }
  });
});
$("#reset-users").addEventListener("click", () => {
  if (!isManager() || profile.role !== "admin") { notify("Somente o líder pode resetar os cadastros.", "warning"); return; }
  $("#reset-users-error").textContent = "";
  $("#reset-users-emails").value = [
    "gabriel030203.GB@gmail.com",
    "danisalles622@gmail.com",
    "gabriellouvor03@gmail.com",
    "daniel.vseduardo@gmail.com"
  ].join("\n");
  $("#reset-users-dialog").showModal();
});
$("#reset-users-form").addEventListener("submit", async event => {
  event.preventDefault();
  const emails = $("#reset-users-emails").value;
  if (!confirm("Excluir todos os cadastros antigos e criar os convites pelos e-mails informados? O líder configurado será preservado.")) return;
  await withButtonBusy(event.submitter || $("#reset-users-form button[type=submit]"), "Resetando cadastros…", async () => {
    try {
      const result = await postAdmin({ action: "adminResetAccounts", emails });
      $("#reset-users-dialog").close();
      $("#reset-users-emails").value = "";
      notify(emails.trim() ? `${result.pendingCount} convites criados. Os cadastros antigos foram removidos.` :
        "Todos os acessos, exceto o líder, foram removidos.", "success");
      await loadSchedule();
      await loadAdminUsers();
    } catch (error) {
      console.error("Falha ao resetar cadastros.", error);
      $("#reset-users-error").textContent = error.message;
    }
  });
});
$("#clear-all-accounts").addEventListener("click", async () => {
  if (!confirm("Limpar todos os cadastros exceto o líder configurado e manter o acesso atual do líder?")) return;
  await withButtonBusy($("#clear-all-accounts"), "Limpando acessos…", async () => {
    try {
      const result = await postAdmin({ action: "adminResetAccounts", emails: "" });
      $("#reset-users-dialog").close();
      $("#reset-users-emails").value = "";
      notify("Todos os acessos, exceto o líder, foram removidos.", "success");
      await loadSchedule();
      await loadAdminUsers();
      return !!result;
    } catch (error) {
      $("#reset-users-error").textContent = error.message;
      return false;
    }
  });
});
$("#schedule-month").addEventListener("change", renderSchedule);
$("#toggle-morning-policy").addEventListener("click", async event => {
  if (!isManager() || profile.role !== "admin") { notify("Somente líderes podem alterar esta configuração.", "warning"); return; }
  if (!scheduleSupportsMorningPolicy) { notify("Atualize e reimplante o Apps Script para configurar o turno da manhã.", "warning"); return; }
  const publishedMorning = Object.keys(schedule.occupations).some(date => date >= today() &&
    schedule.periods[date.slice(0, 7)]?.locked && schedule.periods[date.slice(0, 7)]?.followMorningSetting &&
    !schedule.dates.includes(date) && !isFifthSunday(date) && schedule.occupations[date].morning.length > 0);
  if (publishedMorning) {
    notify("Reabra os planejamentos publicados com integrantes na manhã antes de alterar o turno. Depois, publique novamente.", "warning");
    return;
  }
  const enabled = !schedule.morningEnabled;
  if (!confirm(`${enabled ? "Ativar" : "Desativar"} a manhã em todos os meses criados após esta atualização? Meses anteriores e datas especiais não serão alterados.`)) return;
  await runScheduleAction(event.currentTarget, "Salvando configuração…", "Configuração do turno atualizada.",
    () => saveAdmin(next => { next.morningEnabled = enabled; }));
});
$("#save-period").addEventListener("click", async () => {
  const month = $("#schedule-month").value;
  const start = $("#period-start").value;
  const end = $("#period-end").value;
  if (!month || !start || !end || start > end) { notify("Informe um período de votação válido.", "warning"); return; }
  if (schedule.periods[month]?.locked) { notify("Reabra o planejamento antes de alterar o período.", "warning"); return; }
  if (!schedule.periods[month] && !scheduleSupportsMorningPolicy) { notify("Atualize e reimplante o Apps Script antes de criar novos períodos.", "warning"); return; }
  await runScheduleAction($("#save-period"), "Salvando período…", "Período de votação salvo.",
    () => saveAdmin(next => {
      const previous = next.periods[month];
      next.periods[month] = { start, end, locked: false, votingClosed: previous?.votingClosed || false,
        followMorningSetting: previous ? previous.followMorningSetting === true : true };
    }));
});
function openVotingDeadlineDialog(month) {
  reopenVotingMonth = month;
  $("#reopen-voting-end").min = today();
  $("#reopen-voting-end").value = "";
  $("#reopen-voting-error").textContent = "";
  $("#reopen-voting-dialog").showModal();
}
$("#reopen-expired-voting").addEventListener("click", () => {
  const month = $("#schedule-month").value;
  const period = schedule.periods[month];
  if (!period || period.locked || period.votingClosed || period.end >= today()) {
    notify("Atualize a escala antes de reabrir a votação.", "warning");
    return;
  }
  openVotingDeadlineDialog(month);
});
$("#close-voting").addEventListener("click", async event => {
  const month = $("#schedule-month").value;
  const period = schedule.periods[month];
  if (!period) { notify("Defina o período antes de encerrar a votação.", "warning"); return; }
  if (period.locked) { notify("Reabra o planejamento antes de alterar a votação.", "warning"); return; }
  if (period.votingClosed && period.end < today()) {
    openVotingDeadlineDialog(month);
    return;
  }
  const closed = !period.votingClosed;
  const message = closed ? "Votação encerrada." : period.start > today()
    ? `Reabertura agendada para ${period.start.split("-").reverse().join("/")}.` : "Votação reaberta.";
  await runScheduleAction(event.currentTarget, "Atualizando votação…", message,
    () => saveAdmin(next => { next.periods[month].votingClosed = closed; }),
    () => schedule.periods[month]?.votingClosed ? "Reabrir votação" : "Encerrar votação");
});
$("#reopen-voting-form").addEventListener("submit", async event => {
  event.preventDefault();
  const end = $("#reopen-voting-end").value;
  const month = reopenVotingMonth;
  const period = schedule.periods[month];
  if (!period || period.locked || month !== $("#schedule-month").value) {
    $("#reopen-voting-error").textContent = "A escala mudou. Feche esta janela, atualize e tente novamente.";
    return;
  }
  if (!end || end < today() || end < period.start) {
    $("#reopen-voting-error").textContent = "Escolha uma data de encerramento a partir de hoje.";
    return;
  }
  const saved = await runScheduleAction(event.submitter || $("#reopen-voting-form button[type=submit]"),
    "Reabrindo votação…", "Votação reaberta.", () => saveAdmin(next => {
      next.periods[month].end = end;
      next.periods[month].votingClosed = false;
    }));
  if (saved) $("#reopen-voting-dialog").close();
  else $("#reopen-voting-error").textContent = "Não foi possível reabrir a votação. Confira a mensagem exibida e tente novamente.";
});
$("#lock-schedule").addEventListener("click", async () => {
  const month = $("#schedule-month").value;
  if (!schedule.periods[month]) { notify("Defina o período antes de publicar a escala.", "warning"); return; }
  const locking = !schedule.periods[month].locked;
  if (locking && !scheduleSupportsPersonalSync) { notify("Atualize e reimplante o Apps Script antes de publicar e sincronizar repertórios.", "warning"); return; }
  if (locking && !schedule.periods[month].votingClosed) { notify("Encerre a votação antes de publicar a escala.", "warning"); return; }
  if (locking && schedule.dates.some(date => date.startsWith(month) && !schedule.rehearsalTimes[date])) {
    notify("Informe os horários de todas as datas especiais antes de publicar.", "warning"); return;
  }
  if (locking && !confirm("Ao publicar, o repertório pessoal de cada integrante escalado será substituído pelas músicas do respectivo turno, mesmo que a lista esteja vazia. Continuar?")) return;
  await runScheduleAction($("#lock-schedule"), locking ? "Publicando escala…" : "Reabrindo planejamento…",
    locking ? "Escala publicada." : "Planejamento reaberto.",
    () => saveAdmin(next => { next.periods[month].locked = locking; }),
    () => schedule.periods[month]?.locked ? "Reabrir planejamento" : "Publicar escala");
});
$("#add-date").addEventListener("click", async () => {
  const date = $("#special-date").value;
  const description = $("#special-date-description").value.trim();
  const times = { morning: $("#special-time-morning").value, evening: $("#special-time-evening").value };
  if (description && !scheduleSupportsDescriptions) { notify("Atualize e reimplante o Apps Script para salvar descrições.", "warning"); return; }
  const month = $("#schedule-month").value;
  if (!date || !month || !date.startsWith(month)) { notify("Escolha uma data do mês exibido.", "warning"); return; }
  if (!times.morning && !times.evening) { notify("Informe o horário de pelo menos um turno da data especial.", "warning"); return; }
  if (schedule.dates.includes(date)) { notify("Essa data especial já está na lista.", "info"); return; }
  if (schedule.periods[month]?.locked) { notify("Reabra a escala antes de alterar datas.", "warning"); return; }
  await runScheduleAction($("#add-date"), "Adicionando data…", "Data especial adicionada.",
    async () => {
      const result = await saveAdmin(next => {
        next.dates = [...new Set([...next.dates, date])].sort();
        next.rehearsalTimes[date] = times;
        if (description) next.dateDescriptions[date] = description;
      });
      if (result) { $("#special-date").value = ""; $("#special-date-description").value = ""; $("#special-time-morning").value = ""; $("#special-time-evening").value = ""; }
      return result;
    });
});
$("#generate-schedule").addEventListener("click", () => {
  const month = $("#schedule-month").value;
  if (!month) { notify("Escolha o mês antes de gerar uma sugestão.", "warning"); return; }
  if (schedule.periods[month]?.locked) { notify("Reabra a escala antes de gerar.", "warning"); return; }
  if (!schedule.periods[month]?.votingClosed) { notify("Encerre a votação antes de gerar a sugestão.", "warning"); return; }
  pendingScheduleSuggestion = createScheduleSuggestion(month);
  renderScheduleSuggestion(pendingScheduleSuggestion);
  $("#schedule-suggestion-dialog").showModal();
});
$("#apply-schedule-suggestion").addEventListener("click", async event => {
  const suggestion = pendingScheduleSuggestion;
  if (!suggestion || !suggestion.assignmentCount) return;
  const summary = `Sugestão aplicada: ${suggestion.assignedDateCount} de ${suggestion.dates.length} datas com equipe.`;
  await runScheduleAction(event.currentTarget, "Aplicando sugestão…", summary, async () => {
    const saved = await saveAdmin(next => {
      for (const date of suggestion.dates) {
        const day = next.occupations[date] || { morning: [], evening: [] };
        for (const session of ["morning", "evening"]) {
          if (sessionEnabled(date, session)) day[session] = suggestion.occupations[date][session];
        }
        next.occupations[date] = day;
        updateDateAssignments(next, date);
      }
    });
    if (saved) {
      $("#schedule-suggestion-dialog").close();
      pendingScheduleSuggestion = null;
    } else {
      $("#suggestion-save-error").textContent = $("#toast").textContent || "Não foi possível aplicar a sugestão.";
      $("#suggestion-save-error").hidden = false;
    }
    return saved;
  });
});
function scheduleMessage(month, session) {
  const members = new Map(schedule.members.map(member => [member.id, member]));
  const [year, part] = month.split("-").map(Number);
  const monthName = new Date(year, part - 1, 1, 12).toLocaleDateString("pt-BR", { month: "long" }).toLocaleUpperCase("pt-BR");
  const label = session === "morning" ? "Manhã" : "Noite";
  const separator = "━━━━━━━━━━━━━━";
  const lines = [`ESCALA DE LOUVOR — ${monthName}/${year}`, `Período: ${label}`, "", separator];
  for (const date of scheduleDates(month)) {
    if (!sessionEnabled(date, session)) continue;
    const parsed = new Date(`${date}T12:00:00`);
    const weekday = parsed.getDay() === 0 ? `${Math.ceil(parsed.getDate() / 7)}º DOMINGO` :
      parsed.toLocaleDateString("pt-BR", { weekday: "long" }).toLocaleUpperCase("pt-BR");
    const time = rehearsalTime(date, session);
    lines.push("", `${weekday} | ${date.slice(8, 10)}/${date.slice(5, 7)}${schedule.dateDescriptions[date] ? ` — ${schedule.dateDescriptions[date]}` : ""}`,
      `Ensaio: ${time ? time.replace(":", "h") : "A definir"}`);
    const entries = schedule.occupations[date]?.[session] || [];
    if (!entries.length) lines.push("Integrantes: A definir");
    else {
      lines.push("", "Integrantes:");
      for (const item of entries) {
        const member = members.get(item.memberId);
        const rolesText = [item.instrument, item.vocal].filter(Boolean).join(", ");
        lines.push(`* ${member?.name || "Cadastro não encontrado"}${rolesText ? ` - ${rolesText}` : ""}`);
      }
    }
    const ids = schedule.sharedSongs[date]?.[session] || [];
    if (!ids.length) lines.push("Músicas: A definir");
    else {
      lines.push("", ids.length === 1 ? "Música:" : "Músicas:", "");
      ids.forEach((id, index) => {
        const song = songs.find(item => item.id === id);
        const links = schedule.songLinks[id] || {};
        lines.push(`${index + 1}. ${song?.title || `Música indisponível (${id})`}`, `YouTube: ${links.youtube || "______"}`, `Slides: ${links.slides || "______"}`);
      });
    }
    const details = schedule.programDetails?.[date]?.[session];
    if (details?.prelude) lines.push(`Pré-lúdio: ${details.prelude}`);
    if (details?.postlude) lines.push(`Pós-lúdio: ${details.postlude}`);
    if (typeof location === "object") {
      const deepLink = `${location.origin}${location.pathname}#date=${encodeURIComponent(date)}&session=${session}`;
      lines.push(`Abrir escala: ${deepLink}`);
    }
    lines.push("", separator);
  }
  return lines.join("\n");
}
async function copySchedule(session) {
  if (!isManager()) { notify("Somente líder ou sublíder pode copiar o planejamento.", "warning"); return; }
  try {
    await navigator.clipboard.writeText(scheduleMessage($("#schedule-month").value, session));
    notify("Mensagem para WhatsApp copiada.");
  } catch (error) { notify("Não foi possível copiar. Confira a permissão de acesso à área de transferência."); }
}
$("#copy-schedule-morning").addEventListener("click", () => copySchedule("morning"));
$("#copy-schedule-evening").addEventListener("click", () => copySchedule("evening"));
$("#feature-schedule").addEventListener("click", () => showPage("schedule"));

function wrapCanvasText(ctx, text, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (ctx.measureText(word).width > width) {
      if (line) { lines.push(line); line = ""; }
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ""; }
        line += char;
      }
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > width) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

async function loadSchedulePhotos(ids) {
  let photoData = {};
  if (apiUrl) {
    const response = await fetchPersonal(apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "schedulePhotos", memberIds: ids }) });
    if (!response.ok) throw new Error(`O serviço respondeu ${response.status}.`);
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    if (!result.photos || typeof result.photos !== "object" || Array.isArray(result.photos)) {
      throw new Error("Atualize e reimplante o Apps Script para exportar fotos.");
    }
    photoData = result.photos;
  } else if (profile?.photo && ids.includes(profile.id)) {
    photoData[profile.id] = profile.photo;
  }
  const photos = new Map();
  await Promise.all(Object.entries(photoData).map(async ([id, photo]) => {
    if (!ids.includes(id) || !validProfilePhoto(photo) || !photo) throw new Error("Foto de integrante inválida.");
    const image = new Image();
    image.src = photo;
    await image.decode();
    photos.set(id, image);
  }));
  return photos;
}

async function exportScheduleImage(month) {
  if (!schedule.periods[month]?.locked) { notify("Publique a escala antes de exportar a imagem.", "warning"); return; }
  const dates = scheduleDates(month);
  const ids = [...new Set(dates.flatMap(date => ["morning", "evening"].flatMap(session =>
    sessionEnabled(date, session) ? (schedule.occupations[date]?.[session] || []).map(item => item.memberId) : [])))];
  let photos;
  try { photos = await loadSchedulePhotos(ids); }
  catch (error) {
    notify(`Não foi possível carregar as fotos da escala: ${error.message}`, "error");
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) { notify("Este navegador não consegue gerar a imagem da escala.", "error"); return; }
  const monthName = new Date(`${month}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }).toLocaleUpperCase("pt-BR");
  const members = new Map(schedule.members.map(member => [member.id, member]));
  function drawSchedule(draw) {
    let y = 220;
    ctx.textAlign = "left";
    for (const date of dates) {
      const parsed = new Date(`${date}T12:00:00`);
      const dateText = parsed.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" }).toLocaleUpperCase("pt-BR");
      ctx.fillStyle = "#ffffff"; ctx.font = "800 27px system-ui";
      if (draw) ctx.fillText(dateText, 70, y);
      y += 38;
      for (const session of ["morning", "evening"]) {
        if (!sessionEnabled(date, session)) continue;
        const entries = schedule.occupations[date]?.[session] || [];
        ctx.fillStyle = "#c4b8ff"; ctx.font = "700 21px system-ui";
        if (draw) ctx.fillText(session === "morning" ? "MANHÃ" : "NOITE", 90, y);
        y += 18;
        if (!entries.length) {
          ctx.fillStyle = "#f4f3fa"; ctx.font = "500 21px system-ui";
          if (draw) ctx.fillText("A definir", 148, y + 24);
          y += 46;
        }
        for (const entry of entries) {
          const member = members.get(entry.memberId);
          const roles = [entry.instrument, entry.vocal].filter(Boolean).join(", ");
          const text = `${member?.name || "Cadastro não encontrado"}${roles ? ` - ${roles}` : ""}`;
          ctx.font = "500 21px system-ui";
          const lines = wrapCanvasText(ctx, text, 810);
          if (draw) {
            ctx.save();
            ctx.beginPath(); ctx.arc(111, y + 21, 21, 0, Math.PI * 2); ctx.clip();
            const image = photos.get(entry.memberId);
            if (image) ctx.drawImage(image, 90, y, 42, 42);
            else {
              ctx.fillStyle = "#5d528b"; ctx.fillRect(90, y, 42, 42);
              ctx.fillStyle = "#ffffff"; ctx.font = "700 15px system-ui"; ctx.textAlign = "center";
              ctx.fillText(profileInitials(member?.name), 111, y + 26);
            }
            ctx.restore();
            ctx.fillStyle = "#f4f3fa"; ctx.font = "500 21px system-ui"; ctx.textAlign = "left";
            lines.forEach((line, index) => ctx.fillText(line, 148, y + 27 + index * 26));
          }
          y += Math.max(50, lines.length * 26 + 12);
        }
      }
      const songIds = [...new Set(["morning", "evening"].flatMap(session =>
        sessionEnabled(date, session) ? (schedule.sharedSongs[date]?.[session] || []) : []))];
      if (songIds.length) {
        ctx.fillStyle = "#c4b8ff"; ctx.font = "700 21px system-ui";
        if (draw) ctx.fillText("MÚSICAS", 90, y + 20);
        ctx.fillStyle = "#f4f3fa"; ctx.font = "500 19px system-ui";
        const songText = songIds.map((id, index) => `${index + 1}. ${songs.find(item => item.id === id)?.title || "Música indisponível"}`).join("  •  ");
        const lines = wrapCanvasText(ctx, songText, 780);
        if (draw) lines.forEach((line, index) => ctx.fillText(line, 210, y + 20 + index * 24));
        y += Math.max(34, lines.length * 24);
      }
      y += 30;
    }
    return y + 60;
  }
  const height = Math.max(1350, drawSchedule(false));
  if (height > 32000) { notify("A escala é grande demais para gerar uma única imagem.", "error"); return; }
  canvas.height = height;
  const gradient = ctx.createLinearGradient(0, 0, 1080, height);
  gradient.addColorStop(0, "#17182a"); gradient.addColorStop(1, "#302d59");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, canvas.width, height);
  ctx.fillStyle = "#ffffff"; ctx.font = "800 54px system-ui"; ctx.fillText("ESCALA DE LOUVOR", 70, 100);
  ctx.fillStyle = "#c4b8ff"; ctx.font = "700 34px system-ui"; ctx.fillText(monthName, 70, 155);
  drawSchedule(true);
  canvas.toBlob(blob => {
    if (!blob) { notify("Não foi possível gerar a imagem.", "error"); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `escala-${month}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Imagem da escala gerada.");
  }, "image/png");
}
$("#export-schedule-image").addEventListener("click", () => exportScheduleImage($("#schedule-month").value));

function refreshNextServiceCard() {
  if (!validProfile(profile)) {
    $("#next-service-title").textContent = "Configure seu perfil";
    $("#next-service-details").textContent = "Informe seu nome e suas funções para acompanhar a escala.";
    return;
  }
  const next = nextAssignedSessions(today(), profile.id);
  if (!next) {
    $("#next-service-title").textContent = "Nenhuma escala próxima";
    $("#next-service-details").textContent = "Você será destacado aqui quando estiver escalado.";
    return;
  }
  const sessionLabels = next.sessions.map(session => session === "morning" ? "Manhã" : "Noite");
  const times = next.sessions
    .map(session => rehearsalTime(next.date, session))
    .filter(Boolean);
  const parsed = new Date(`${next.date}T12:00:00`);
  const dateLabelText = parsed.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
  $("#next-service-title").textContent = `${dateLabelText} · ${sessionLabels.join(" e ")}`;
  $("#next-service-details").textContent = times.length
    ? `Ensaio às ${times.join(" / ").replace(/:/g, "h")}`
    : "Horário de ensaio ainda não definido.";
}

async function start() {
  const savedTheme = readStored(KEYS.theme, false);
  document.body.classList.toggle("stage", savedTheme === true);
  $("#theme-button").setAttribute("aria-pressed", String(savedTheme === true));
  $("#schedule-month").value = today().slice(0, 7);
  if (typeof location === "object" && location.hash) {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
    const linkedDate = hash.get("date");
    const linkedSession = hash.get("session");
    if (/^\d{4}-\d{2}-\d{2}$/.test(linkedDate || "") && ["morning", "evening"].includes(linkedSession)) {
      $("#repertoire-date").value = linkedDate;
      repertoireSession = linkedSession;
      $("#schedule-month").value = linkedDate.slice(0, 7);
      updateRepertoireSessions(linkedDate);
      repertoireReturnToSchedule = false;
      showPage("repertoire");
    }
  }
  const nextSunday = new Date();
  nextSunday.setDate(nextSunday.getDate() + (7 - nextSunday.getDay()) % 7);
  const nextSundayValue = `${nextSunday.getFullYear()}-${String(nextSunday.getMonth() + 1).padStart(2, "0")}-${String(nextSunday.getDate()).padStart(2, "0")}`;
  if (isFifthSunday(nextSundayValue)) nextSunday.setDate(nextSunday.getDate() + 7);
  $("#repertoire-date").value = `${nextSunday.getFullYear()}-${String(nextSunday.getMonth() + 1).padStart(2, "0")}-${String(nextSunday.getDate()).padStart(2, "0")}`;
  applyProfile();
  const keepSession = readStored(KEYS.keepGoogleSession, true);
  const savedGoogleSession = keepSession ? readStored(KEYS.googleSession, null) : null;
  if (!validProfile(profile) && savedGoogleSession?.email) {
    $("#google-login-error").textContent = "";
  }
  if (validProfile(profile)) {
    $("#google-logout").hidden = false;
  } else {
    $("#google-logout").hidden = true;
  }
  refreshCultHighlight();
  refreshNextServiceCard();
  setInterval(refreshNextServiceCard, 60000);
  restorePersonal();
  if (validProfile(profile)) loadPersonal().catch(error => console.error("Falha ao carregar repertório pessoal.", error));
  if (!validProfile(profile)) {
    setTimeout(initGoogleSignIn, 200);
    if (!$("#google-login-dialog").open) $("#google-login-dialog").showModal();
  }
  if (!Array.isArray(localSongs)) { localSongs = []; notify("Não foi possível ler o catálogo local anterior."); }
  if (!Array.isArray(deleted)) deleted = [];
  if (!Array.isArray(setlist)) setlist = [];
  if (!edits || typeof edits !== "object" || Array.isArray(edits)) edits = {};
  rebuildCatalog(); renderCatalog();
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./service-worker.js").catch(error => {
      console.error("Falha ao instalar o cache offline.", error);
      notify("Não foi possível preparar o aplicativo para uso offline.");
    });
  }
  if (apiUrl || validProfile(profile)) loadSchedule().catch(error => console.error("Falha ao atualizar escala.", error));
  await loadCatalog();
}

async function loadCatalog() {
  let demo = [];
  let folder = [];
  let pending = 4;
  const failures = [];
  const parts = [
    { url: "data/songs.json", label: "músicas de demonstração", valid: Array.isArray,
      apply: value => { demo = value; bundled = [...demo, ...folder]; } },
    { url: "data/folder-songs.json", label: "músicas do catálogo", valid: Array.isArray,
      apply: value => { folder = value; bundled = [...demo, ...folder]; } },
    { url: "data/folder-audio.json", label: "índice de áudios", valid: Array.isArray,
      apply: value => {
        audioIndex = value;
        if (currentSong() && !$("#song-view").hidden && !$("#audio-section").hidden) renderAudio(currentSong()).catch(error => notify(`Áudios: ${error.message}`));
      } },
    { url: "data/catalog-overrides.json", label: "alterações publicadas",
      valid: value => value && Array.isArray(value.songs) && Array.isArray(value.deleted) &&
        value.edits && typeof value.edits === "object" && !Array.isArray(value.edits),
      apply: value => { published = value; } }
  ];
  await Promise.all(parts.map(async part => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(part.url, { signal: controller.signal });
      if (!response.ok) throw new Error(`resposta ${response.status}`);
      const value = await response.json();
      if (!part.valid(value)) throw new Error("formato inválido");
      part.apply(value);
      rebuildCatalog();
      renderCatalog();
    } catch (error) {
      const reason = error.name === "AbortError" ? "tempo de espera esgotado" : error.message;
      console.error(`Falha ao carregar ${part.label}.`, error);
      failures.push(`${part.label}: ${reason}`);
    } finally {
      clearTimeout(timeout);
      pending--;
      if (!pending) { catalogLoading = false; renderCatalog(); }
      const errors = failures.length ? `Não foi possível carregar ${failures.join("; ")}. Verifique a conexão e atualize a página.` : "";
      $("#catalog-status").textContent = pending ? `Carregando catálogo... ${errors}` :
        errors || "Catálogo carregado. Após a primeira visita, as cifras publicadas ficam disponíveis offline.";
    }
  }));
}
start();
