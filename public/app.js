/* ============================================================
   StudyApp v0.1.6 — frontend conectat la serverul real (Express).
   Nou: portofel StudyPoints (SP) — pilulă în topbar, bonus zilnic,
   simulare "vizionare reclamă", shop cu teme de culoare + cadru
   avatar, pachete SP simulate (fără plăți reale încă). Restul
   logicii neschimbat față de v0.1.5.2.
   ============================================================ */

const API = "/api";
const AUTH = "/auth";

let state = {
  user: null,
  courses: [],
  notes: [],
  tasks: [],
  wallet: null,
  shopCatalog: [],
  spPackages: [],
  proPlans: [],
  scheduleEntries: []
};
let token = localStorage.getItem("studyapp_token") || null;
let activeGradesCourseId = null;
let activeCategoryIdForGrade = null;
let gradeModalScope=null;
let activeScheduleView = "dynamic";
let activeScheduleCarouselOffset = 0;
let gradesChartInstance = null;
let gradesChartRequest = 0;
let previewThemeId = null;
let previewPurchaseBusy = false;
const PREVIEW_DURATION = 30;
function themePreviewDuration(){return state.shopCatalog.find(i=>i.id===previewThemeId)?.rarity==="mythic"?60:PREVIEW_DURATION;}

let previewTimer = null;
let previewDeadline = 0;

function authHeaders(json = true) {
  const h = { Authorization: `Bearer ${token}` };
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function api(method, path, body, isForm = false, signal) {
  const requestToken = token;
  if(window.OrbivyxOfflineCampus&&state.user){
    const user=state.user,local=await window.OrbivyxOfflineCampus.handle(method,path,body,{token:requestToken,user,courses:state.courses,schedule:state.scheduleEntries,current:()=>token===requestToken&&state.user?.id===user.id});
    if(local)return local.data;
    if(token!==requestToken)throw Error("Session changed");
  }
  const gradeCoursePath=path.match(/^\/courses\/([^/?]+)(?:\/(grading-policy|grading-categories|grades)(?:\/[^?]*)?)?(?:\?.*)?$/);
  const write=String(method).toUpperCase()!=="GET";
  if(write&&gradeCoursePath&&window.OrbivyxOfflineEdit?.pendingGradesFor?.(decodeURIComponent(gradeCoursePath[1]))&&
    (["grading-policy","grading-categories","grades"].includes(gradeCoursePath[2])||String(method).toUpperCase()==="DELETE")){
    throw Object.assign(new Error(window.currentLang==="en"?"Sync pending grades before changing grading rules or deleting a course.":"Sincronizează notele înainte de modificarea regulilor sau ștergerea materiei."),{code:"offline_grades_pending"});
  }
  if(write&&path==="/schedule/shares/import"&&window.OrbivyxOfflineEdit?.pendingGradesFor?.())
    throw new Error(window.currentLang==="en"?"Sync pending grades before importing.":"Sincronizează notele înainte de import.");
  if (state.user && String(method).toUpperCase() !== "GET" &&
      (!navigator.onLine || window.OrbivyxOfflineEdit?.offline())) {
    const message = window.currentLang === "en" ? "This action needs a connection." : "Pentru această acțiune este necesară conexiunea.";
    showToast(message);
    throw Object.assign(new Error(message), {offlineNetwork:true});
  }
  const opts = { method, headers: isForm ? authHeaders(false) : authHeaders(), cache: "no-store", ...(signal ? { signal } : {}) };
  if (body) opts.body = isForm ? body : JSON.stringify(body);
  let res;
  try {
    res = await fetch(API + path, opts);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    if (requestToken === token) window.OrbivyxOffline?.disconnected();
    throw Object.assign(new Error(window.currentLang === "en" ? "Connection unavailable." : "Conexiune indisponibilă."), { offlineNetwork: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Server error.");
    err.data = data;
    err.status = res.status;
    if (requestToken === token) {
      if (res.status === 401) {
        window.OrbivyxOffline?.revoke(requestToken);
        window.OrbivyxOfflineEdit?.detach();
        if(state.user)logout(true);
      }
      if ([502,503,504].includes(res.status) || res.headers?.get("X-Orbivyx-Offline") === "1") window.OrbivyxOffline?.disconnected();
    }
    throw err;
  }
  if (requestToken === token) window.OrbivyxOffline?.changed(method, path, requestToken);
  return data;
}

async function authApi(path, body) {
  const res = await fetch(AUTH + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Server error.");
  return data;
}

function todayISO() { return new Date().toISOString().slice(0, 10); }
function fmtDate(iso) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(window.currentLang === "en" ? "en-GB" : "ro-RO", { day: "numeric", month: "short" });
}
function daysUntil(iso) {
  const today = new Date(todayISO() + "T00:00:00");
  const target = new Date(iso + "T00:00:00");
  return Math.round((target - today) / 86400000);
}
function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.add("hidden"), 2600);
}
function formatDisplayName(name) {
  return String(name || "")
    .trim()
    .toLocaleLowerCase("ro")
    .replace(/(^|[\s\-'’])(\p{L})/gu, (match, separator, letter) =>
      separator + letter.toLocaleUpperCase("ro")
    );
}
function getHomeGreeting(firstName) {
  const hour = getHomeNow().getHours();

  let key;
  let icon;

  if (hour >= 5 && hour < 12) {
    key = "greeting_morning";
    icon = "☀️";
  } else if (hour >= 12 && hour < 18) {
    key = "greeting_day";
    icon = "👋";
  } else {
    key = "greeting_evening";
    icon = "🌙";
  }

  return `${t(key)}, ${firstName}! ${icon}`;
}

function updateHomeGreeting() {
  const title = document.getElementById("hero-greeting");
  if (!title || !state.user) return;
  const greeting = getHomeGreeting(getFirstName());
  if (title.textContent !== greeting) title.textContent = greeting;
}
function getFirstName() {
  const fullName = String(state.user?.name || "").trim();
  return formatDisplayName(fullName.split(/\s+/)[0]);
}
function getInitials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ================= I18N ================= */
window.currentLang = localStorage.getItem("studyapp_lang") || "ro";

function applyTranslations() {
  document.documentElement.lang = window.currentLang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.setAttribute("title", t(el.dataset.i18nTitle));
  });

  document.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
  });
  refreshDocumentScannerPageTranslations();
  const langLabel = window.currentLang === "en" ? "🌐 RO" : "🌐 EN";
  const loginToggle = document.getElementById("lang-toggle-login");
  if (loginToggle) loginToggle.textContent = langLabel;
}

function setLang(lang) {
  window.currentLang = lang;
  localStorage.setItem("studyapp_lang", lang);
  applyTranslations();
  window.OrbivyxMathStudio?.refresh?.();
  window.OrbivyxPolish?.refresh?.();
  populatePeriodOptions();
  if (state.user) renderAll();
  renderThemePreviewBar();
  if (state.wallet) {
  renderShopItems();if(shopPanelVisible("packages")){renderShopPackages();renderProPlans();checkDailyBonusAvailable();updateMarketEarn();}
}
}

document.getElementById("lang-toggle-login").addEventListener("click", () => {
  setLang(window.currentLang === "en" ? "ro" : "en");
});
document.getElementById("lang-toggle").addEventListener("click", () => {
  setLang(window.currentLang === "en" ? "ro" : "en");
});
document.getElementById("lang-toggle-sb").addEventListener("click", () => {
  setLang(window.currentLang === "en" ? "ro" : "en");
});

applyTranslations();

/* ================= LOGO → HOME ================= */
function goHome() {
  if (!state.user) return;
  switchTab("home");
  document.querySelector(".content").scrollTo({ top: 0, behavior: "smooth" });
}
document.getElementById("logo-home-sidebar").addEventListener("click", goHome);

const mobileSidebar = document.querySelector(".sidebar");
const mobileLogo = document.getElementById("logo-home-topbar");

function closeMobileMenu() {
  if (mobileSidebar) {
    mobileSidebar.classList.remove("mobile-open");
  }
}

function toggleMobileMenu(event) {
  event.stopPropagation();

  if (!isMobileNav()) {
    goHome();
    return;
  }

  mobileSidebar.classList.toggle("mobile-open");
}

mobileLogo.addEventListener("click", () => {
  closeMobileMenu();
  goHome();
});

const menuToggleBtn = document.getElementById("menu-toggle-btn");
if (menuToggleBtn) menuToggleBtn.addEventListener("click", toggleMobileMenu);

document.addEventListener("click", (event) => {
  if (!mobileSidebar || !mobileSidebar.classList.contains("mobile-open")) {
    return;
  }

  if (!mobileSidebar.contains(event.target) && event.target !== mobileLogo) {
    closeMobileMenu();
  }
});

/* ================= TOPBAR SHADOW ON SCROLL ================= */
document.addEventListener("DOMContentLoaded", () => {
  const content = document.querySelector(".content");
  const topbar = document.getElementById("topbar");
  if (content && topbar) {
    content.addEventListener("scroll", () => {
      topbar.classList.toggle("scrolled", content.scrollTop > 4);
    });
  }
});

/* ================= PERIOADE ACADEMICE ================= */
function getPeriods() {
  const level = state.user ? state.user.education_level : "facultate";
  if (level === "liceu") {
    return window.currentLang === "en"
      ? ["Module 1", "Module 2", "Module 3", "Module 4", "Module 5"]
      : ["Modulul 1", "Modulul 2", "Modulul 3", "Modulul 4", "Modulul 5"];
  }
  return window.currentLang === "en"
    ? ["Semester 1", "Semester 2"]
    : ["Semestrul 1", "Semestrul 2"];
}
function populatePeriodOptions() {
  ["course-period", "course-detail-period"].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    const current = select.value;
    const periods = getPeriods();
    select.innerHTML = `<option value="">—</option>` + periods.map((p) => `<option value="${p}">${p}</option>`).join("");
    if (periods.includes(current)) select.value = current;
  });
}

/* ================= THEME (dark/light + culoare din shop) ================= */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  window.OrbivyxThemes?.refresh?.();
  localStorage.setItem("studyapp_theme", theme);
  const icon = theme === "dark" ? "☀️" : "🌙";
  ["theme-toggle", "theme-toggle-sb"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = icon;
  });
  if (gradesChartInstance) renderGradesChart();
  if (state.user) {
    if (document.getElementById("tab-schedule")?.classList.contains("active")) renderSchedule();
    if (document.getElementById("tab-home")?.classList.contains("active")) renderHome();
  }
}
function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  applyTheme(current === "dark" ? "light" : "dark");
}
(function initTheme() {
  const saved = localStorage.getItem("studyapp_theme");
  applyTheme(saved || "dark");
})();
document.getElementById("theme-toggle").addEventListener("click", toggleTheme);
document.getElementById("theme-toggle-sb").addEventListener("click", toggleTheme);

/* Aplică o temă de culoare cumpărată din shop (schimbă --primary/--accent).
   activeTheme=null → revine la culorile implicite ale aplicației. */
let cosmeticExpiryTimer=null;
function applyColorTheme(activeThemeId) {
  clearTimeout(cosmeticExpiryTimer);
  const effectiveThemeId =
    previewThemeId || activeThemeId;

  const item = state.shopCatalog.find(
    (i) =>
      i.id === effectiveThemeId &&
      i.type === "theme"
  );

  const paid=!!item?.passIncluded,pass=!!window.OrbivyxCourseCustomization?.active?.(state.wallet);
  if(paid&&!previewThemeId&&!pass&&state.wallet?.activeTheme===item.id)state.wallet.activeTheme=null;
  window.OrbivyxThemes.apply(paid&&!previewThemeId&&!pass ? null : item || null);
  if(pass){
    const expiries=[state.wallet?.semesterPassExpiresAt,state.wallet?.proExpiresAt].map(Date.parse).filter(n=>Number.isFinite(n)&&n>Date.now());
    if(expiries.length)cosmeticExpiryTimer=setTimeout(()=>{
      if(!state.user)return;applyColorTheme(state.wallet?.activeTheme);
      renderAll();renderHome();renderShopItems();window.OrbivyxPolish?.refresh?.();
    },Math.min(2147483647,Math.max(20,Math.max(...expiries)-Date.now()+25)));
  }
}

function applyAvatarFrame(activeFrameId) {
  const wrap = document.getElementById("user-avatar-wrap");
  wrap.className = "user-avatar-wrap";
  if (activeFrameId === "frame-gold") wrap.classList.add("frame-gold");
}

/* ================= PWA: SERVICE WORKER ================= */
// Registration and explicit update notification: campus-release.js.

/* ================= AUTH SCREENS ================= */
const loginScreen = document.getElementById("login-screen");
const appScreen = document.getElementById("app");

document.querySelectorAll(".auth-tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".auth-tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".auth-form").forEach((f) => f.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`${btn.dataset.auth}-form`).classList.add("active");
  });
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const identifier = document.getElementById("login-identifier").value.trim();
  const password = document.getElementById("login-password").value;
  const errBox = document.getElementById("login-error");
  errBox.classList.add("hidden");
  try {
    const data = await authApi("/login", { identifier, password });
    token = data.token;
    localStorage.setItem("studyapp_token", token);
    state.user = data.user;
    await bootstrapApp();
  } catch (err) {
    errBox.textContent = t(err.message) || err.message;
    errBox.classList.remove("hidden");
  }
});

document.getElementById("register-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("register-name").value.trim();
  const email = document.getElementById("register-email").value.trim();
  const password = document.getElementById("register-password").value;
  const educationLevel = document.getElementById("register-level").value;
  const errBox = document.getElementById("register-error");
  errBox.classList.add("hidden");
  try {
    const data = await authApi("/register", {
      name,
      email,
      password,
      educationLevel
    });
    token = data.token;
    localStorage.setItem("studyapp_token", token);
    state.user = data.user;
    await bootstrapApp();
    openOnboardingFlow();
  } catch (err) {
    errBox.textContent = t(err.message) || err.message;
    errBox.classList.remove("hidden");
  }
});

document.getElementById("google-login-btn").addEventListener("click", async () => {
  const errorBox = document.getElementById("oauth-error");

  errorBox.classList.add("hidden");

  try {
    const response = await fetch(`${AUTH}/google/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error === "alpha_code_invalid"
          ? t("alpha_code_invalid")
          : data.error || t("alpha_code_invalid")
      );
    }

    window.location.href = data.url;
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.classList.remove("hidden");
  }
});
document.getElementById("apple-login-btn").addEventListener("click", () => {
  showToast(t("toast_apple_soon"));
});

function logout(force = false) {
  if (force !== true && (shopPurchaseBusy||marketProBusy)) return;
  if(window.OrbivyxMarketPurchase?.guardLogout?.(force===true)===false)return;
  if (!window.OrbivyxOfflineEdit?.beforeLogout(force) && window.OrbivyxOfflineEdit) return;
  if(window.OrbivyxMathStudio?.close?.(force===true)===false)return;
  if(window.OrbivyxExamCenter?.guardLogout?.(force===true)===false)return;
  window.OrbivyxPolish?.clear?.();
  closeModal();
  marketProPending=null;marketFilter="all";marketSearch="";const search=document.getElementById("market-search");if(search)search.value="";document.querySelectorAll("[data-market-filter]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.marketFilter==="all")));
  window.OrbivyxOfflineEdit?.detach();
  offlineNoteDrafts.clear();

closePurchaseDialog();
  previewThemeId = null;
previewPurchaseBusy = false;
stopPreviewTimer();
  window.OrbivyxGradePlannerUI?.clear();
  releaseGradesChart();
  summaryRenderSequence++;
  document.getElementById("summary-body").replaceChildren();
  document.getElementById("summary-empty-state").classList.remove("hidden");
  window.OrbivyxCloseScheduleSharing?.();
  window.OrbivyxOffline?.revoke(token);
  clearTimeout(saveTimer);
  activeNoteId = null;
  token = null;
  shopOffersCache = null;
  shopHistoryRequest?.controller.abort();
  shopHistoryRequest = null;
  disconnectShopArtwork();
  homeAttendanceCache = null;
  localStorage.removeItem("studyapp_token");
  state = { user: null, courses: [], notes: [], tasks: [], wallet: null, shopCatalog: [], spPackages: [], scheduleEntries: [] };
  applyColorTheme(null);
  renderThemePreviewBar();
  loginScreen.classList.remove("hidden");
  appScreen.classList.add("hidden");
}
document.getElementById("logout-btn").addEventListener("click", logout);
document.getElementById("logout-btn-sb").addEventListener("click", logout);

function consumeGoogleRedirectToken() {
  const params = new URLSearchParams(window.location.search);
  const t2 = params.get("token");
  if (t2) {
    token = t2;
    localStorage.setItem("studyapp_token", token);
    window.history.replaceState({}, "", "/");
    return true;
  }
  return false;
}

/* ================= BOOTSTRAP ================= */
async function bootstrapFailure(error, bootstrapToken, verifiedUserId) {
  if (token !== bootstrapToken) return;
  if (error.status === 401 || error.status === 403) {
    window.OrbivyxOffline?.revoke(bootstrapToken);
    token = null;
    localStorage.removeItem("studyapp_token");
  }
  state.user = null;
  loginScreen.classList.remove("hidden");
  appScreen.classList.add("hidden");
  if (token === bootstrapToken && window.OrbivyxOffline?.unavailable(error)) {
    if (await window.OrbivyxOffline.openFallback(bootstrapToken, verifiedUserId)) return;
    if (token !== bootstrapToken) return;
  }
  if (error.status !== 401 && error.status !== 403) {
    showToast(window.currentLang === "en" ? "Server unavailable. Reload to try again." : "Server indisponibil. Reîncarcă pagina pentru a încerca din nou.");
  }
}

async function bootstrapApp() {
  const bootstrapToken = token;
  try {
    let response;
    const authController = new AbortController();
    const authTimeout = setTimeout(() => authController.abort(), 9000);
    try {
      response = await fetch(AUTH + "/me", { headers: authHeaders(), cache: "no-store", signal: authController.signal });
    } catch (error) {
      throw Object.assign(new Error("Session connection failed"), { offlineNetwork: true });
    } finally { clearTimeout(authTimeout); }
    if (token !== bootstrapToken) return;
    if (!response.ok) {
      const error = new Error("Session validation failed");
      error.status = response.status;
      throw error;
    }
    const me = await response.json();
    if (token !== bootstrapToken) return;
    if (!me.user?.id) throw new Error("Invalid session response");
    state.user = me.user;
    if (state.user.language && state.user.language !== window.currentLang) {
      window.currentLang = state.user.language;
      localStorage.setItem("studyapp_lang", window.currentLang);
    }
  } catch (error) {
    await bootstrapFailure(error, bootstrapToken);
    return;
  }

  const coreController = new AbortController();
  const coreTimeout = setTimeout(() => coreController.abort(), 12000);
  const [
    courses,
    notes,
    tasks,
    wallet,
    shopCatalog,
    scheduleEntries
  ] = await Promise.all([
    api("GET", "/courses", undefined, false, coreController.signal),
    api("GET", "/notes", undefined, false, coreController.signal),
    api("GET", "/tasks", undefined, false, coreController.signal),
    api("GET", "/wallet", undefined, false, coreController.signal),
    api("GET", "/shop/catalog", undefined, false, coreController.signal),
    api("GET", "/schedule", undefined, false, coreController.signal)
  ]).catch(async error => {
    if (error?.name === "AbortError" && coreController.signal.aborted)
      error = Object.assign(new Error("Connection timeout"), { offlineNetwork: true });
    await bootstrapFailure(error, bootstrapToken, state.user?.id);
    return [];
  }).finally(() => { clearTimeout(coreTimeout); coreController.abort(); });
  if (token !== bootstrapToken || !state.user || !Array.isArray(courses) ||
      !Array.isArray(notes) || !Array.isArray(tasks) || !Array.isArray(scheduleEntries) ||
      !wallet || !Array.isArray(shopCatalog)) return;

  state.courses = courses;
  state.notes = notes;
  state.tasks = tasks;
  state.wallet = wallet;
  state.shopCatalog = shopCatalog;
  state.spPackages = [];
  state.proPlans = [];
  state.scheduleEntries = scheduleEntries;
  const confirmedOfflineInitial = window.OrbivyxOffline ? structuredClone({courses,notes,tasks,scheduleEntries}) : undefined;
  if (window.OrbivyxOfflineEdit) await window.OrbivyxOfflineEdit.attach(bootstrapToken,state.user.id);
  if(token !== bootstrapToken || !state.user) return;

  loginScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
  if (state.user.needs_onboarding) {
    const savedLang = localStorage.getItem("studyapplang");

    if (savedLang) {
      window.currentLang = savedLang;
    }

    applyTranslations();

    const usernameInput = document.getElementById("onboarding-username");

    usernameInput.value =
      state.user.username ||
      state.user.email?.split("@")[0] ||
      "";
    toggleOnboardingFields(document.getElementById("onboarding-level").value);

    openOnboardingFlow();
  }

  applyTranslations();
  populatePeriodOptions();
  document.getElementById("greeting").textContent = t("greeting_hello", getFirstName());
  document.getElementById("user-avatar").textContent = getInitials(state.user.name);
  const roleBadge = document.getElementById("role-badge");
  if (state.user.role === "admin") roleBadge.classList.remove("hidden");
  else roleBadge.classList.add("hidden");

  applyColorTheme(wallet.activeTheme);
  applyAvatarFrame(wallet.activeFrame);
  updateWalletPill();

  updateScheduleScanAvailability();
  renderAll();
  requestNotificationPermission();
  void window.OrbivyxOffline?.authenticated(bootstrapToken, state.user, confirmedOfflineInitial);
}
document
  .getElementById("complete-onboarding-btn")
  .addEventListener("click", async () => {
    const usernameInput = document.getElementById("onboarding-username");
    const passwordInput = document.getElementById("onboarding-password");
    const errorBox = document.getElementById("onboarding-error");
    const onboarding = document.getElementById("modal-onboarding");

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    errorBox.classList.add("hidden");

    if (!username) {
      errorBox.textContent = t("onboarding_username_required");
      errorBox.classList.remove("hidden");
      usernameInput.focus();

      onboarding.classList.remove("onboarding-shake");
      void onboarding.offsetWidth;
      onboarding.classList.add("onboarding-shake");
      return;
    }

    if (!password) {
      errorBox.textContent = t("onboarding_password_required");
      errorBox.classList.remove("hidden");
      passwordInput.focus();

      onboarding.classList.remove("onboarding-shake");
      void onboarding.offsetWidth;
      onboarding.classList.add("onboarding-shake");
      return;
    }

    const button = document.getElementById("complete-onboarding-btn");

    button.disabled = true;

    try {
      const response = await fetch(AUTH + "/onboarding", {
        method: "PUT",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          username,
          password,
          educationLevel: document.getElementById("onboarding-level").value
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || t("onboarding_save_error"));
      }

      state.user = data.user;

      closeModal();
      applyTranslations();
      renderAll();

      showToast(t("onboarding_saved"));
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.classList.remove("hidden");

      onboarding.classList.remove("onboarding-shake");
      void onboarding.offsetWidth;
      onboarding.classList.add("onboarding-shake");
    } finally {
      button.disabled = false;
    }
  });
function getStudyPointsTransactionDescription(transaction) {
  const type = transaction.type;
  const rawDescription = transaction.description || "";
  const amount = Math.abs(Number(transaction.amount || 0));

  if (type === "daily_bonus") {
    return t("shop_history_daily_bonus");
  }

  if (type === "ad_watch") {
    return t("shop_history_ad_watch");
  }

  if (type === "sp_package") {
    if(rawDescription.startsWith("OrbitPoints demo:")){const match=rawDescription.match(/\((\d+) bani RON\)$/);return marketText("Pachet simulat","Simulated package")+(match?" · "+formatMarketRon(Number(match[1]))+" ("+formatMarketRon(0)+" "+marketText("încasați","charged")+")":"");}
    return t("shop_history_sp_package", { n: amount });
  }

  if (type === "pro_purchase") {
    if (rawDescription.startsWith("Semester Pass")) return window.currentLang === "en" ? "Semester Pass (simulation)" : "Semester Pass (simulare)";
    const names = {
      "Pro 1 zi": t("pro_day_name"),
      "Pro 7 zile": t("pro_week_name"),
      "Pro 30 zile": t("pro_month_name")
    };

    const planName = rawDescription.replace("Activare Pro: ", "");

    return t("shop_history_pro_purchase", {
      name: names[planName] || planName
    });
  }

  if (type === "shop_purchase") {
    const itemName = rawDescription.replace("Cumpărare: ", "");

    return t("shop_history_shop_purchase", {
      name: itemName
    });
  }

  return rawDescription || type;
}


let shopHistoryRequest = null;
function loadStudyPointsHistory(force = false) {
  if (!shopPanelVisible("packages") || !token) return Promise.resolve();
  if (!force && shopHistoryRequest?.token === token && shopHistoryRequest?.userId === state.user.id) return shopHistoryRequest.promise;
  shopHistoryRequest?.controller.abort();
  const request = { token, userId: state.user.id, controller: new AbortController(), promise: null };
  shopHistoryRequest = request;
  request.promise = fetchStudyPointsHistory(request);
  return request.promise;
}

async function fetchStudyPointsHistory(request) {
  const list = document.getElementById("study-points-history-list");
  const current = () => request === shopHistoryRequest && request.token === token && request.userId === state.user?.id;
  if (!list) return;
  const timeout = setTimeout(() => request.controller.abort(), 8000);

  list.innerHTML = `
    <div class="shop-history-empty">
      ${t("shop_history_loading")}
    </div>
  `;

  try {
    const result = await api("GET", "/wallet/transactions", undefined, false, request.controller.signal);
    if (!current()) return;
    if (!Array.isArray(result?.transactions)) throw new Error("Invalid history");
    const transactions = result.transactions;

    if (transactions.length === 0) {
      list.innerHTML = `
        <div class="shop-history-empty">
          ${t("shop_history_empty")}
        </div>
      `;
      return;
    }

    list.innerHTML = transactions.map((transaction) => {
      const amount = Number(transaction.amount || 0);

      const amountClass = amount >= 0
        ? "shop-history-positive"
        : "shop-history-negative";

      const amountText = amount >= 0
        ? `+${amount} OP`
        : `${amount} OP`;

      const date = new Date(transaction.created_at);

      const dateText = date.toLocaleString(
        window.currentLang === "en" ? "en-GB" : "ro-RO",
        {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        }
      );

      return `
        <div class="shop-history-item">
          <div class="shop-history-item-main">
            <span class="shop-history-description">
              ${escapeHtml(getStudyPointsTransactionDescription(transaction))}
            </span>

            <span class="shop-history-date">
              ${dateText}
            </span>
          </div>

          <div class="shop-history-item-side">
            <span class="${amountClass}">
              ${amountText}
            </span>

            <span class="shop-history-balance">
              ${t("shop_history_balance", {
        n: transaction.balance_after
      })}
            </span>
          </div>
        </div>
      `;
    }).join("");
  } catch {
    if (current()) list.innerHTML = `
      <div class="shop-history-empty">
        ${t("shop_history_error")}
      </div>
    `;
  } finally {
    clearTimeout(timeout);
    if (shopHistoryRequest === request) shopHistoryRequest = null;
  }
}
/* ================= TABS ================= */
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

function switchTab(name) {
  // A notebook may have unsaved local changes. Keep the current tab if the user declines to leave.
  if (name !== "math-studio" && window.OrbivyxMathStudio?.isEmbeddedOpen?.() &&
      window.OrbivyxMathStudio.close() === false) {
    closeMobileMenu();
    return;
  }
  if (name !== "grades") releaseGradesChart();
  closeMobileMenu();
  document.querySelectorAll(".tab").forEach((tEl) => tEl.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById(`tab-${name}`).classList.add("active");
  document.querySelectorAll(`.tab-btn[data-tab="${name}"]`).forEach((b) => b.classList.add("active"));
  if (name === "home") renderHome();
  if (name === "notes") renderNotes();
  if (name === "courses") renderCourses();
  if (name === "tasks") renderTasks();
  if (name === "grades") renderGradesTab();
  if (name === "summary") renderSummaryTab();
  if (name === "exam-center") {
    window.OrbivyxExamCenter?.open?.();
    document.querySelector(".content")?.scrollTo?.({ top: 0 });
  }
  if (name === "math-studio") {
    window.OrbivyxMathStudio?.open?.({ embedded: true });
    document.querySelector(".content")?.scrollTo?.({ top: 0 });
  }
  if (name === "schedule") {
    activeScheduleView = "dynamic";
    dynamicScheduleDay = new Date().getDay();

    document.querySelectorAll("[data-schedule-view]").forEach((button) => {
      button.classList.toggle(
        "active",
        button.dataset.scheduleView === "dynamic"
      );
    });

    renderSchedule();
  }
}

/* ================= SWIPE GESTURES (mobil/tabletă) ================= */
const TAB_ORDER = ["home", "notes", "courses", "tasks", "grades", "summary", "schedule"];
let swipeStartX = 0, swipeStartY = 0, swipeTracking = false;

function isMobileNav() {
  return window.matchMedia("(max-width: 859px)").matches;
}
function currentTabName() {
  const activeBtn = document.querySelector(".tabbar .tab-btn.active") || document.querySelector(".sidebar-nav .tab-btn.active");
  return activeBtn ? activeBtn.dataset.tab : "home";
}
function swipeToTab(direction) {
  const current = currentTabName();
  const idx = TAB_ORDER.indexOf(current);
  if (idx === -1) return;
  const nextIdx = direction === "left" ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= TAB_ORDER.length) return;
  switchTab(TAB_ORDER[nextIdx]);
}
(function initSwipe() {
  const area = document.getElementById("swipe-area");
  if (!area) return;
  area.addEventListener("touchstart", (e) => {
    if (!isMobileNav() || !state.user || ["math-studio","exam-center"].includes(currentTabName())) { swipeTracking = false; return; }
    if (e.target.closest(".carousel") || e.target.closest("textarea") || e.target.closest("select") || e.target.closest(".scrollable")) {
      swipeTracking = false;
      return;
    }
    swipeStartX = e.touches[0].clientX;
    swipeStartY = e.touches[0].clientY;
    swipeTracking = true;
  }, { passive: true });
  area.addEventListener("touchend", (e) => {
    if (!swipeTracking) return;
    swipeTracking = false;
    const deltaX = e.changedTouches[0].clientX - swipeStartX;
    const deltaY = e.changedTouches[0].clientY - swipeStartY;
    if (Math.abs(deltaX) > 70 && Math.abs(deltaX) > Math.abs(deltaY) * 1.8) {
      swipeToTab(deltaX < 0 ? "left" : "right");
    }
  }, { passive: true });
})();

/* ================= MODALS ================= */
const overlay = document.getElementById("modal-overlay");
function openModal(id) {
  const appNode=document.getElementById("app");if(appNode)appNode.inert=id==="modal-shop";
  if (id !== "modal-shop") disconnectShopArtwork();
  overlay.classList.remove("hidden");
  document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
  document.getElementById(id).classList.remove("hidden");
  window.OrbivyxPolish?.opened?.(id);
}
function closeModal() {
  disconnectShopArtwork();
  const appNode=document.getElementById("app");if(appNode)appNode.inert=false;
  overlay.classList.add("hidden");
}
document.querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", closeModal));
overlay.addEventListener("click", e => {
  if (e.target !== overlay) return;

  const onboarding = document.getElementById("modal-onboarding");

  if (onboarding && !onboarding.classList.contains("hidden")) {
    const errorBox = document.getElementById("onboarding-error");

    errorBox.textContent = t("onboarding_password_required");
    errorBox.classList.remove("hidden");

    onboarding.classList.remove("onboarding-shake");
    void onboarding.offsetWidth;
    onboarding.classList.add("onboarding-shake");

    return;
  }

  closeModal();
});
/* =====================================================
   UTILITARE — Scanner PDF
   Etapa 2.3: deschidere modal
   ===================================================== */

const openDocumentScannerButton = document.getElementById(
  "open-document-scanner-btn"
);

openDocumentScannerButton?.addEventListener("click", () => {
  openModal("modal-document-scanner");
});
const documentScannerCameraButton = document.getElementById(
  "document-scanner-camera-btn"
);

const documentScannerImagesButton = document.getElementById(
  "document-scanner-images-btn"
);

const documentScannerImportPdfButton = document.getElementById(
  "document-scanner-import-pdf-btn"
);

const documentScannerCameraInput = document.getElementById(
  "document-scanner-camera-input"
);

const documentScannerImagesInput = document.getElementById(
  "document-scanner-images-input"
);

const documentScannerPdfInput = document.getElementById(
  "document-scanner-pdf-input"
);

function resetAndOpenDocumentInput(input) {
  if (!input) return;

  /*
    Permite utilizatorului să aleagă din nou exact același fișier
    după ce îl va șterge sau va relua scanarea.
  */
  input.value = "";
  input.click();
}

documentScannerCameraButton?.addEventListener("click", () => {
  resetAndOpenDocumentInput(documentScannerCameraInput);
});

documentScannerImagesButton?.addEventListener("click", () => {
  resetAndOpenDocumentInput(documentScannerImagesInput);
});

documentScannerImportPdfButton?.addEventListener("click", () => {
  resetAndOpenDocumentInput(documentScannerPdfInput);
});
/* =====================================================
   UTILITARE — Scanner PDF
   Etapa 3.5: imagini, miniaturi și preview
   ===================================================== */

let documentScannerPages = [];
let activeDocumentScannerPageIndex = -1;

const documentScannerStartCard = document.querySelector(
  ".document-scanner-start-card"
);

const documentScannerEditor = document.getElementById(
  "document-scanner-editor"
);

const documentScannerPageCount = document.getElementById(
  "document-scanner-page-count"
);

const documentScannerPagesBadge = document.getElementById(
  "document-scanner-pages-badge"
);

const documentScannerPagesList = document.getElementById(
  "document-scanner-pages-list"
);

const documentScannerPreviewEmpty = document.getElementById(
  "document-scanner-preview-empty"
);

const documentScannerPreviewImage = document.getElementById(
  "document-scanner-preview-image"
);

const documentScannerPreviewActions = document.getElementById(
  "document-scanner-preview-actions"
);

const documentScannerAddPageButton = document.getElementById(
  "document-scanner-add-page-btn"
);

const documentScannerResetButton = document.getElementById(
  "document-scanner-reset-btn"
);

const documentScannerRotateLeftButton = document.getElementById(
  "document-scanner-rotate-left-btn"
);

const documentScannerRotateRightButton = document.getElementById(
  "document-scanner-rotate-right-btn"
);

const documentScannerDeletePageButton = document.getElementById(
  "document-scanner-delete-page-btn"
);

const documentScannerContinueButton = document.getElementById(
  "document-scanner-continue-btn"
);

function documentScannerPageLabel(count) {
  return t(
    count === 1
      ? "scanner_selected_one"
      : "scanner_selected_many",
    { n: count }
  );
}

function showDocumentScannerEditor() {
  documentScannerStartCard?.classList.add("hidden");
  documentScannerEditor?.classList.remove("hidden");
}

function showDocumentScannerStart() {
  documentScannerEditor?.classList.add("hidden");
  documentScannerStartCard?.classList.remove("hidden");
}

function clearDocumentScannerPages() {
  documentScannerPages.forEach((page) => {
    if (page.url) {
      URL.revokeObjectURL(page.url);
    }
  });

  documentScannerPages = [];
  activeDocumentScannerPageIndex = -1;
}

function resetDocumentScanner() {
  clearDocumentScannerPages();

  documentScannerCameraInput.value = "";
  documentScannerImagesInput.value = "";
  documentScannerPdfInput.value = "";

  showDocumentScannerStart();
  renderDocumentScannerEditor();
}

function addDocumentScannerImages(files) {
  const imageFiles = files.filter((file) => file.type.startsWith("image/"));

  if (imageFiles.length === 0) {
    showToast(t("scanner_toast_choose_image"));
    return;
  }

  imageFiles.forEach((file) => {
    documentScannerPages.push({
      file,
      url: URL.createObjectURL(file),
      rotation: 0
    });
  });

  activeDocumentScannerPageIndex = documentScannerPages.length - imageFiles.length;

  showDocumentScannerEditor();
  renderDocumentScannerEditor();
}

function renderDocumentScannerEditor() {
  const pageCount = documentScannerPages.length;
  updateDocumentScannerReorderButtons();

  if (documentScannerPageCount) {
    documentScannerPageCount.textContent = documentScannerPageLabel(pageCount);
  }

  if (documentScannerPagesBadge) {
    documentScannerPagesBadge.textContent = pageCount;
  }

  if (documentScannerContinueButton) {
    documentScannerContinueButton.disabled = pageCount === 0;
  }

  if (!documentScannerPagesList) return;

  documentScannerPagesList.innerHTML = "";

  documentScannerPages.forEach((page, index) => {
    const thumbButton = document.createElement("button");
    thumbButton.type = "button";
    thumbButton.className = "document-scanner-page-thumb";

    if (index === activeDocumentScannerPageIndex) {
      thumbButton.classList.add("active");
    }

    const image = document.createElement("img");
    image.className = "document-scanner-page-thumb-image";
    image.src = page.croppedDataUrl || page.url;
    image.alt = t("scanner_page_number", {
  n: index + 1
});
    image.style.transform = `rotate(${page.rotation}deg)`;

    const copy = document.createElement("span");
    copy.className = "document-scanner-page-thumb-copy";

    const title = document.createElement("strong");
    title.textContent = t("scanner_page_number", {
  n: index + 1
});

    const subtitle = document.createElement("span");
    subtitle.textContent = t("scanner_thumbnail_hint");

    copy.append(title, subtitle);
    thumbButton.append(image, copy);

    thumbButton.addEventListener("click", () => {
      activeDocumentScannerPageIndex = index;
      renderDocumentScannerEditor();
    });

    documentScannerPagesList.appendChild(thumbButton);
  });

  const activePage = documentScannerPages[activeDocumentScannerPageIndex];

  if (!activePage) {
    documentScannerPreviewEmpty?.classList.remove("hidden");
    documentScannerPreviewImage?.classList.add("hidden");
    documentScannerPreviewActions?.classList.add("hidden");

    if (documentScannerPreviewImage) {
      documentScannerPreviewImage.removeAttribute("src");
      documentScannerPreviewImage.style.transform = "";
    }

    return;
  }

  documentScannerPreviewEmpty?.classList.add("hidden");
  documentScannerPreviewImage?.classList.remove("hidden");
  documentScannerPreviewActions?.classList.remove("hidden");

  if (documentScannerPreviewImage) {
    documentScannerPreviewImage.src =
  activePage.croppedDataUrl || activePage.url;
    documentScannerPreviewImage.style.transform = `rotate(${activePage.rotation}deg)`;
  }
}

/* Camera: fotografia aleasă intră ca prima sau următoarea pagină */
documentScannerCameraInput?.addEventListener("change", (event) => {
  addDocumentScannerImages(Array.from(event.target.files || []));
});

/* Galerie: pot fi selectate una sau mai multe imagini */
documentScannerImagesInput?.addEventListener("change", (event) => {
  addDocumentScannerImages(Array.from(event.target.files || []));
});

/*
  PDF existent nu este încă importat în editor.
  În etapa următoare vom trata separat PDF-urile deja create.
*/
documentScannerPdfInput?.addEventListener("change", (event) => {
  const file = event.target.files?.[0];

  if (!file) return;

  showToast(t("scanner_toast_pdf_import_soon"));
  event.target.value = "";
});

/* Adaugă încă o pagină: deschide galeria pentru selecție multiplă */
documentScannerAddPageButton?.addEventListener("click", () => {
  resetAndOpenDocumentInput(documentScannerImagesInput);
});

/* Revine la ecranul inițial și șterge paginile din sesiunea curentă */
documentScannerResetButton?.addEventListener("click", () => {
  resetDocumentScanner();
});

/* Rotație pagină activă */
documentScannerRotateLeftButton?.addEventListener("click", () => {
  const activePage = documentScannerPages[activeDocumentScannerPageIndex];

  if (!activePage) return;

  activePage.rotation = (activePage.rotation - 90 + 360) % 360;
  renderDocumentScannerEditor();
});

documentScannerRotateRightButton?.addEventListener("click", () => {
  const activePage = documentScannerPages[activeDocumentScannerPageIndex];

  if (!activePage) return;

  activePage.rotation = (activePage.rotation + 90) % 360;
  renderDocumentScannerEditor();
});

/* Șterge pagina selectată */
documentScannerDeletePageButton?.addEventListener("click", () => {
  const activePage = documentScannerPages[activeDocumentScannerPageIndex];

  if (!activePage) return;

  if (activePage.url) {
    URL.revokeObjectURL(activePage.url);
  }

  documentScannerPages.splice(activeDocumentScannerPageIndex, 1);

  if (documentScannerPages.length === 0) {
    activeDocumentScannerPageIndex = -1;
    resetDocumentScanner();
    return;
  }

  activeDocumentScannerPageIndex = Math.min(
    activeDocumentScannerPageIndex,
    documentScannerPages.length - 1
  );

  renderDocumentScannerEditor();
});

/*
  În acest moment nu generăm PDF-ul.
  Butonul este activ doar ca să confirmăm că fluxul ajunge corect aici.
*/
/* =====================================================
   EXPORT PDF — Scanner PDF
   Etapa 3.7: imagini → pagini A4 → descărcare PDF
   ===================================================== */

/*
  Încarcă fotografia din sesiunea curentă.
  Folosim URL-ul temporar creat deja cu URL.createObjectURL().
*/
function loadDocumentScannerImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(	t("scanner_error_image_load")));

    image.src = url;
  });
}

/*
  Aplică rotația selectată în editor și micșorează imaginile foarte mari.
  Rezultatul este JPEG, potrivit pentru PDF-uri mai mici și mai rapide.
*/
async function prepareDocumentScannerPageForPdf(page) {
  const image = await loadDocumentScannerImage(
  page.croppedDataUrl || page.url
);

  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const isSideways = page.rotation % 180 !== 0;

  const rotatedWidth = isSideways ? sourceHeight : sourceWidth;
  const rotatedHeight = isSideways ? sourceWidth : sourceHeight;

  /*
    Limităm latura mare la 2200px.
    Este suficient pentru o scanare A4 clară, dar evită PDF-uri exagerat de mari.
  */
  const maximumSide = 3200;
  const scale = Math.min(
    1,
    maximumSide / Math.max(rotatedWidth, rotatedHeight)
  );

  const canvas = document.createElement("canvas");

  canvas.width = Math.max(1, Math.round(rotatedWidth * scale));
  canvas.height = Math.max(1, Math.round(rotatedHeight * scale));

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error(	t("scanner_error_pdf_canvas"));
  }

  /*
    Fundal alb: o fotografie PNG cu transparență nu devine neagră în PDF.
  */
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((page.rotation * Math.PI) / 180);

  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;

  context.drawImage(
    image,
    -drawWidth / 2,
    -drawHeight / 2,
    drawWidth,
    drawHeight
  );

  context.restore();

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.95),
    width: canvas.width,
    height: canvas.height
  };
}

/*
  Creează câte o pagină A4 portret pentru fiecare fotografie.
  Imaginea păstrează proporțiile și este încadrată cu margini de 10 mm.
*/
async function createDocumentScannerPdf() {
  try {
    await window.OrbivyxLibraries.load("pdf");
  } catch {
    throw new Error(t("scanner_error_pdf_library"));
  }
  if (!window.jspdf?.jsPDF) throw new Error(t("scanner_error_pdf_library"));

  const { jsPDF } = window.jspdf;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true
  });

 pdf.setProperties({
  title: t("scanner_pdf_title"),
  subject: t("scanner_pdf_subject"),
  author: "Orbivyx",
  creator: "Orbivyx"
});

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 0;

  const maximumImageWidth = pageWidth - margin * 2;
  const maximumImageHeight = pageHeight - margin * 2;

  for (let index = 0; index < documentScannerPages.length; index += 1) {
    const page = documentScannerPages[index];
    const preparedPage = await prepareDocumentScannerPageForPdf(page);

    if (index > 0) {
      pdf.addPage("a4", "portrait");
    }

    const imageRatio = preparedPage.width / preparedPage.height;
    const availableRatio = maximumImageWidth / maximumImageHeight;

    let pdfImageWidth;
    let pdfImageHeight;

    if (imageRatio > availableRatio) {
      pdfImageWidth = maximumImageWidth;
      pdfImageHeight = pdfImageWidth / imageRatio;
    } else {
      pdfImageHeight = maximumImageHeight;
      pdfImageWidth = pdfImageHeight * imageRatio;
    }

    const x = (pageWidth - pdfImageWidth) / 2;
    const y = (pageHeight - pdfImageHeight) / 2;

    pdf.addImage(
      preparedPage.dataUrl,
      "JPEG",
      x,
      y,
      pdfImageWidth,
      pdfImageHeight,
      `studyapp-page-${index + 1}`,
      "FAST"
    );
  }

  const date = new Date().toISOString().slice(0, 10);

  return {
    pdf,
    filename: `studyapp-scan-${date}.pdf`
  };
}
documentScannerContinueButton?.addEventListener("click", async () => {
  if (documentScannerPages.length === 0) return;

  try {
    documentScannerContinueButton.disabled = true;
    setDocumentScannerButtonLabel(
  documentScannerContinueButton,
  "scanner_creating_pdf"
);

    const { pdf, filename } = await createDocumentScannerPdf();

    pdf.save(filename);

    showToast(t("scanner_toast_pdf_ready"));
  } catch (error) {
    console.error("Eroare la generarea PDF-ului:", error);

    showToast(t("scanner_toast_pdf_failed"));
  } finally {
    documentScannerContinueButton.disabled = false;
   setDocumentScannerButtonLabel(
  documentScannerContinueButton,
  "scanner_continue"
);
  }
});
/* =====================================================
   SCANNER — OpenCV pentru auto-crop
   Etapa 3.8: verificare inițializare
   ===================================================== */

   async function waitForDocumentScannerOpenCv(timeoutMs = 30000) {
  try {
    await window.OrbivyxLibraries.load("opencv");
  } catch {
    throw new Error(t("scanner_error_cv_init"));
  }
  return new Promise((resolve, reject) => {
    let finished = false;
    let resolvedLibrary = null;

    const observed = new Set();

    let intervalId;
    let timeoutId;

    function finish(error, library) {
      if (finished) return;

      finished = true;
      clearInterval(intervalId);
      clearTimeout(timeoutId);

      if (error) {
        reject(error);
        return;
      }

      // Returnăm un înveliș simplu, nu obiectul OpenCV direct.
      resolve({ cv: library });
    }

    function check() {
      if (finished) return;

      try {
        const candidate = resolvedLibrary || window.cv;

        if (!candidate) return;

        // Verificăm întâi API-ul, chiar dacă obiectul are și .then().
        if (
          typeof candidate.Mat === "function" &&
          typeof candidate.imread === "function" &&
          typeof candidate.warpPerspective === "function"
        ) {
          finish(null, candidate);
          return;
        }

        if (
          typeof candidate.then === "function" &&
          !observed.has(candidate)
        ) {
          observed.add(candidate);

          candidate.then(
            (library) => {
              resolvedLibrary = library;
              check();
            },
            (error) => {
              finish(
                error instanceof Error
                  ? error
                  : new Error(	t("scanner_error_cv_init"))
              );
            }
          );
        }
      } catch (error) {
        finish(error);
      }
    }

    intervalId = setInterval(check, 100);

    timeoutId = setTimeout(() => {
      finish(
        new Error(
          t("scanner_error_cv_timeout")
        )
      );
    }, timeoutMs);

    check();
  });
}
/* =====================================================
   SCANNER — Auto-crop document
   Detectare contur + corecție de perspectivă
   ===================================================== */

const documentScannerAutoCropButton = document.getElementById(
  "document-scanner-auto-crop-btn"
);

const documentScannerOriginalButton = document.getElementById(
  "document-scanner-original-btn"
);

let documentScannerCropBusy = false;

function orderDocumentScannerCorners(points) {
  const center = points.reduce(
    (result, point) => ({
      x: result.x + point.x / 4,
      y: result.y + point.y / 4
    }),
    { x: 0, y: 0 }
  );

  const ordered = [...points].sort(
    (a, b) =>
      Math.atan2(a.y - center.y, a.x - center.x) -
      Math.atan2(b.y - center.y, b.x - center.x)
  );

  let start = 0;

  for (let index = 1; index < 4; index += 1) {
    if (
      ordered[index].x + ordered[index].y <
      ordered[start].x + ordered[start].y
    ) {
      start = index;
    }
  }

  return [...ordered.slice(start), ...ordered.slice(0, start)];
}

async function autoCropDocumentScannerPage(page) {
  console.log("[AutoCrop] 1. Aștept OpenCV");

const { cv } = await waitForDocumentScannerOpenCv();

console.log("[AutoCrop] 2. OpenCV disponibil; încarc fotografia");

const image = await loadDocumentScannerImage(page.url);

console.log("[AutoCrop] 3. Fotografie încărcată", {
  width: image.naturalWidth,
  height: image.naturalHeight
});

  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    900 / Math.max(image.naturalWidth, image.naturalHeight)
  );

  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error(t("scanner_error_image_prepare"));
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const resources = [];
  const keep = (resource) => {
    resources.push(resource);
    return resource;
  };

  try {
    console.log("[AutoCrop] 4. Încep procesarea", {
  width: canvas.width,
  height: canvas.height
});
    const source = keep(cv.imread(canvas));
    const gray = keep(new cv.Mat());
    const blurred = keep(new cv.Mat());
    const edges = keep(new cv.Mat());
    const closed = keep(new cv.Mat());
    const contours = keep(new cv.MatVector());
    const hierarchy = keep(new cv.Mat());
    const kernel = keep(
      cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5))
    );

    cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    cv.Canny(blurred, edges, 40, 120);
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel);
    console.log("[AutoCrop] 5. Încep detectarea contururilor");
    cv.findContours(
      closed,
      contours,
      hierarchy,
      cv.RETR_LIST,
      cv.CHAIN_APPROX_SIMPLE
    );
    console.log("[AutoCrop] 6. Contururi găsite:", contours.size());

    const imageArea = source.cols * source.rows;
    let bestCorners = null;
    let bestArea = 0;

    for (let index = 0; index < contours.size(); index += 1) {
      const contour = contours.get(index);
      const polygon = new cv.Mat();

      try {
        const perimeter = cv.arcLength(contour, true);

        cv.approxPolyDP(contour, polygon, perimeter * 0.02, true);

        if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) {
          continue;
        }

        const area = Math.abs(cv.contourArea(polygon));

        if (
          area < imageArea * 0.2 ||
          area > imageArea * 0.98 ||
          area <= bestArea
        ) {
          continue;
        }

        const points = [];

        for (let pointIndex = 0; pointIndex < 4; pointIndex += 1) {
          points.push({
            x: polygon.data32S[pointIndex * 2],
            y: polygon.data32S[pointIndex * 2 + 1]
          });
        }

        // Evităm contururi lipite de marginea fotografiei.
        const touchesBorder = points.some(
          (point) =>
            point.x <= 2 ||
            point.y <= 2 ||
            point.x >= source.cols - 3 ||
            point.y >= source.rows - 3
        );

        if (touchesBorder) continue;

        bestArea = area;
        bestCorners = orderDocumentScannerCorners(points);
      } finally {
        polygon.delete();
        contour.delete();
      }
    }
    console.log("[AutoCrop] 7. Analiza contururilor terminată", bestCorners);
    if (!bestCorners) {
      throw new Error(
        t("scanner_error_contour")
      );
    }

   // Detectarea este terminată. Pregătim sursa pentru decupare.
const renderCanvas = document.createElement("canvas");

const maximumRenderSide = 3200;

const renderScale = Math.min(
  1,
  maximumRenderSide / Math.max(
    image.naturalWidth,
    image.naturalHeight
  )
);

renderCanvas.width = Math.max(
  1,
  Math.round(image.naturalWidth * renderScale)
);

renderCanvas.height = Math.max(
  1,
  Math.round(image.naturalHeight * renderScale)
);

const renderContext = renderCanvas.getContext("2d");

if (!renderContext) {
  throw new Error(t("scanner_error_high_resolution"));
}

renderContext.fillStyle = "#ffffff";
renderContext.fillRect(
  0,
  0,
  renderCanvas.width,
  renderCanvas.height
);

renderContext.drawImage(
  image,
  0,
  0,
  renderCanvas.width,
  renderCanvas.height
);

// Convertim colțurile din imaginea de analiză în imaginea mare.
// Folosim rapoarte separate pentru a ține cont de rotunjiri.
const ratioX = renderCanvas.width / canvas.width;
const ratioY = renderCanvas.height / canvas.height;

const renderCorners = bestCorners.map((point) => ({
  x: point.x * ratioX,
  y: point.y * ratioY
}));

const [topLeft, topRight, bottomRight, bottomLeft] = renderCorners;

const distance = (a, b) => Math.hypot(
  a.x - b.x,
  a.y - b.y
);

const width = Math.round(
  Math.max(
    distance(topLeft, topRight),
    distance(bottomLeft, bottomRight)
  )
);

const height = Math.round(
  Math.max(
    distance(topLeft, bottomLeft),
    distance(topRight, bottomRight)
  )
);

if (width < 100 || height < 100) {
  throw new Error(t("scanner_error_document_small"));
}

console.log("[AutoCrop] Decupare la rezoluție mare", {
  analysis: `${canvas.width} × ${canvas.height}`,
  source: `${renderCanvas.width} × ${renderCanvas.height}`,
  output: `${width} × ${height}`
});

const renderSource = keep(cv.imread(renderCanvas));

const sourcePoints = keep(
  cv.matFromArray(
    4,
    1,
    cv.CV_32FC2,
    renderCorners.flatMap((point) => [point.x, point.y])
  )
);

const destinationPoints = keep(
  cv.matFromArray(4, 1, cv.CV_32FC2, [
    0, 0,
    width - 1, 0,
    width - 1, height - 1,
    0, height - 1
  ])
);

const transform = keep(
  cv.getPerspectiveTransform(sourcePoints, destinationPoints)
);

const result = keep(new cv.Mat());

cv.warpPerspective(
  renderSource,
  result,
  transform,
  new cv.Size(width, height),
  cv.INTER_LINEAR,
  cv.BORDER_REPLICATE
);

const output = document.createElement("canvas");
cv.imshow(output, result);

// Evităm compresia JPEG în această etapă intermediară.
// Compresia finală rămâne în funcția de pregătire pentru PDF.
return output.toDataURL("image/png");
  } finally {
    resources.reverse().forEach((resource) => resource.delete());
  }
}

documentScannerAutoCropButton?.addEventListener("click", async () => {
  if (documentScannerCropBusy) return;

  const page = documentScannerPages[activeDocumentScannerPageIndex];

  if (!page) return;

  documentScannerCropBusy = true;
  documentScannerAutoCropButton.disabled = true;
  setDocumentScannerButtonLabel(
  documentScannerAutoCropButton,
  "scanner_detecting"
);

  if (documentScannerOriginalButton) {
    documentScannerOriginalButton.disabled = true;
  }

  try {
    // Permite afișarea stării butonului înainte de procesare.
    await new Promise((resolve) => setTimeout(resolve, 50));

    const croppedDataUrl = await autoCropDocumentScannerPage(page);

    // Pagina poate fi ștearsă în timpul încărcării bibliotecii.
    if (!documentScannerPages.includes(page)) return;

    page.croppedDataUrl = croppedDataUrl;
    renderDocumentScannerEditor();

    showToast(t("scanner_toast_crop_applied"));
  } catch (error) {
    console.error("Auto-crop:", error);
    showToast(error.message || t("scanner_toast_crop_failed"));
  } finally {
    documentScannerCropBusy = false;
    documentScannerAutoCropButton.disabled = false;
    setDocumentScannerButtonLabel(
  documentScannerAutoCropButton,
  "scanner_auto_crop"
);

    if (documentScannerOriginalButton) {
      documentScannerOriginalButton.disabled = false;
    }
  }
});

documentScannerOriginalButton?.addEventListener("click", () => {
  if (documentScannerCropBusy) return;

  const page = documentScannerPages[activeDocumentScannerPageIndex];

  if (!page) return;

  delete page.croppedDataUrl;
  renderDocumentScannerEditor();

  showToast(t("scanner_toast_original_restored"));
});
/* =====================================================
   SCANNER — Reordonarea paginilor
   ===================================================== */

function updateDocumentScannerReorderButtons() {
  const earlierButton = document.getElementById(
    "document-scanner-move-earlier-btn"
  );

  const laterButton = document.getElementById(
    "document-scanner-move-later-btn"
  );

  const index = activeDocumentScannerPageIndex;
  const count = documentScannerPages.length;
  const hasActivePage = index >= 0 && index < count;

  if (earlierButton) {
    earlierButton.disabled = !hasActivePage || index === 0;
  }

  if (laterButton) {
    laterButton.disabled = !hasActivePage || index === count - 1;
  }
}

function moveActiveDocumentScannerPage(direction) {
  if (direction !== -1 && direction !== 1) return;

  // Nu schimbăm ordinea în timpul generării PDF-ului.
  if (
    documentScannerPages.length > 0 &&
    documentScannerContinueButton?.disabled
  ) {
    return;
  }

  if (documentScannerCropBusy) {
    showToast(t("scanner_toast_wait_crop"));
    return;
  }

  const currentIndex = activeDocumentScannerPageIndex;
  const targetIndex = currentIndex + direction;

  if (
    currentIndex < 0 ||
    currentIndex >= documentScannerPages.length ||
    targetIndex < 0 ||
    targetIndex >= documentScannerPages.length
  ) {
    return;
  }

  [
    documentScannerPages[currentIndex],
    documentScannerPages[targetIndex]
  ] = [
    documentScannerPages[targetIndex],
    documentScannerPages[currentIndex]
  ];

  // Păstrăm selectată aceeași fotografie după mutare.
  activeDocumentScannerPageIndex = targetIndex;

  renderDocumentScannerEditor();

  const thumbnails = documentScannerPagesList?.querySelectorAll(
    ".document-scanner-page-thumb"
  );

  thumbnails?.[targetIndex]?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "smooth"
  });

  showToast(
  t("scanner_toast_page_moved", {
    n: targetIndex + 1
  })
);
}

document.getElementById(
  "document-scanner-move-earlier-btn"
)?.addEventListener("click", () => {
  moveActiveDocumentScannerPage(-1);
});

document.getElementById(
  "document-scanner-move-later-btn"
)?.addEventListener("click", () => {
  moveActiveDocumentScannerPage(1);
});
/* ================= SETTINGS ================= */
function openSettingsModal() {
  document.getElementById("settings-moodle-url").value =
    state.user.moodle_ics_url || "";

  document.getElementById("settings-language").value =
    window.currentLang;

  document.getElementById("settings-education-level").value =
    state.user.education_level || "facultate";

  const activeHours =
    state.user.reminder_hours_before || [24, 1];

  document
    .querySelectorAll("#reminder-options input[type=checkbox]")
    .forEach((cb) => {
      cb.checked = activeHours.includes(Number(cb.value));
    });
  toggleSettingsFields(state.user.education_level || "facultate");
  const activeTheme =
    document.documentElement.getAttribute("data-theme") || "light";

  document.querySelectorAll("[data-theme-choice]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.themeChoice === activeTheme
    );
  });
  openModal("modal-settings");
}
document.querySelectorAll("[data-theme-choice]").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.themeChoice;

    applyTheme(theme);

    document.querySelectorAll("[data-theme-choice]").forEach(choice => {
      choice.classList.toggle(
        "active",
        choice.dataset.themeChoice === theme
      );
    });
  });
});
document.getElementById("settings-btn").addEventListener("click", openSettingsModal);
document.getElementById("settings-btn-sb").addEventListener("click", openSettingsModal);

document.getElementById("save-settings-btn").addEventListener("click", async () => {
  const moodleIcsUrl = document.getElementById("settings-moodle-url").value.trim();
  const reminderHoursBefore = Array.from(document.querySelectorAll("#reminder-options input[type=checkbox]:checked"))
    .map((cb) => Number(cb.value));
  const language = document.getElementById("settings-language").value;
  const educationLevel = document.getElementById("settings-education-level").value;

  const payload = {
    moodleIcsUrl,
    reminderHoursBefore,
    language,
    educationLevel
  };

  try {
    const updated = await api("PUT", "/settings", payload);
    state.user.moodle_ics_url = updated.moodle_ics_url;
    state.user.reminder_hours_before = updated.reminder_hours_before;
    state.user.education_level = updated.education_level;
    state.user.language = updated.language;
    updateScheduleScanAvailability();
    closeModal();
    if (window.currentLang !== language) setLang(language);
    else populatePeriodOptions();
    showToast(t("toast_settings_saved"));
  } catch (err) { showToast(err.message); }
});
function toggleOnboardingFields(level) {
  const isUniversity = level === "facultate";
  document.getElementById("onboarding-group-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("onboarding-subgroup-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("onboarding-class-field").classList.toggle("hidden", isUniversity);
}

document.getElementById("onboarding-level").addEventListener("change", (e) => {
  toggleOnboardingFields(e.target.value);
});

function toggleSettingsFields(level) {
  const isUniversity = level === "facultate";
  document.getElementById("settings-group-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("settings-subgroup-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("settings-class-field").classList.toggle("hidden", isUniversity);
}

document.getElementById("settings-education-level").addEventListener("change", (e) => {
  toggleSettingsFields(e.target.value);
});
/* ================= WALLET (StudyPoints) ================= */
function formatSPCompact(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  const dot = window.currentLang === "en" ? "." : ",";
  const trim = x => String(x).replace(".", dot);

  if (n < 1000) return String(n);
  if (n < 10000) return trim(Math.floor(n / 100) / 10) + "k";
  if (n < 1000000) return Math.floor(n / 1000) + "k";
  return trim(Math.floor(n / 100000) / 10) + "M";
}

function updateWalletPill() {
  const balanceEl = document.getElementById("wallet-balance");
  const pill = document.getElementById("wallet-pill");

  if (balanceEl) {
    balanceEl.textContent = state.wallet
      ? formatSPCompact(state.wallet.balance)
      : "—";
  }

  if (pill && state.wallet) {
    pill.title = `${state.wallet.balance} OP`;
  }

  // În Shop afișăm numărul complet
  const shopBalanceEl = document.getElementById("shop-balance-value");
  if (shopBalanceEl && state.wallet) {
    shopBalanceEl.textContent = Number(state.wallet.balance).toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO");
  }
}
document.getElementById("wallet-pill").addEventListener("click", () => openShop());

let dailyBonusBusy=false;
function checkDailyBonusAvailable() {
  const card=document.getElementById("daily-bonus-card"),button=document.getElementById("shop-claim-daily-bonus-btn"),status=document.getElementById("market-daily-status");
  const claimed=!!state.wallet&&state.wallet.lastDailyBonusDate===todayISO();
  if(card)card.classList.toggle("hidden",!state.wallet||claimed);
  if(button){button.classList.toggle("hidden",!state.wallet);button.disabled=!state.wallet||claimed||dailyBonusBusy;}
  if(status)status.textContent=claimed?marketText("Revendicat","Claimed"):marketText("Revendică","Claim");
}
function updateMarketEarn(){
 const b=document.getElementById("shop-watch-ad-btn");
 if(!b)return;
 const enabled=state.wallet?.shopSimulationEnabled===true;
 const cooldown=state.wallet?.lastAdWatchAt?Date.now()-Date.parse(state.wallet.lastAdWatchAt)<30*60000:false;
 b.disabled=!enabled||cooldown;
 const label=b.querySelector(".market-earn-cta");if(label) label.textContent=!enabled?marketText("Demo oprit","Demo off"):cooldown?marketText("Mai târziu","Later"):"›";
}
async function claimDailyBonusFromAnyPlace(){
 if(dailyBonusBusy||!state.user||!state.wallet)return;const owner=token;dailyBonusBusy=true;checkDailyBonusAvailable();
 try{const r=await api("POST","/wallet/daily-bonus",{});if(owner!==token||!state.wallet)return;state.wallet.balance=r.balance;state.wallet.lastDailyBonusDate=todayISO();updateWalletPill();showToast(t("toast_daily_bonus_claimed",{n:r.gained}));loadStudyPointsHistory(true);}
 catch(e){if(owner!==token||!state.wallet)return;if(e.status===409||e.data?.balance!==undefined){if(e.data?.balance!==undefined)state.wallet.balance=e.data.balance;state.wallet.lastDailyBonusDate=todayISO();showToast(t("toast_daily_bonus_already"));}else showToast(e.message);updateWalletPill();}
 finally{dailyBonusBusy=false;if(owner===token)checkDailyBonusAvailable();}
}
document.getElementById("claim-daily-bonus-btn").addEventListener("click",claimDailyBonusFromAnyPlace);
document.getElementById("shop-claim-daily-bonus-btn").addEventListener("click",claimDailyBonusFromAnyPlace);
/* ================= SHOP ================= */
/* ================= THEME PREVIEW ================= */
/* ================= PREVIEW COUNTDOWN ================= */

function stopPreviewTimer() {
  if (previewTimer !== null) {
    clearInterval(previewTimer);
    previewTimer = null;
  }

  previewDeadline = 0;
}


function updatePreviewCountdown() {
  if (!previewThemeId || !previewDeadline) {
    stopPreviewTimer();
    return;
  }

  const remainingMs = Math.max(
    0,
    previewDeadline - Date.now()
  );

  const remainingSeconds = Math.ceil(
    remainingMs / 1000
  );

  const timer = document.getElementById(
    "theme-preview-timer"
  );

  const progress = document.getElementById(
    "theme-preview-progress"
  );

  const bar = document.getElementById(
    "theme-preview-bar"
  );

  if (timer) {
    timer.textContent =
      `${String(Math.floor(remainingSeconds/60)).padStart(2,"0")}:${String(remainingSeconds%60).padStart(2, "0")}`;
  }

  if (progress) {
    progress.style.width =
      `${Math.min(100,remainingMs / (themePreviewDuration() * 1000) * 100)}%`;
  }

  if (bar) {
    bar.classList.toggle(
      "preview-warning",
      remainingSeconds <= 10
    );

    bar.classList.toggle(
      "preview-critical",
      remainingSeconds <= 5
    );
  }

  if (remainingMs <= 0) {

    stopPreviewTimer();

    endThemePreview(true);

    showToast(t("shop_preview_expired"));
  }
}


function startPreviewTimer() {
  stopPreviewTimer();

  previewDeadline =
    Date.now() + themePreviewDuration() * 1000;

  previewTimer = setInterval(
    updatePreviewCountdown,
    100
  );

  updatePreviewCountdown();
}


document.addEventListener("visibilitychange", () => {
  if (!document.hidden && previewThemeId) {
    updatePreviewCountdown();
  }
});
function renderThemePreviewBar() {
  const bar = document.getElementById("theme-preview-bar");
  const name = document.getElementById("theme-preview-name");
  const buy = document.getElementById("theme-preview-buy");
  const close = document.getElementById("theme-preview-close");

  if (!bar || !name || !buy || !close) return;

  const item = state.shopCatalog.find(
    (i) => i.id === previewThemeId
  );

  if (!item || !state.user || !state.wallet) {
    bar.classList.add("hidden");
    return;
  }

  const owned = (state.wallet.ownedItems || [])
    .includes(item.id);

  const price = Number(item.price).toLocaleString(
    window.currentLang === "en" ? "en-GB" : "ro-RO"
  );

  name.textContent = getShopItemDisplayName(item);

  if(item.passIncluded){
    const en=window.currentLang==="en",pass=passCosmeticsActive();
    buy.textContent=pass?(en?"Apply · 0 OP":"Aplică · 0 OP"):(en?"View Pass":"Vezi Pass");
    buy.classList.remove("hidden");
  }else{
    buy.textContent=t("shop_preview_buy",{n:price});buy.classList.toggle("hidden",owned);
  }

  buy.disabled = previewPurchaseBusy;
  close.disabled = previewPurchaseBusy;

  bar.classList.remove("hidden");
}


function startThemePreview(itemId) {
  if (!state.user || !state.wallet) return;
  if (previewPurchaseBusy) return;

  const item = state.shopCatalog.find(
    (i) => i.id === itemId && i.type === "theme"
  );

  if (!item) return;

  previewThemeId = item.id;

  applyColorTheme(state.wallet.activeTheme);

  closeModal();
  switchTab("home");

  document.getElementById("swipe-area")
    .scrollTo({ top: 0 });

  renderThemePreviewBar();

startPreviewTimer();

if (gradesChartInstance) {
  renderGradesChart();
}
}


function endThemePreview(force = false) {
  if (previewPurchaseBusy && force !== true) return;

  stopPreviewTimer();

  previewThemeId = null;

  const bar = document.getElementById(
    "theme-preview-bar"
  );

  if (bar) {
    bar.classList.remove(
      "preview-warning",
      "preview-critical"
    );
  }

  applyColorTheme(
    state.wallet?.activeTheme || null
  );

  renderThemePreviewBar();

  if (state.user && gradesChartInstance) {
    renderGradesChart();
  }
}


function buyPreviewTheme() {
  if (!previewThemeId || !state.wallet) return;
  if (previewPurchaseBusy) return;

  if (Date.now() >= previewDeadline) {
    updatePreviewCountdown();
    return;
  }

  const item=state.shopCatalog.find(i=>i.id===previewThemeId);
  if(item?.passIncluded){
    if(passCosmeticsActive())equipShopItem(item.id);
    else{endThemePreview(true);switchTab("math-studio");window.OrbivyxMathStudio?.openPass?.();}
    return;
  }
  openPurchaseDialog(previewThemeId);
}


document.getElementById("theme-preview-close")
  ?.addEventListener("click", endThemePreview);

document.getElementById("theme-preview-buy")
  ?.addEventListener("click", buyPreviewTheme);
function shopPanelVisible(target) {
  return !!state.user && !document.getElementById("modal-overlay").classList.contains("hidden") &&
    !document.getElementById("modal-shop").classList.contains("hidden") &&
    !document.getElementById("shop-panel-" + target).classList.contains("hidden");
}

const SHOP_OFFERS_TTL = 5 * 60 * 1000;
let shopOffersCache = null;
function shopOffersCurrent(cache) {
  return cache && cache === shopOffersCache && cache.token === token && cache.userId === state.user?.id;
}

function shopOffersStatus(kind) {
  if (!shopPanelVisible("packages")) return;
  const en = window.currentLang === "en";
  const status = document.getElementById("shop-offers-status");
  const button = document.getElementById("shop-offers-retry");
  const message = document.getElementById("shop-offers-message");
  status.classList.toggle("hidden", kind === "ready");
  button.classList.toggle("hidden", kind !== "error");
  button.textContent = en ? "Retry" : "Reîncearcă";
  message.textContent = kind === "loading" ? (en ? "Loading available offers…" : "Se încarcă ofertele disponibile…") :
    kind === "error" ? (en ? "Offers unavailable. Please try again." : "Ofertele nu sunt disponibile. Încearcă din nou.") : "";
  for (const id of ["shop-packages-grid", "shop-pro-plans-grid"]) {
    const grid = document.getElementById(id);
    grid.classList.toggle("hidden", kind !== "ready");
    if (kind !== "ready") grid.replaceChildren();
  }
}

function showShopOffers(cache) {
  if (!shopOffersCurrent(cache) || !shopPanelVisible("packages")) return;
  shopOffersStatus("ready");
  renderShopPackages();
  renderProPlans();
}

function loadShopOffers() {
  if (!state.user || !token || !shopPanelVisible("packages")) return Promise.resolve(false);
  if (!shopOffersCurrent(shopOffersCache)) {
    shopOffersCache = { token, userId: state.user.id, loadedAt: 0, pending: null };
  }
  const cache = shopOffersCache;
  if (cache.pending) {
    shopOffersStatus("loading");
    return cache.pending;
  }
  if (cache.loadedAt && Date.now() - cache.loadedAt < SHOP_OFFERS_TTL) {
    showShopOffers(cache);
    return Promise.resolve(true);
  }
  shopOffersStatus("loading");
  cache.pending = (async () => {
    try {
      const [packages, plans] = await Promise.all([
        api("GET", "/wallet/packages"),
        api("GET", "/wallet/pro-plans")
      ]);
      if (!shopOffersCurrent(cache)) return false;
      if (!Array.isArray(packages) || !Array.isArray(plans)) throw new Error("Invalid offers");
      state.spPackages = packages;
      state.proPlans = plans;
      cache.loadedAt = Date.now();
      showShopOffers(cache);
      return true;
    } catch {
      if (shopOffersCurrent(cache)) {
        cache.loadedAt = 0;
        shopOffersStatus("error");
      }
      return false;
    } finally {
      cache.pending = null;
    }
  })();
  return cache.pending;
}

document.getElementById("shop-offers-retry").addEventListener("click", () => loadShopOffers());

function openShop(target) {
  if (!state.user || !state.wallet) return;
  updateWalletPill();
  const selected = ["items","collection","packages"].includes(target)?target:document.querySelector(".shop-tab-btn.active")?.dataset.shopTab || "items";
  openModal("modal-shop");
  checkDailyBonusAvailable();
  updateMarketEarn();
  switchShopTab(selected);
  document.querySelector("#modal-shop .market-close")?.focus?.({preventScroll:true});
}

function switchShopTab(target) {
  const tabs = ["items", "collection", "packages"];

  if (!tabs.includes(target)) return;
  const previous=document.querySelector(".shop-tab-btn.active")?.dataset.shopTab;
  if(previous!==target)document.getElementById("shop-scroll")?.scrollTo?.({top:0});

  document.querySelectorAll(".shop-tab-btn").forEach((btn) => {
    const active = btn.dataset.shopTab === target;

    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  tabs.forEach((tab) => {
    document.getElementById(`shop-panel-${tab}`)
      ?.classList.toggle("hidden", target !== tab);
  });

  disconnectShopArtwork();
  if (target === "items") renderShopItems();
  else if (target === "collection") renderMyCollection();
  else if (target === "packages") {
    checkDailyBonusAvailable();updateMarketEarn();
    loadShopOffers();
    loadStudyPointsHistory();
  }
}

document.querySelectorAll(".shop-tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchShopTab(btn.dataset.shopTab);
  });
});
function getShopItemDisplayName(item) {
  const keys = {
    "theme-sunset": "shop_item_theme_sunset",
    "theme-ocean": "shop_item_theme_ocean",
    "theme-forest": "shop_item_theme_forest",
    "theme-rosegold": "shop_item_theme_rosegold",
    "theme-neon": "shop_item_theme_neon",
    "frame-gold": "shop_item_frame_gold"
  };

  return keys[item.id] ? t(keys[item.id]) : item.name;
}


function getProPlanDisplayName(plan) {
  const keys = {
    "pro-day": "pro_day_name",
    "pro-week": "pro_week_name",
    "pro-month": "pro_month_name"
  };

  return keys[plan.id] ? t(keys[plan.id]) : plan.name;
}
function getShopArtwork(item) {
  const artworks = {
    "theme-original": `
  <ellipse
    cx="60" cy="40" rx="43" ry="15"
    transform="rotate(-27 60 40)"
    stroke="#ee83b8"
    stroke-width="2"
    fill="none"/>

  <ellipse
    cx="60" cy="40" rx="36" ry="19"
    transform="rotate(38 60 40)"
    stroke="#a49aff"
    stroke-width="2"
    fill="none"/>

  <circle cx="60" cy="40" r="11"
    fill="#a49aff"/>

  <circle cx="95" cy="22" r="4"
    fill="#ee83b8"/>
`,

    "theme-sunset": `
      <circle cx="60" cy="33" r="22" fill="#ffdb91"/>
      <path d="M12 48 H108 M23 56 H97 M35 64 H85"
        stroke="#ffe2b5" stroke-width="2"
        stroke-linecap="round"/>
    `,

    "theme-ocean": `
      <path d="M7 32 Q25 15 43 32 T79 32 T115 32
               M7 45 Q25 28 43 45 T79 45 T115 45
               M7 58 Q25 41 43 58 T79 58 T115 58"
        fill="none" stroke="#baf4ff"
        stroke-width="3" stroke-linecap="round"/>
    `,

    "theme-forest": `
      <path d="M60 6 L35 36 H45 L24 61 H96
               L75 36 H85 Z"
        fill="#b9f4b0"/>
      <path d="M60 61 V73"
        stroke="#d7f5ba" stroke-width="5"/>
    `,

    "theme-rosegold": `
      <path d="M60 8 L89 29 L80 60 L60 74
               L40 60 L31 29 Z"
        fill="#ffe2cd" fill-opacity=".4"
        stroke="#ffe6d8" stroke-width="2"/>
      <path d="M31 29 H89 M60 8 V74
               M31 29 L60 74 L89 29"
        stroke="#ffe6d8" fill="none"/>
    `,

    "theme-neon": `
      <path d="M66 5 L30 47 H57 L49 75
               L92 31 H65 Z"
        fill="#a855f7" stroke="#7cfaff"
        stroke-width="2.5"/>
      <circle cx="60" cy="40" r="36"
        stroke="#bc83ff" fill="none"
        stroke-dasharray="4 7"/>
    `,

    "theme-neptune": `
      <circle cx="60" cy="40" r="30"
        fill="#317dcc" stroke="#9bdcff"
        stroke-width="1.5"/>
      <path d="M34 28 Q60 44 86 28
               M31 40 Q60 56 89 40
               M36 53 Q60 67 84 53"
        fill="none" stroke="#9bdcff"
        stroke-width="3" opacity=".45"/>
      <circle cx="60" cy="40" r="35"
        stroke="#54bcff" fill="none" opacity=".3"/>
    `,

    "theme-sakura": `
      <g fill="#ffc1db" stroke="#ffe0ef" stroke-width="1">
        <ellipse cx="60" cy="22" rx="12" ry="19"/>
        <ellipse cx="60" cy="22" rx="12" ry="19"
          transform="rotate(72 60 40)"/>
        <ellipse cx="60" cy="22" rx="12" ry="19"
          transform="rotate(144 60 40)"/>
        <ellipse cx="60" cy="22" rx="12" ry="19"
          transform="rotate(216 60 40)"/>
        <ellipse cx="60" cy="22" rx="12" ry="19"
          transform="rotate(288 60 40)"/>
      </g>
      <circle cx="60" cy="40" r="8" fill="#a34e7c"/>
    `,

    "theme-crimson-orbit": `
      <circle cx="60" cy="40" r="24"
        fill="#af254e" stroke="#ff9aaf"
        stroke-width="2"/>
      <ellipse cx="60" cy="40" rx="45" ry="13"
        transform="rotate(-27 60 40)"
        stroke="#ffbccb" stroke-width="2"
        fill="none"/>
      <circle cx="48" cy="28" r="5"
        fill="#ffbdcd" opacity=".5"/>
    `,

    "theme-aurora": `
      <g class="shop-art-pulse" fill="none"
        stroke-linecap="round">
        <path d="M5 53 Q40 3 115 33"
          stroke="#65ffbb" stroke-width="9"
          opacity=".7"/>
        <path d="M5 64 Q40 14 115 43"
          stroke="#4acbff" stroke-width="5"
          opacity=".7"/>
        <path d="M5 43 Q40 -7 115 23"
          stroke="#c1ffdb" stroke-width="2"/>
      </g>
    `,

    "theme-solar-flare": `
      <circle class="shop-art-spin"
        cx="60" cy="40" r="35"
        stroke="#ffc96a" stroke-width="2"
        stroke-dasharray="4 5" fill="none"/>
      <circle class="shop-art-pulse"
        cx="60" cy="40" r="27"
        fill="#ff9b27" stroke="#ffd88b"
        stroke-width="3"/>
      <circle cx="53" cy="32" r="12"
        fill="#fff1b0" opacity=".4"/>
    `,

    "theme-quantum": `
      <g class="shop-art-spin"
        fill="none" stroke="#6bffa7"
        stroke-width="1.8">
        <ellipse cx="60" cy="40" rx="34" ry="12"/>
        <ellipse cx="60" cy="40" rx="34" ry="12"
          transform="rotate(60 60 40)"/>
        <ellipse cx="60" cy="40" rx="34" ry="12"
          transform="rotate(120 60 40)"/>
      </g>
      <circle cx="60" cy="40" r="6" fill="#d5ffe4"/>
    `,

    "theme-obsidian": `
      <g class="shop-art-pulse">
        <path d="M60 5 L91 23 L96 55
                 L60 75 L24 55 L29 23 Z"
          fill="#515965" stroke="#bec6d0"/>
        <path d="M60 5 L60 40 L29 23 Z" fill="#b5bdc8"/>
        <path d="M60 40 L91 23 L96 55 Z" fill="#242830"/>
        <path d="M60 40 L60 75 L24 55 Z" fill="#30353f"/>
        <path d="M60 40 L96 55 L60 75 Z" fill="#8d95a2"/>
        <path d="M60 5 L60 40 L91 23 Z" fill="#777f8b"/>
      </g>
    `,

    "theme-singularity": `
      <circle class="shop-art-pulse"
        cx="60" cy="40" r="29" fill="#e96b2533"/>
      <circle cx="60" cy="40" r="23"
        fill="#020204" stroke="#ffad5c"
        stroke-width="4"/>
      <ellipse cx="60" cy="40" rx="46" ry="13"
        transform="rotate(-25 60 40)"
        stroke="#ffcf91" stroke-width="2"
        fill="none"/>
      <ellipse cx="60" cy="40" rx="50" ry="16"
        transform="rotate(-25 60 40)"
        stroke="#ed792b" opacity=".4"
        fill="none"/>
    `,

    "theme-genesis": `
      <circle class="shop-art-pulse"
        cx="60" cy="40" r="31" fill="#a992ff33"/>
      <circle cx="60" cy="40" r="24"
        fill="#8d7cdb" stroke="#bcefff"
        stroke-width="2"/>
      <g class="shop-art-spin">
        <ellipse cx="60" cy="40" rx="42" ry="12"
          transform="rotate(-30 60 40)"
          stroke="#bcefff" fill="none"/>
        <ellipse cx="60" cy="40" rx="41" ry="15"
          transform="rotate(40 60 40)"
          stroke="#c5a6ff" fill="none"/>
        <circle cx="97" cy="20" r="4" fill="#dcffff"/>
      </g>
    `,

    "theme-celestial-crown": `
      <circle cx="60" cy="40" r="35"
        stroke="#e5c67a" stroke-width="2"
        fill="#142b20"/>
      <circle class="shop-art-spin"
        cx="60" cy="40" r="30"
        stroke="#d9b872" stroke-dasharray="2 4"
        fill="none"/>
      <g class="shop-art-pulse">
        <path d="M37 27 L48 39 L60 18
                 L72 39 L83 27 L77 59 H43 Z"
          fill="#e5c67a" stroke="#fff1bc"/>
        <path d="M60 37 L65 45 L60 53 L55 45 Z"
          fill="#185a3d" stroke="#fff1bc"/>
        <path d="M43 63 H77"
          stroke="#e5c67a" stroke-width="4"
          stroke-linecap="round"/>
      </g>
    `,

    "theme-cyber-protocol": `
      <g stroke="#00e5ff" fill="none" opacity=".6">
        <path d="M0 10 H22 L38 26
                 M120 70 H98 L82 54
                 M0 70 H22 L38 54
                 M120 10 H98 L82 26"/>
        <circle cx="22" cy="10" r="2" fill="#39ff88"/>
        <circle cx="98" cy="70" r="2" fill="#39ff88"/>
      </g>

      <circle class="shop-art-spin"
        cx="60" cy="40" r="34"
        stroke="#00e5ff" stroke-width="1.6"
        stroke-dasharray="5 4" fill="none"/>

      <circle class="shop-art-spin shop-art-reverse"
        cx="60" cy="40" r="26"
        stroke="#39ff88" stroke-width="2.5"
        stroke-dasharray="30 52" fill="none"/>

      <g class="shop-art-pulse">
        <path d="M60 24 L74 32 V48 L60 56
                 L46 48 V32 Z"
          fill="#00b8cf" stroke="#b6ffff"
          stroke-width="2"/>
        <circle cx="60" cy="40" r="7" fill="#e0ffff"/>
      </g>
    `,

    "frame-gold": `
      <circle cx="60" cy="40" r="33"
        stroke="#e5c67a" stroke-width="5"
        fill="#382b17"/>
      <circle cx="60" cy="31" r="12"
        fill="#e5c67a"/>
      <path d="M37 65 Q37 44 60 44 Q83 44 83 65"
        fill="#e5c67a"/>
    `
  };

  const primary =
    /^#[0-9a-f]{6}$/i.test(item.colors?.primary)
      ? item.colors.primary
      : "#8a8a9a";

  const accent =
    /^#[0-9a-f]{6}$/i.test(item.colors?.accent)
      ? item.colors.accent
      : "#d5d5df";

  return `
    <div class="shop-art"
      data-item="${escapeHtml(item.id)}"
      data-rarity="${escapeHtml(item.rarity || "common")}"
      style="--item-primary:${primary};--item-accent:${accent}">

      <svg class="shop-art-symbol"
        viewBox="0 0 120 80"
        aria-hidden="true">

        ${artworks[item.id] || `
          <circle cx="60" cy="40" r="25"
            fill="currentColor"/>
        `}

      </svg>
    </div>
  `;
}
let restoringOriginalTheme = false;

async function restoreOriginalTheme() {
  if (!state.wallet || restoringOriginalTheme) return;
  if (previewPurchaseBusy) return;

  restoringOriginalTheme = true;

  try {
    const result = await api(
      "POST",
      "/shop/equip",
      { itemId: null }
    );

    state.wallet.activeTheme = result.activeTheme;
    state.wallet.activeFrame = result.activeFrame;

    endThemePreview(true);

    applyAvatarFrame(result.activeFrame);

    renderShopItems();

    showToast(t("shop_collection_restored"));

  } catch (err) {
    showToast(err.message);

  } finally {
    restoringOriginalTheme = false;
  }
}
function renderOwnedCosmetic(item) {
  const isOriginal = item.id === "theme-original";

  const isEquipped = isOriginal
    ? !state.wallet.activeTheme
    : item.type === "theme"
      ? state.wallet.activeTheme === item.id
      : state.wallet.activeFrame === item.id;

  const id = escapeHtml(item.id);
  const rarity = escapeHtml(item.rarity || "common");

  const name = isOriginal
    ? t("shop_collection_original")
    : getShopItemDisplayName(item);

  const status = isEquipped
    ? t("shop_equipped_btn")
    : isOriginal
      ? t("shop_collection_free")
      : t("shop_owned_btn");

  const canUnequip =
    item.type === "frame" && isEquipped;

  const buttonLabel = canUnequip
    ? t("shop_unequip_btn")
    : isEquipped
      ? t("shop_equipped_btn")
      : t("shop_equip_btn");

  return `
    <article
      class="shop-item-card shop-collection-card my-cosmetic-card
        ${isEquipped ? "is-equipped" : ""}"
      data-rarity="${rarity}">

      ${getShopArtwork(item)}

      <div class="shop-collection-info">

        <div class="shop-collection-rarity">
          ${isOriginal
            ? "ORIGINAL"
            : rarity}
        </div>

        <div class="shop-item-name">
          ${escapeHtml(name)}
        </div>

        <div class="my-cosmetic-status
          ${isEquipped ? "active" : ""}">

          ${escapeHtml(status)}

        </div>

      </div>

      <button
        type="button"
        class="btn btn-secondary shop-item-btn"
        data-collection-equip="${id}"
        ${isEquipped && !canUnequip ? "disabled" : ""}>

        ${escapeHtml(buttonLabel)}

      </button>

    </article>
  `;
}
/* ============================================================
   SHOP — ANIMATION PERFORMANCE
   ============================================================ */

let shopArtworkObserver = null;

function disconnectShopArtwork() {
  if (shopArtworkObserver) {
    shopArtworkObserver.disconnect();
    shopArtworkObserver = null;
  }
}

function observeShopArtwork() {
  if (!("IntersectionObserver" in window)) return;

  disconnectShopArtwork();
  if (!shopPanelVisible("items") && !shopPanelVisible("collection")) return;

  document.documentElement.classList.add(
    "shop-animation-optimization"
  );

  shopArtworkObserver = new IntersectionObserver(
    (entries) => {

      entries.forEach(entry => {
        entry.target.classList.toggle(
          "artwork-visible",
          entry.isIntersecting &&
          entry.intersectionRatio >= 0.15
        );
      });

    },
    {
      root: null,
      threshold: [0, 0.15]
    }
  );

  document.querySelectorAll(
    "#modal-shop .shop-panel:not(.hidden) .shop-art"
  ).forEach(artwork => {

    artwork.classList.remove("artwork-visible");

    shopArtworkObserver.observe(artwork);

  });
}
function passCosmeticsActive(){return !!window.OrbivyxCourseCustomization?.active?.(state.wallet);}
const MARKET_RARITIES=["mythic","legendary","epic","rare","common"];
let marketFilter="all",marketSearch="";
const marketText=(ro,en)=>window.currentLang==="en"?en:ro;
function openPassFromMarket(){closeModal();switchTab("math-studio");window.OrbivyxMathStudio?.openPass?.();}
function marketArtwork(item){
 if(item.passIncluded){
  const files={"theme-pass-aurora":"aurora","theme-pass-solstice":"solstice","theme-pass-lucid":"lucid","theme-pass-aqua":"aqua"},name=files[item.id];
  if(name)return `<div class="shop-art market-mythic-art" data-rarity="mythic" data-item="${escapeHtml(item.id)}" aria-hidden="true"><img src="icons/mythic-${name}.svg?v=market-35.2.1" alt="" loading="lazy"><span class="market-ruby-badge">♦ MYTHIC</span></div>`;
 }
 return getShopArtwork(item);
}
function marketCard(item){
 const pass=passCosmeticsActive(),owned=(state.wallet.ownedItems||[]).includes(item.id),included=!!item.passIncluded;
 const equipped=(item.type==="theme"&&state.wallet.activeTheme===item.id)||(item.type==="frame"&&state.wallet.activeFrame===item.id);
 const id=escapeHtml(item.id),rarity=MARKET_RARITIES.includes(item.rarity)?item.rarity:"common";
 const active=equipped&&(!included||pass),canEquip=included?pass:owned;
 const cost=included?marketText("Inclus în Pass / Pro","Included with Pass / Pro"):owned?marketText("Deținut","Owned"):Number(item.price).toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO")+" OP";
 let action;
 if(active&&item.type!=="frame")action=`<button type="button" class="btn shop-item-btn equipped" disabled>${t("shop_equipped_btn")}</button>`;
 else if(canEquip)action=`<button type="button" class="btn btn-primary shop-item-btn" data-equip="${id}">${active?t("shop_unequip_btn"):t("shop_equip_btn")}</button>`;
 else if(included)action=`<button type="button" class="btn btn-primary shop-item-btn" data-pass-open>${marketText("Vezi Pass","View Pass")}</button>`;
 else action=`<button type="button" class="btn btn-secondary shop-item-btn" data-buy="${id}">${t("shop_buy_btn")}</button>`;
 const preview=item.type==="theme"?`<button type="button" class="btn btn-secondary shop-preview-btn" data-preview="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>${included?marketText("Încearcă · 60s","Preview · 60s"):t("shop_preview_btn")}</button>`:"";
 return `<article class="shop-item-card shop-collection-card market-item-card" data-rarity="${rarity}">${marketArtwork(item)}<div class="shop-collection-info market-card-copy"><div class="shop-item-name">${escapeHtml(getShopItemDisplayName(item))}</div><div class="market-card-cost ${included?"market-included":""}">${escapeHtml(cost)}</div>${included?`<small class="market-card-edition">${escapeHtml((window.currentLang==="en"?item.edition?.en:item.edition?.ro)||"MYTHIC")}</small>`:""}</div><div class="shop-collection-actions">${preview}${action}</div></article>`;
}
function marketRaritySection(rarity,items){
 if(!items.length)return "";
 const title=rarity.toUpperCase();
 return `<section class="shop-rarity-section market-rarity-section" data-rarity="${rarity}"><div class="shop-rarity-header market-rarity-header"><span class="shop-rarity-dot" aria-hidden="true"></span><h4 class="shop-rarity-title">${title}</h4><span class="shop-rarity-line"></span><span class="shop-rarity-count">${items.length}</span></div>${rarity==="mythic"?`<p class="market-rarity-caption">${marketText("Universuri animate · incluse cât timp Pass sau Pro este activ.","Animated worlds · included while Pass or Pro is active.")}</p>`:""}<div class="shop-rarity-grid market-rarity-grid" aria-label="${title}">${items.map(marketCard).join("")}</div></section>`;
}
function renderPassThemes(){return marketRaritySection("mythic",state.shopCatalog.filter(i=>i.type==="theme"&&i.passIncluded));}
function bindPassThemes(container){
 container.querySelectorAll("[data-pass-open]").forEach(b=>b.onclick=openPassFromMarket);
 container.querySelectorAll("[data-preview]").forEach(b=>b.onclick=()=>startThemePreview(b.dataset.preview));
 container.querySelectorAll("[data-equip]").forEach(b=>b.onclick=()=>equipShopItem(b.dataset.equip));
 container.querySelectorAll("[data-buy]").forEach(b=>b.onclick=()=>purchaseShopItem(b.dataset.buy));
}
function renderMyCollection() {
  const progress = document.getElementById(
    "shop-collection-progress"
  );

  const themesGrid = document.getElementById(
    "shop-collection-themes"
  );

  const framesGrid = document.getElementById(
    "shop-collection-frames"
  );

  if (
    !state.wallet ||
    !progress ||
    !themesGrid ||
    !framesGrid
  ) return;

  const rarityOrder = [
    "legendary",
    "epic",
    "rare",
    "common"
  ];

  const ownedIds = new Set(
    state.wallet.ownedItems || []
  );

  const allThemes = state.shopCatalog.filter(
    item => item.type === "theme" && !item.passIncluded
  );

  const ownedThemes = allThemes.filter(
    item => ownedIds.has(item.id)
  );

  const ownedFrames = state.shopCatalog.filter(
    item =>
      item.type === "frame" &&
      ownedIds.has(item.id)
  );

  const total = allThemes.length;
  const unlocked = ownedThemes.length;

  const percentage = total
    ? Math.round(unlocked / total * 100)
    : 0;

  const originalTheme = {
    id: "theme-original",
    type: "theme",
    name: "Orbivyx Original",
    rarity: "common",
    price: 0,
    colors: {
      primary: "#6c5ce7",
      accent: "#ee83b8"
    }
  };

  /* Progres general */

  progress.innerHTML = `
    <div class="collection-progress-card">

      <div class="collection-progress-kicker">
        ${t("shop_collection_progress")}
      </div>

      <div class="collection-progress-top">

        <strong class="collection-progress-total">
          ${unlocked}
          <span>/ ${total}</span>
        </strong>

        <span class="collection-progress-percent">
          ${percentage}%
        </span>

      </div>

      <div class="collection-progress-track"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="${percentage}"
        aria-label="${t("shop_collection_progress")}">

        <div class="collection-progress-fill"
          style="width:${percentage}%">
        </div>

      </div>

      <p class="collection-progress-description">

        ${t("shop_collection_unlocked", {
          n: unlocked,
          total: total
        })}

      </p>

      <div class="collection-rarity-progress">

        ${rarityOrder.map(rarity => {

          const rarityThemes = allThemes.filter(
            item => item.rarity === rarity
          );

          const rarityOwned = rarityThemes.filter(
            item => ownedIds.has(item.id)
          ).length;

          const rarityTotal = rarityThemes.length;

          const pct = rarityTotal
            ? rarityOwned / rarityTotal * 100
            : 0;

          return `
            <div class="collection-rarity-row"
              data-rarity="${rarity}">

              <span class="collection-rarity-name">
                ${rarity}
              </span>

              <div class="collection-rarity-track">
                <div class="collection-rarity-fill"
                  style="width:${pct}%">
                </div>
              </div>

              <span class="collection-rarity-value">
                ${rarityOwned}/${rarityTotal}
              </span>

            </div>
          `;

        }).join("")}

      </div>

    </div>
  `;

  /* Temele deținute, cu cea activă prima */

  const sortedThemes = [...ownedThemes].sort(
    (a, b) => {

      const aActive =
        a.id === state.wallet.activeTheme;

      const bActive =
        b.id === state.wallet.activeTheme;

      if (aActive !== bActive) {
        return Number(bActive) - Number(aActive);
      }

      return rarityOrder.indexOf(a.rarity)
        - rarityOrder.indexOf(b.rarity)
        || b.price - a.price;
    }
  );

  themesGrid.innerHTML = `
    ${renderPassThemes()}
    <div class="collection-section-heading">

      <h4>${t("shop_collection_themes")}</h4>

      <span>${unlocked}</span>

    </div>

    <div class="shop-rarity-grid my-collection-grid">

      ${renderOwnedCosmetic(originalTheme)}

      ${sortedThemes.map(renderOwnedCosmetic).join("")}

    </div>

    ${
      unlocked === 0
        ? `
          <div class="collection-empty">

            <p>${t("shop_collection_no_themes")}</p>

            <button type="button"
              class="btn btn-secondary"
              data-collection-explore>

              ${t("shop_collection_explore")}

            </button>

          </div>
        `
        : ""
    }
  `;

  /* Cadrele de avatar */

  framesGrid.innerHTML = `
    <div class="collection-section-heading">

      <h4>${t("shop_collection_frames")}</h4>

      <span>${ownedFrames.length}</span>

    </div>

    ${
      ownedFrames.length
        ? `
          <div class="shop-rarity-grid my-collection-grid">

            ${ownedFrames.map(renderOwnedCosmetic).join("")}

          </div>
        `
        : `
          <div class="collection-empty">

            ${t("shop_collection_no_frames")}

          </div>
        `
    }
  `;

  /* Echiparea cosmeticelor */

  document.querySelectorAll(
    "#shop-panel-collection [data-collection-equip]"
  ).forEach(btn => {

    btn.addEventListener("click", () => {

      const id = btn.dataset.collectionEquip;

      if (id === "theme-original") {
        restoreOriginalTheme();
      } else {
        equipShopItem(id);
      }

    });

  });

bindPassThemes(themesGrid);
themesGrid.querySelector("[data-collection-explore]")
  ?.addEventListener("click", () => {
    switchShopTab("items");
  });

observeShopArtwork();
}
function renderShopItems() {
  if (shopPanelVisible("collection")) {renderMyCollection();return;}
  if (!shopPanelVisible("items")) return;
  const grid=document.getElementById("shop-items-grid");if(!grid||!state.wallet)return;
  const query=marketSearch.trim().toLocaleLowerCase();
  const items=state.shopCatalog.filter(i=>(marketFilter==="all"||i.type===marketFilter)&&(!query||[i.name,getShopItemDisplayName(i),i.rarity,i.edition?.ro,i.edition?.en].some(x=>String(x||"").toLocaleLowerCase().includes(query))));
  grid.innerHTML=MARKET_RARITIES.map(r=>marketRaritySection(r,items.filter(i=>(i.rarity||"common")===r).sort((a,b)=>a.price-b.price))).join("")||`<div class="empty-state">${marketText("Nicio potrivire.","No matches.")}</div>`;
  bindPassThemes(grid);observeShopArtwork();
}
document.getElementById("market-search")?.addEventListener("input",e=>{marketSearch=e.target.value;renderShopItems();});
document.querySelectorAll("[data-market-filter]").forEach(b=>b.addEventListener("click",()=>{
 marketFilter=b.dataset.marketFilter;
 document.querySelectorAll("[data-market-filter]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
 renderShopItems();
}));
document.getElementById("market-pass-banner")?.addEventListener("click",openPassFromMarket);
document.getElementById("market-pass-wallet")?.addEventListener("click",openPassFromMarket);
document.getElementById("market-wallet-button")?.addEventListener("click",()=>switchShopTab("packages"));
document.getElementById("modal-shop")?.addEventListener("keydown",event=>{
 if(document.querySelector("dialog[open]"))return;
 if(event.key==="Escape"){event.preventDefault();closeModal();document.getElementById("wallet-pill")?.focus?.({preventScroll:true});return;}
 if(event.key!=="Tab")return;
 const items=[...event.currentTarget.querySelectorAll("button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]")].filter(x=>x.getClientRects().length);
 if(!items.length)return;const first=items[0],last=items.at(-1),active=document.activeElement;
 if(event.shiftKey&&active===first){event.preventDefault();last.focus();}
 else if(!event.shiftKey&&active===last){event.preventDefault();first.focus();}
});
/* ============================================================
   SHOP — COSMETIC DESCRIPTIONS
   ============================================================ */

function getShopItemDescription(item) {

  const descriptions = {

    "theme-sunset": [
      "Culori calde, inspirate de ultimele raze ale apusului.",
      "Warm colors inspired by the final rays of sunset."
    ],

    "theme-ocean": [
      "Nuanțe de albastru și turcoaz pentru o experiență relaxantă.",
      "Blue and turquoise tones for a relaxing experience."
    ],

    "theme-forest": [
      "O atmosferă naturală, cu nuanțe proaspete de verde.",
      "A natural atmosphere with fresh shades of green."
    ],

    "theme-rosegold": [
      "Eleganță discretă, cu reflexii aurii și roz.",
      "Subtle elegance with gold and rose tones."
    ],

    "theme-neon": [
      "Contraste electrice, violet intens și accente neon.",
      "Electric contrasts, intense purple and neon accents."
    ],

    "theme-neptune": [
      "Explorează profunzimile albastre ale unei planete îndepărtate.",
      "Explore the blue depths of a distant planet."
    ],

    "theme-sakura": [
      "O atmosferă delicată, inspirată de florile de cireș.",
      "A delicate atmosphere inspired by cherry blossoms."
    ],

    "theme-crimson-orbit": [
      "O orbită cosmică în nuanțe intense de roșu.",
      "A cosmic orbit in intense shades of red."
    ],

    "theme-aurora": [
      "Lumini polare animate și nuanțe de smarald.",
      "Animated northern lights and emerald tones."
    ],

    "theme-solar-flare": [
      "Energia Soarelui, cu pulsații și efecte luminoase.",
      "The energy of the Sun with pulses and glowing effects."
    ],

    "theme-quantum": [
      "Geometrie digitală și orbite atomice animate.",
      "Digital geometry and animated atomic orbits."
    ],

    "theme-obsidian": [
      "Suprafețe metalice, cristale întunecate și reflexii argintii.",
      "Metallic surfaces, dark crystals and silver reflections."
    ],

    "theme-singularity": [
      "O gaură neagră animată, un disc de acreție și stele căzătoare.",
      "An animated black hole, accretion disk and shooting stars."
    ],

    "theme-genesis": [
      "Nebuloase, orbite planetare și un câmp de stele animate.",
      "Nebulae, planetary orbits and an animated starfield."
    ],

    "theme-celestial-crown": [
      "Prestigiu cosmic, ornamente aurii și particule regale.",
      "Cosmic prestige, golden ornaments and royal particles."
    ],

    "theme-cyber-protocol": [
      "Interfață holografică, circuite animate și un reactor digital.",
      "A holographic interface, animated circuits and a digital reactor."
    ],

    "frame-gold": [
      "Un cadru auriu elegant pentru avatarul tău.",
      "An elegant golden frame for your avatar."
    ]

  };

  const description = descriptions[item.id];

  if (!description) return "";

  return description[
    window.currentLang === "en" ? 1 : 0
  ];
}
/* ============================================================
   SHOP — PURCHASE DIALOG
   ============================================================ */

let purchaseDialogItemId = null;
let shopPurchaseBusy = false;
let purchaseDialogPhase = "confirm";


function formatShopPoints(value) {
  return Number(value).toLocaleString(
    window.currentLang === "en"
      ? "en-GB"
      : "ro-RO"
  );
}


function getPurchaseDialog() {

  let dialog = document.getElementById(
    "shop-purchase-dialog"
  );

  if (dialog) return dialog;

  dialog = document.createElement("dialog");

  dialog.id = "shop-purchase-dialog";
  dialog.className = "shop-purchase-dialog";

  dialog.setAttribute(
    "aria-labelledby",
    "purchase-dialog-title"
  );

  document.body.appendChild(dialog);

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();

    if (!shopPurchaseBusy) {
      closePurchaseDialog();
    }
  });

  dialog.addEventListener("click", (event) => {
    if (
      event.target === dialog &&
      !shopPurchaseBusy
    ) {
      closePurchaseDialog();
    }
  });

  return dialog;
}


function openPurchaseDialog(itemId) {

  if (!state.user || !state.wallet) return;
  if (shopPurchaseBusy) return;

  const item = state.shopCatalog.find(
    i => i.id === itemId
  );

  if (!item||item.passIncluded) return;

  if ((state.wallet.ownedItems || []).includes(item.id)) {
    showToast(t("shop_purchase_already_owned"));
    return;
  }

  purchaseDialogItemId = item.id;
  purchaseDialogPhase = "confirm";

  renderPurchaseDialog();

  const dialog = getPurchaseDialog();

  if (!dialog.open) {
    dialog.showModal();
  }
}


function closePurchaseDialog() {

  if (shopPurchaseBusy) return;

  const dialog = document.getElementById(
    "shop-purchase-dialog"
  );

  if (dialog?.open) {
    dialog.close();
  }

  if (dialog) {
    dialog.innerHTML = "";
  }

  purchaseDialogItemId = null;
  purchaseDialogPhase = "confirm";
}


function renderPurchaseDialog() {

  const dialog = getPurchaseDialog();

  const item = state.shopCatalog.find(
    i => i.id === purchaseDialogItemId
  );

  if (!item || !state.wallet) return;

  const balance = Number(state.wallet.balance);
  const price = Number(item.price);

  const enough = balance >= price;
  const remaining = balance - price;

  const owned = (state.wallet.ownedItems || [])
    .includes(item.id);

  const rarity = [
    "common",
    "rare",
    "epic",
    "legendary"
  ].includes(item.rarity)
    ? item.rarity
    : "common";

  const name = escapeHtml(
    getShopItemDisplayName(item)
  );

  dialog.dataset.rarity = rarity;
  dialog.dataset.phase = purchaseDialogPhase;

  /* ================= SUCCESS ================= */

  if (purchaseDialogPhase === "success") {

    const particleCount = {
      common: 0,
      rare: 6,
      epic: 14,
      legendary: 24
    }[rarity];

    const particles = Array.from(
      { length: particleCount },

      (_, i) => `
        <span class="purchase-unlock-particle"

          style="
            --particle-x:${5 + Math.random() * 90}%;
            --particle-y:${5 + Math.random() * 80}%;
            --particle-delay:${-Math.random() * 4}s;
            --particle-duration:${2 + Math.random() * 3}s;
            --particle-size:${7 + Math.random() * 12}px;
          ">

          ${i % 3 === 0 ? "✦" : "✧"}

        </span>
      `
    ).join("");

    dialog.innerHTML = `
      <div class="purchase-dialog-content purchase-success">

        <div class="purchase-particles"
          aria-hidden="true">

          ${particles}

        </div>

        <div class="purchase-unlock-kicker">
          ${rarity.toUpperCase()} UNLOCKED
        </div>

        <div class="purchase-unlock-art">

          <div class="purchase-unlock-ring"></div>
          <div class="purchase-unlock-ring second"></div>

          ${getShopArtwork(item)}

        </div>

        <h2 id="purchase-dialog-title">
          ${name}
        </h2>

        <p class="purchase-success-description">
          ${t("shop_purchase_success")}
        </p>

        <div class="purchase-success-balance">

          <span>
            ${t("shop_purchase_current_balance")}
          </span>

          <strong>
            ${formatShopPoints(balance)} OP
          </strong>

        </div>

        <div class="purchase-dialog-actions">

          <button type="button"
            id="purchase-equip-now"
            class="btn btn-primary">

            ${t("shop_purchase_equip_now")}

          </button>

          <button type="button"
            id="purchase-continue"
            class="btn btn-secondary">

            ${t("shop_purchase_continue")}

          </button>

        </div>

      </div>
    `;

    dialog.querySelector("#purchase-continue")
      .addEventListener("click", () => {
        closePurchaseDialog();
        openShop();
      });

    dialog.querySelector("#purchase-equip-now")
      .addEventListener("click", async () => {

        if (shopPurchaseBusy) return;

        const equipButton = dialog.querySelector(
          "#purchase-equip-now"
        );

        const continueButton = dialog.querySelector(
          "#purchase-continue"
        );

        shopPurchaseBusy = true;

        equipButton.disabled = true;
        continueButton.disabled = true;

        try {

          await equipShopItem(item.id);

          const equipped = item.type === "theme"
            ? state.wallet?.activeTheme === item.id
            : state.wallet?.activeFrame === item.id;

          if (equipped) {

            shopPurchaseBusy = false;

            closePurchaseDialog();
            closeModal();

            switchTab("home");
          }

        } finally {

          shopPurchaseBusy = false;

          equipButton.disabled = false;
          continueButton.disabled = false;

        }

      });

    return;
  }

  /* ================= CONFIRMATION ================= */

  dialog.innerHTML = `
    <div class="purchase-dialog-content">

      <div class="purchase-dialog-header">

        <strong id="purchase-dialog-title">
          ${t("shop_purchase_title")}
        </strong>

        <button type="button"
          class="purchase-dialog-close"
          id="purchase-dialog-close"
          aria-label="${t("modal_close")}">

          ×

        </button>

      </div>

      <div class="purchase-dialog-art">
        ${getShopArtwork(item)}
      </div>

      <div class="purchase-item-heading">

        <span class="purchase-item-rarity">
          ${rarity.toUpperCase()}
        </span>

        <h2>${name}</h2>

        <p>
          ${escapeHtml(getShopItemDescription(item))}
        </p>

      </div>

      <div class="purchase-financial-summary">

        <div class="purchase-summary-row">

          <span>
            ${t("shop_purchase_current_balance")}
          </span>

          <strong>
            ${formatShopPoints(balance)} OP
          </strong>

        </div>

        <div class="purchase-summary-row">

          <span>
            ${t("shop_purchase_price")}
          </span>

          <strong class="purchase-price">
            −${formatShopPoints(price)} OP
          </strong>

        </div>

        <div class="purchase-summary-row purchase-total">

          <span>
            ${t(
              enough
                ? "shop_purchase_remaining"
                : "shop_purchase_missing"
            )}
          </span>

          <strong class="${enough
            ? "purchase-positive"
            : "purchase-negative"}">

            ${formatShopPoints(Math.abs(remaining))} OP

          </strong>

        </div>

      </div>

      <div class="purchase-info-note">

        <span aria-hidden="true">
          ${enough ? "✓" : "!"}
        </span>

        <span>
          ${t(
            enough
              ? "shop_purchase_permanent"
              : "shop_purchase_insufficient"
          )}
        </span>

      </div>

      <div id="purchase-dialog-error"
        class="purchase-dialog-error hidden"
        role="alert">
      </div>

      <div class="purchase-dialog-actions">

        <button type="button"
          id="purchase-confirm-btn"
          class="btn btn-primary"
          ${!enough || owned || shopPurchaseBusy
            ? "disabled"
            : ""}>

          ${owned
            ? t("shop_owned_btn")
            : enough
              ? t("shop_purchase_unlock", {
                  n: formatShopPoints(price)
                })
              : t("shop_purchase_insufficient_short")
          }

        </button>

        <button type="button"
          id="purchase-cancel-btn"
          class="btn btn-secondary">

          ${t("modal_cancel")}

        </button>

      </div>

    </div>
  `;

  dialog.querySelector("#purchase-dialog-close")
    .addEventListener("click", closePurchaseDialog);

  dialog.querySelector("#purchase-cancel-btn")
    .addEventListener("click", closePurchaseDialog);

  dialog.querySelector("#purchase-confirm-btn")
    .addEventListener("click", confirmShopPurchase);
}
function purchaseShopItem(itemId) {
  openPurchaseDialog(itemId);
}


async function confirmShopPurchase() {

  if (shopPurchaseBusy) return;
  if (!state.user || !state.wallet) return;
  if (purchaseDialogPhase !== "confirm") return;

  const item = state.shopCatalog.find(
    i => i.id === purchaseDialogItemId
  );

  if (!item||item.passIncluded) return;

  const dialog = getPurchaseDialog();

  if (!dialog.open) return;

  if ((state.wallet.ownedItems || []).includes(item.id)) {
    renderPurchaseDialog();
    return;
  }

  if (Number(state.wallet.balance) < Number(item.price)) {
    renderPurchaseDialog();
    return;
  }

  const confirmButton = dialog.querySelector(
    "#purchase-confirm-btn"
  );

  const cancelButton = dialog.querySelector(
    "#purchase-cancel-btn"
  );

  const closeButton = dialog.querySelector(
    "#purchase-dialog-close"
  );

  const currentToken = token;

  shopPurchaseBusy = true;

  confirmButton.disabled = true;
  cancelButton.disabled = true;
  closeButton.disabled = true;

  confirmButton.textContent =
    t("shop_purchase_processing");

  try {

    const result = await api(
      "POST",
      "/shop/purchase",
      { itemId: item.id }
    );

    if (token !== currentToken || !state.wallet) {
      return;
    }

    state.wallet.balance = result.balance;

    if (!Array.isArray(state.wallet.ownedItems)) {
      state.wallet.ownedItems = [];
    }

    if (!state.wallet.ownedItems.includes(item.id)) {
      state.wallet.ownedItems.push(item.id);
    }

    /* Achiziția a fost confirmată de server */

    if (previewThemeId) {
      endThemePreview(true);
    }

    updateWalletPill();
    renderShopItems();
    renderThemePreviewBar();
    loadStudyPointsHistory();

    purchaseDialogPhase = "success";

    renderPurchaseDialog();

  } catch (err) {

    if (token !== currentToken || !state.wallet) {
      return;
    }

    const errorBox = dialog.querySelector(
      "#purchase-dialog-error"
    );

    if (errorBox) {

      errorBox.textContent =
        err.data?.needed !== undefined
          ? t("toast_insufficient_funds", {
              n: err.data.needed
            })
          : err.message;

      errorBox.classList.remove("hidden");
    }

    confirmButton.textContent = t(
      "shop_purchase_unlock",
      { n: formatShopPoints(item.price) }
    );

  } finally {

    shopPurchaseBusy = false;

    confirmButton.disabled = false;
    cancelButton.disabled = false;
    closeButton.disabled = false;

  }
}

async function equipShopItem(itemId) {
  const owner=token,ownerId=state.user?.id;if(!ownerId||!state.wallet)return;
  try {
    const result = await api("POST", "/shop/equip", { itemId });
    if(owner!==token||state.user?.id!==ownerId||!state.wallet)return;
    state.wallet.activeTheme = result.activeTheme;
state.wallet.activeFrame = result.activeFrame;

const equippedItem = state.shopCatalog.find(
  (i) => i.id === itemId
);

if (equippedItem?.type === "theme") {
  previewThemeId = null;
  stopPreviewTimer();
}

applyColorTheme(result.activeTheme);
renderThemePreviewBar();
    applyAvatarFrame(result.activeFrame);
    renderShopItems();
    const item = state.shopCatalog.find((i) => i.id === itemId);
    if (item) showToast(t("toast_item_equipped", { name: item.name }));
  } catch (err) {
    showToast(err.message);
  }
}

function formatMarketRon(bani){return (bani/100).toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO",{minimumFractionDigits:2,maximumFractionDigits:2})+(window.currentLang==="en"?" RON":" lei");}
function renderShopPackages() {
  const grid=document.getElementById("shop-packages-grid");if(!grid)return;
  const packages=state.spPackages||[],base=packages[0];
  grid.innerHTML=packages.map(pkg=>{
    if(!Number.isSafeInteger(pkg.sp)||!Number.isSafeInteger(pkg.priceBani)||pkg.priceBani<=0)return "";
    const extra=base?.priceBani?Math.round((pkg.sp/pkg.priceBani/(base.sp/base.priceBani)-1)*100):0;
    const label=({starter:marketText("Start","Starter"),popular:marketText("Recomandat","Recommended"),boost:"Boost",value:marketText("Cel mai bun raport","Best value")})[pkg.tier]||"Orbit Points";
    const canBuy=pkg.simulationEnabled===true;
    return `<article class="market-pack-card ${pkg.tier==="value"?"market-pack-value":""}" data-tier="${escapeHtml(pkg.tier)}"><div class="market-pack-label">${escapeHtml(label)}</div><div class="market-pack-visual" aria-hidden="true"><span>◉</span><i></i><b></b></div><div class="market-pack-count"><strong>${pkg.sp.toLocaleString(window.currentLang==="en"?"en-GB":"ro-RO")}</strong><small>OP</small></div><div class="market-pack-price">${formatMarketRon(pkg.priceBani)}</div><small class="market-pack-rate">${extra>0?marketText("+"+extra+"% OP/leu vs. Start","+"+extra+"% OP/RON vs. Starter"):marketText("Pachet de bază","Base pack")}</small><button type="button" class="btn btn-primary" data-redeem="${escapeHtml(pkg.id)}" ${canBuy?"":"disabled"}>${canBuy?marketText("Simulează","Simulate"):marketText("Indisponibil","Unavailable")}</button></article>`;
  }).join("")||`<div class="empty-state">${marketText("Pachete indisponibile.","No packages available.")}</div>`;
  grid.querySelectorAll("[data-redeem]").forEach(btn=>btn.onclick=()=>window.OrbivyxMarketPurchase?.open?.(btn.dataset.redeem));
  updateMarketEarn();
}
function renderProPlans() {
  if(state.user?.id&&!marketProPending)marketProPending=readMarketPro(state.user.id);
  const grid = document.getElementById("shop-pro-plans-grid");

  if (!grid) return;

  if (!state.proPlans || state.proPlans.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        ${t("shop_no_pro_plans")}
      </div>
    `;
    return;
  }

  grid.innerHTML = state.proPlans
    .map((plan) => {
      return `
        <div class="shop-package-card shop-pro-card">
          <div class="shop-package-sp">
           ${getProPlanDisplayName(plan)}
          </div>

          <div class="shop-package-price">
            ${plan.price} OP
          </div>

          <button
            class="btn btn-primary shop-item-btn"
            data-activate-pro="${escapeHtml(plan.id)}"
            ${marketProBusy?"disabled":""}
          >
           ${marketProPending?.userId===state.user?.id&&marketProPending?.planId===plan.id?marketText("Reîncearcă","Retry"):t("shop_activate_pro_btn")}
          </button>
        </div>
      `;
    })
    .join("");

  grid.querySelectorAll("[data-activate-pro]").forEach((button) => {
    button.addEventListener("click", () => {
      activateProPlan(button.dataset.activatePro);
    });
  });
}
let marketProBusy=false,marketProPending=null;
function marketRequestId(){return typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");}
function readMarketPro(userId){try{const p=JSON.parse(sessionStorage.getItem("orbivyx.pro.pending.v1:"+encodeURIComponent(userId)));return p?.userId===userId&&typeof p.planId==="string"&&/^[A-Za-z0-9-]{16,80}$/.test(p.requestId)?p:null;}catch{return null;}}
function writeMarketPro(userId,p){try{const k="orbivyx.pro.pending.v1:"+encodeURIComponent(userId);if(p)sessionStorage.setItem(k,JSON.stringify(p));else sessionStorage.removeItem(k);}catch{}}
async function activateProPlan(planId) {
  const plan=state.proPlans.find(p=>p.id===planId),owner=token,userId=state.user?.id;
  if(!plan||!userId||marketProBusy)return;
  if(marketProPending&&marketProPending.userId!==userId)marketProPending=null;
  marketProPending=marketProPending||readMarketPro(userId);
  if(marketProPending&&marketProPending.planId!==planId){showToast(marketText("Verifică mai întâi activarea Pro anterioară.","Resolve the previous Pro activation first."));return;}
  if(!marketProPending&&!confirm(marketText("Activezi "+getProPlanDisplayName(plan)+" pentru "+plan.price+" OP?","Activate "+getProPlanDisplayName(plan)+" for "+plan.price+" OP?")))return;
  marketProPending=marketProPending||{planId,requestId:marketRequestId(),userId};writeMarketPro(userId,marketProPending);
  marketProBusy=true;renderProPlans();
  try {
    const result = await api("POST","/wallet/activate-pro",{planId,requestId:marketProPending.requestId});
    if(owner!==token||state.user?.id!==userId||!state.wallet)return;
    state.wallet.balance=result.balance;state.wallet.isPro=result.isPro;state.wallet.proExpiresAt=result.proExpiresAt;
    marketProPending=null;writeMarketPro(userId,null);applyColorTheme(state.wallet.activeTheme);window.OrbivyxPolish?.refresh?.();
    updateWalletPill();renderProPlans();loadStudyPointsHistory(true);
    showToast(result.isPro?marketText("Pro activ până la ","Pro active until ")+new Date(result.proExpiresAt).toLocaleDateString():marketText("Activarea anterioară a fost confirmată.","Previous activation was confirmed."));
  }catch(err){
    if(owner!==token)return;
    if([400,401,402,403,409].includes(err.status)){marketProPending=null;writeMarketPro(userId,null);}
    showToast(err.data?.needed!==undefined?marketText("Îți mai trebuie "+err.data.needed+" OP.","You need "+err.data.needed+" more OP."):marketProPending?marketText("Activare neconfirmată. Reîncearcă același plan.","Activation unconfirmed. Retry the same plan."):err.message);
  }finally{marketProBusy=false;if(owner===token)renderProPlans();}
}

/* ================= AD WATCH SIMULATION ================= */
let marketAdTimer=null,marketAdBusy=false;
document.getElementById("shop-watch-ad-btn").addEventListener("click",()=>{
 if(state.wallet?.shopSimulationEnabled!==true||marketAdBusy)return;
 openModal("modal-ad-watch");startAdSimulation();
});
function startAdSimulation(){
 if(marketAdTimer)clearInterval(marketAdTimer);
 const owner=token,fill=document.getElementById("ad-progress-fill"),countdown=document.getElementById("ad-countdown");
 let left=5;fill.style.width="0%";countdown.textContent=left;
 const visible=()=>owner===token&&state.user&&!document.getElementById("modal-overlay").classList.contains("hidden")&&!document.getElementById("modal-ad-watch").classList.contains("hidden");
 marketAdTimer=setInterval(async()=>{
  if(!visible()){clearInterval(marketAdTimer);marketAdTimer=null;return;}
  left--;fill.style.width=((5-left)/5*100)+"%";countdown.textContent=left>0?left:"✓";
  if(left>0)return;clearInterval(marketAdTimer);marketAdTimer=null;marketAdBusy=true;
  try{const r=await api("POST","/wallet/watch-ad",{});if(owner!==token||!state.wallet)return;state.wallet.balance=r.balance;state.wallet.lastAdWatchAt=new Date().toISOString();updateWalletPill();if(visible())openShop("packages");showToast(t("toast_ad_watched",{n:r.gained}));}
  catch(e){if(owner!==token)return;if(visible())openShop("packages");showToast(e.data?.remainingMin!==undefined?t("toast_ad_cooldown",{n:e.data.remainingMin}):e.message);}
  finally{marketAdBusy=false;}
 },1000);
}
function updateScheduleScanAvailability() {
  const headerScanButton = document.getElementById("scan-schedule-btn");
  const notice = document.getElementById("university-scan-notice");
  const noticeScanButton = document.getElementById("schedule-notice-scan-btn");
  const noticeTitle = document.getElementById("schedule-scan-notice-title");
  const noticeText = document.getElementById("schedule-scan-notice-text");

  if (
    !headerScanButton ||
    !notice ||
    !noticeScanButton ||
    !state.user
  ) {
    return;
  }

  const educationLevel = String(
    state.user.educationLevel ||
    state.user.education_level ||
    ""
  ).trim().toLowerCase();

  const isUniversity = educationLevel === "facultate";

  if (isUniversity) {
    // Facultate: scanarea este indisponibilă.
    headerScanButton.classList.add("hidden");
    notice.classList.remove("hidden");
    noticeScanButton.classList.add("hidden");

    noticeTitle.dataset.i18n = "university_scan_unavailable_title";
    noticeText.dataset.i18n = "university_scan_unavailable_text";
  } else {
    // Liceu / școală: scanarea devine disponibilă în două locuri.
    headerScanButton.classList.remove("hidden");
    notice.classList.remove("hidden");
    noticeScanButton.classList.remove("hidden");

    noticeTitle.dataset.i18n = "schedule_scan_available_title";
    noticeText.dataset.i18n = "schedule_scan_available_text";
  }

  applyTranslations();
}
/* ================= SCHEDULE (orar) ================= */
const DAYS_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_KEYS = {
  1: "schedule_day_mon",
  2: "schedule_day_tue",
  3: "schedule_day_wed",
  4: "schedule_day_thu",
  5: "schedule_day_fri",
  6: "schedule_day_sat",
  0: "schedule_day_sun"
};

let activeScheduleFilter = "all";
let activeScheduleEntryId = null;
let currentScheduleDay = null;
let dynamicScheduleDay = null;

function dayLabel(day) {
  return t(DAY_KEYS[day] || "schedule_day_mon");
}
function formatFullDayLabel(day) {
  const dt = new Date();
  const diff = (day - dt.getDay() + 7) % 7;
  dt.setDate(dt.getDate() + diff);
  return dt.toLocaleDateString(window.currentLang === "en" ? "en-GB" : "ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });
}
function buildSingleDayCard(day, highlighted = false) {
  const now = new Date();
  const today = now.getDay();
  const entries = [...(state.scheduleEntries || [])]
    .filter((e) => activeScheduleFilter === "all" ? true : e.type === activeScheduleFilter)
    .filter((e) => Number(e.day) === Number(day))
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));

  const dayDate = new Date();
  const diff = (day - today + 7) % 7;
  dayDate.setDate(dayDate.getDate() + diff);
  const dateLabel = dayDate.toLocaleDateString(window.currentLang === "en" ? "en-GB" : "ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "short"
  });

  return `
    <div class="schedule-day-card ${highlighted ? "today-highlight schedule-dynamic-card" : ""}" data-day="${day}">
      <div class="schedule-day-head">
        <div class="schedule-day-name">${dayLabel(day)}</div>
        <div class="schedule-day-date">${dateLabel}${day === today ? ` • ${t("schedule_weekday_today")}` : ""}</div>
      </div>
      <div class="schedule-entry-list">
        ${entries.length === 0
      ? `<div class="schedule-empty-day">${t("schedule_empty_preview") || t("schedule_empty_day")}</div>`
      : entries.map((e) => {
        const course = state.courses.find((c) => c.id === e.course_id);
        const bg = scheduleSurface(e.color || course?.color);
        return `
                  <div class="schedule-entry" data-entry="${e.id}" style="background:${bg}">
                    <div class="schedule-entry-title">${e.title || course?.name || "—"}</div>
                    <div class="schedule-entry-time">${e.startTime} – ${e.endTime}</div>
                    <div class="schedule-entry-meta">
                      ${e.room ? `📍 ${e.room}` : ""}
                      ${e.parity !== "all" ? `· ${e.parity === "odd" ? t("schedule_parity_odd") : t("schedule_parity_even")}` : ""}
                      ${e.type ? `· ${e.type}` : ""}
                    </div>
                  </div>`;
      }).join("")
    }
      </div>
    </div>
  `;
}
function isSchoolSchedule() {
  if (!state.user) return false;

  const educationLevel =
    state.user.education_level ||
    state.user.educationLevel ||
    state.user.educationlevel;

  return educationLevel === "liceu";
}
function renderSchedule() {
  const grid = document.getElementById("schedule-grid");
  const carouselNav = document.getElementById("schedule-carousel-nav");
  const currentDayLabel = document.getElementById("schedule-current-day-label");

  if (!grid) return;

  const today = new Date().getDay();

  const isClassic = activeScheduleView === "classic";
  const isCarousel = activeScheduleView === "carousel";
  const isDynamic = activeScheduleView === "dynamic";

  grid.classList.toggle("schedule-grid-dynamic", isDynamic);

  const entries = [...(state.scheduleEntries || [])]
    .filter((entry) => {
      return activeScheduleFilter === "all" ||
        entry.type === activeScheduleFilter;
    })
    .sort((a, b) => {
      if (Number(a.day) !== Number(b.day)) {
        return DAYS_ORDER.indexOf(Number(a.day)) -
          DAYS_ORDER.indexOf(Number(b.day));
      }

      return (a.startTime || "").localeCompare(b.startTime || "");
    });

  function buildDayEntries(day) {
    return entries
      .filter((entry) => Number(entry.day) === Number(day))
      .map((entry) => {
        const course = state.courses.find(
          (courseItem) => courseItem.id === entry.course_id
        );

       const backgroundColor = scheduleSurface(
  entry.color || course?.color
);
        return `
          <div
            class="schedule-entry"
            data-entry="${entry.id}"
            style="background:${backgroundColor}"
          >
            <div class="schedule-entry-title">
              ${entry.title || course?.name || "—"}
            </div>

            <div class="schedule-entry-time">
              ${entry.startTime} – ${entry.endTime}
            </div>

            <div class="schedule-entry-meta">
              ${entry.room ? `📍 ${entry.room}` : ""}
              ${entry.parity !== "all"
            ? ` · ${entry.parity === "odd"
              ? t("schedule_parity_odd")
              : t("schedule_parity_even")
            }`
            : ""
          }
              ${entry.type && !isSchoolSchedule()
            ? ` · ${entry.type}`
            : ""
          }
            </div>
          </div>
        `;
      })
      .join("");
  }

  function buildDayCard(day, highlighted = false) {
    const dayDate = new Date();
    const difference = (day - today + 7) % 7;

    dayDate.setDate(dayDate.getDate() + difference);

    const dateLabel = dayDate.toLocaleDateString(
      window.currentLang === "en" ? "en-GB" : "ro-RO",
      {
        weekday: "long",
        day: "numeric",
        month: "short"
      }
    );

    const dayEntries = buildDayEntries(day);

    return `
      <div
        class="schedule-day-card ${highlighted ? "today-highlight schedule-dynamic-card" : ""
      }"
        data-day="${day}"
      >
        <div class="schedule-day-head">
          <div class="schedule-day-name">
            ${dayLabel(day)}
          </div>

          <div class="schedule-day-date">
            ${dateLabel}
            ${day === today
        ? ` · ${t("schedule_weekday_today")}`
        : ""
      }
          </div>
        </div>

        <div class="schedule-entry-list">
          ${dayEntries
        ? dayEntries
        : `<div class="schedule-empty-day">
                  ${t("schedule_empty_day")}
                </div>`
      }
        </div>
      </div>
    `;
  }

  if (carouselNav) {
    carouselNav.classList.toggle("hidden", isClassic);
  }

  if (isClassic) {
    grid.innerHTML = DAYS_ORDER
      .map((day) => buildDayCard(day, day === today))
      .join("");
  }

  if (isCarousel) {
    currentScheduleDay = currentScheduleDay ?? today;

    if (currentDayLabel) {
      currentDayLabel.textContent =
        formatFullDayLabel(currentScheduleDay);
    }

    grid.innerHTML = buildDayCard(
      currentScheduleDay,
      currentScheduleDay === today
    );
  }

  if (isDynamic) {
    dynamicScheduleDay = dynamicScheduleDay ?? today;

    if (currentDayLabel) {
      currentDayLabel.textContent = formatFullDayLabel(dynamicScheduleDay);
    }

    const dynamicCard = buildDayCard(
      dynamicScheduleDay,
      dynamicScheduleDay === today
    );

    grid.innerHTML = `
      <div class="schedule-dynamic-shell">
        ${dynamicCard}
      </div>
    `;
  }

  grid.querySelectorAll("[data-entry]").forEach((entryElement) => {
    entryElement.addEventListener("click", () => {
      openScheduleModal(entryElement.dataset.entry);
    });
  });

  grid.querySelectorAll("[data-day]").forEach((dayElement) => {
    dayElement.addEventListener("click", () => {
      if (isCarousel) {
        currentScheduleDay = Number(dayElement.dataset.day);
        renderSchedule();
      }
    });
  });
}

function todayDateLabel() {
  return new Date().toLocaleDateString(window.currentLang === "en" ? "en-GB" : "ro-RO", {
    day: "numeric",
    month: "short"
  });
}
function applyScheduleTypeVisibility() {
  const typeGroup = document.getElementById("schedule-type-group");

  if (!typeGroup || !state.user) return;

  const educationLevel =
    state.user.education_level ||
    state.user.educationLevel ||
    state.user.educationlevel;

  const isSchool = educationLevel === "liceu";

  typeGroup.classList.toggle("hidden", isSchool);
}
function openScheduleModal(entryId = null) {
  activeScheduleEntryId = entryId;
  const entry = state.scheduleEntries.find((e) => e.id === entryId) || null;

  document.getElementById("schedule-modal-title").textContent = entry ? t("modal_save") : t("new_schedule_entry_btn");
  document.getElementById("schedule-title").value = entry?.title || "";
  document.getElementById("schedule-course").innerHTML = courseOptionsHTML(entry?.course_id || "");
  document.getElementById("schedule-use-course-color").checked = true;
  document.getElementById("schedule-auto-title").checked = true;
  document.getElementById("schedule-day").value = entry?.day ?? 1;
  document.getElementById("schedule-start-time").value = entry?.startTime || "08:00";
  document.getElementById("schedule-end-time").value = entry?.endTime || "09:50";
  document.getElementById("schedule-room").value = entry?.room || "";
  document.getElementById("schedule-type").value = entry?.type || "curs";
  document.getElementById("schedule-parity").value = entry?.parity || "all";
  document.getElementById("schedule-color").value = entry?.color || (state.courses.find((c) => c.id === entry?.course_id)?.color || "#5b5bf0");
  document.getElementById("delete-schedule-entry-btn").classList.toggle("hidden", !entryId);

  const courseSelect = document.getElementById("schedule-course");
  courseSelect.onchange = () => {
    const course = state.courses.find((c) => c.id === courseSelect.value);
    if (!course) return;
    if (document.getElementById("schedule-use-course-color").checked) {
      document.getElementById("schedule-color").value = course.color || "#5b5bf0";
    }
    if (document.getElementById("schedule-auto-title").checked && !activeScheduleEntryId) {
      document.getElementById("schedule-title").value = course.name || "";
    }
  };
  applyScheduleTypeVisibility();
  openModal("modal-schedule");

}

document.getElementById("new-schedule-entry-btn").addEventListener("click", () => openScheduleModal());
document.getElementById("export-schedule-btn").addEventListener("click", exportScheduleJSON);
document.querySelectorAll("[data-schedule-view]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".schedule-view-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeScheduleView = btn.dataset.scheduleView;
    renderSchedule();
  });
});

document.getElementById("schedule-prev-day-btn").addEventListener("click", () => {
  if (activeScheduleView === "dynamic") {
    dynamicScheduleDay = (dynamicScheduleDay + 6) % 7;
  } else {
    currentScheduleDay = (currentScheduleDay + 6) % 7;
  }

  renderSchedule();
});

document.getElementById("schedule-next-day-btn").addEventListener("click", () => {
  if (activeScheduleView === "dynamic") {
    dynamicScheduleDay = (dynamicScheduleDay + 1) % 7;
  } else {
    currentScheduleDay = (currentScheduleDay + 1) % 7;
  }

  renderSchedule();
});
document.getElementById("import-schedule-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  importScheduleJSON(file);
  e.target.value = "";
});
function renderHomeSchedulePreview() {
  const box = document.getElementById("home-schedule-preview");
  if (!box) return;

  const now = new Date();
  const today = now.getDay();
  const todayEntries = (state.scheduleEntries || [])
    .filter((e) => Number(e.day) === Number(today))
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));

  if (todayEntries.length === 0) {
    box.innerHTML = `<div class="empty-state">${t("schedule_empty_preview")}</div>`;
    return;
  }

  box.innerHTML = todayEntries.slice(0, 3).map((e) => {
    const course = state.courses.find((c) => c.id === e.course_id);
    return `
      <div class="list-item" style="cursor:pointer" data-preview-entry="${e.id}">
        <div class="li-main">
          <span class="schedule-preview-course">${e.title || course?.name || "—"}</span>
          <span class="schedule-preview-time">${e.startTime} – ${e.endTime}${e.room ? " · " + e.room : ""}</span>
        </div>
      </div>
    `;
  }).join("");

  box.querySelectorAll("[data-preview-entry]").forEach((el) => {
    el.addEventListener("click", () => openScheduleModal(el.dataset.previewEntry));
  });
}

function exportScheduleJSON() {
  const dataStr = JSON.stringify(state.scheduleEntries || [], null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "studyapp-schedule.json";
  a.click();
  URL.revokeObjectURL(url);
}

function importScheduleJSON(file) {
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      if (!Array.isArray(parsed)) throw new Error("invalid");
      for (const item of parsed) {
        await api("POST", "/schedule", {
          courseId: item.course_id || null,
          title: item.title || "",
          day: item.day,
          startTime: item.startTime,
          endTime: item.endTime,
          room: item.room || "",
          type: item.type || "curs",
          parity: item.parity || "all",
          color: item.color || null
        });
      }
      const refreshed = await api("GET", "/schedule");
      state.scheduleEntries = refreshed;
      renderSchedule();
      renderHome();
      window.invalidateHomeAttendance?.();
      showToast(t("toast_settings_saved"));
    } catch (err) {
      showToast("JSON invalid.");
    }
  };
  reader.readAsText(file);
}

document.querySelectorAll("[data-schedule-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".schedule-filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeScheduleFilter = btn.dataset.scheduleFilter;
    renderSchedule();
  });
});

document.getElementById("save-schedule-entry-btn").addEventListener("click", async () => {
  const selectedCourseId = document.getElementById("schedule-course").value || null;
  const course = state.courses.find((c) => c.id === selectedCourseId);

  const useCourseColor = document.getElementById("schedule-use-course-color").checked;
  const autoTitle = document.getElementById("schedule-auto-title").checked;

  const payload = {
    courseId: selectedCourseId,
    title: autoTitle && course && !document.getElementById("schedule-title").value.trim()
      ? course.name
      : document.getElementById("schedule-title").value.trim(),
    day: Number(document.getElementById("schedule-day").value),
    startTime: document.getElementById("schedule-start-time").value,
    endTime: document.getElementById("schedule-end-time").value,
    room: document.getElementById("schedule-room").value.trim(),
    type: document.getElementById("schedule-type").value,
    parity: document.getElementById("schedule-parity").value,
    color: useCourseColor ? (course?.color || document.getElementById("schedule-color").value) : document.getElementById("schedule-color").value
  };

  try {
    let result;
    if (activeScheduleEntryId) {
      result = await api("PATCH", `/schedule/${activeScheduleEntryId}`, payload);
      state.scheduleEntries = state.scheduleEntries.map((e) => e.id === activeScheduleEntryId ? result : e);
    } else {
      result = await api("POST", "/schedule", payload);
      state.scheduleEntries.push(result);
    }
    closeModal();
    renderSchedule();
    showToast(t("toast_settings_saved"));
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById("delete-schedule-entry-btn").addEventListener("click", async () => {
  if (!activeScheduleEntryId) return;
  if (!confirm(t("schedule_delete_confirm"))) return;
  await api("DELETE", `/schedule/${activeScheduleEntryId}`);
  state.scheduleEntries = state.scheduleEntries.filter((e) => e.id !== activeScheduleEntryId);
  closeModal();
  renderSchedule();
});


/* ================= COURSES ================= */
function courseOptionsHTML(selectedId) {
  return (
    `<option value="">— </option>` +
    state.courses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedId ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")
  );
}

document.getElementById("new-course-btn").addEventListener("click", () => {
  document.getElementById("course-name").value = "";
  document.getElementById("course-professor").value = "";
  document.getElementById("course-color").value = "#5b5bf0";
  populatePeriodOptions();
  document.getElementById("course-period").value = "";
  window.OrbivyxPolish?.resetCourse?.();
  openModal("modal-course");
});

document.getElementById("save-course-btn").addEventListener("click", async (event) => {
  const btn=event.currentTarget,ownerToken=token,ownerId=state.user?.id;if(btn.disabled||!ownerId)return;
  const name = document.getElementById("course-name").value.trim();
  if (!name) return showToast(t("toast_enter_course_name"));
  btn.disabled=true;
  try {
    const course = await api("POST", "/courses", {
      name,
      professor: document.getElementById("course-professor").value.trim(),
      color: document.getElementById("course-color").value,
      period: document.getElementById("course-period").value || null,
      ...(window.OrbivyxPolish?.selectedIcon?.() && window.OrbivyxPolish.selectedIcon()!=="book"?{iconKey:window.OrbivyxPolish.selectedIcon()}:{})
    });
    if(token!==ownerToken||state.user?.id!==ownerId)return;
    state.courses.unshift(course);
    closeModal();
    renderCourses();
    renderHome();
    showToast(t("toast_course_created"));
  } catch (err) { if(token===ownerToken)showToast(err.message); } finally { btn.disabled=false; }
});

let activeCourseDetailId = null;
function hexToHsl(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;

  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  return [h, s * 100, l * 100];
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = x => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function isDarkTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function parseHexColor(color) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(color || "").trim());
  return match ? `#${match[1]}` : null;
}

function colorLuminance(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  const channel = value => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

function contrastRatio(a, b) {
  const la = colorLuminance(a);
  const lb = colorLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function tuneSaturation(hex) {
  const [h, s, l] = hexToHsl(hex);
  return hslToHex(h, s < 10 ? s : Math.min(85, Math.max(35, s)), l);
}

function adjustForContrast(hex, against, direction, minimum = 4.5) {
  const [h, s, startLightness] = hexToHsl(hex);
  let lightness = startLightness;
  let result = hex;

  for (let i = 0; i < 40 && contrastRatio(result, against) < minimum; i++) {
    lightness += direction === "lighten" ? 2 : -2;
    lightness = Math.max(8, Math.min(92, lightness));
    result = hslToHex(h, s, lightness);
  }

  return result;
}

// Pentru texte, puncte și borduri (Home)
function courseAccent(color) {
  const hex = parseHexColor(color);
  if (!hex) return "var(--primary)";

  const dark = isDarkTheme();
  return adjustForContrast(
    tuneSaturation(hex),
    dark ? "#1a1725" : "#ffffff",
    dark ? "lighten" : "darken"
  );
}

// Pentru carduri colorate cu text alb deasupra
function scheduleSurface(color) {
  const hex = parseHexColor(color);
  if (!hex) return "#4b3f9e";

  const [h, s, l] = hexToHsl(hex);
  const dark = isDarkTheme();

  const saturation = s < 10
    ? s
    : Math.min(dark ? 52 : 68, Math.max(32, s));
  const lightness = dark
    ? Math.min(40, Math.max(26, l))
    : Math.min(46, Math.max(30, l));

  return adjustForContrast(hslToHex(h, saturation, lightness), "#ffffff", "darken");
}
function courseSurface(color) {
  const hex = parseHexColor(color);
  if (!hex) return "#6c5ce7";

  let result = adjustForContrast(tuneSaturation(hex), "#ffffff", "darken");

  const [h, s, l] = hexToHsl(result);
  if (l < 28) result = hslToHex(h, s, 28);

  return result;
}
const COURSE_GRADIENTS = [
  "linear-gradient(135deg, #5b5bf0, #8b5cf6)",
  "linear-gradient(135deg, #ec4899, #f97316)",
  "linear-gradient(135deg, #06b6d4, #3b82f6)",
  "linear-gradient(135deg, #22c55e, #14b8a6)",
  "linear-gradient(135deg, #f59e0b, #ef4444)",
  "linear-gradient(135deg, #8b5cf6, #ec4899)"
];
function courseGradient(course, index) {
  if (course.color) {
    const c = courseSurface(course.color);
    return `linear-gradient(135deg, ${c}, ${c}cc)`;
  }
  return COURSE_GRADIENTS[index % COURSE_GRADIENTS.length];
}


async function renderCourses() {
  const grid = document.getElementById("courses-grid");
  if (state.courses.length === 0) {
    grid.innerHTML = `<div class="empty-state">${t("empty_no_courses_full")}</div>`;
    return;
  }
  const noteCounts = new Map(), taskCounts = new Map();
  for (const note of state.notes) noteCounts.set(note.course_id, (noteCounts.get(note.course_id) || 0) + 1);
  for (const task of state.tasks) {
    if (task.status !== "done") taskCounts.set(task.course_id, (taskCounts.get(task.course_id) || 0) + 1);
  }
  grid.innerHTML = state.courses
    .map((c) => {
      const noteCount = noteCounts.get(c.id) || 0;
      const taskCount = taskCounts.get(c.id) || 0;
      return `
      <button type="button" class="card course-card ov-course-card" data-id="${escapeHtml(c.id)}">
        <span class="ov-course-card-top">${window.OrbivyxPolish?.mark?.(c) || ""}<span class="ov-course-card-info"><strong>${escapeHtml(c.name)}</strong><small>${escapeHtml(c.professor || t("no_professor"))}${c.period ? " · " + escapeHtml(c.period) : ""}</small></span><span class="ov-card-arrow" aria-hidden="true">›</span></span>
        <span class="ov-course-meta"><span>${noteCount} ${t("notes_count")}</span><span>${taskCount} ${t("active_tasks_count")}</span></span>
      </button>`;
    })
    .join("");

  grid.querySelectorAll(".course-card").forEach((el) => {
    el.addEventListener("click", () => openCourseDetail(el.dataset.id));
  });
}

async function openCourseDetail(id) {
  const c = state.courses.find((x) => x.id === id);
  if (!c) return;
  activeCourseDetailId = id;
  document.getElementById("course-detail-name").textContent = c.name;
  document.getElementById("course-detail-professor").textContent = c.professor || t("no_professor");
  window.OrbivyxPolish?.detail?.(c);
  populatePeriodOptions();
  document.getElementById("course-detail-period").value = c.period || "";
  renderFlashcardDecks(c);
  if (window.OrbivyxCourseHub) window.OrbivyxCourseHub.open(c);
  else renderAttendanceWidget(c);
  openModal("modal-course-detail");
}

document.getElementById("course-detail-period").addEventListener("change", async (e) => {
  if (!activeCourseDetailId) return;
  const updated = await api("PATCH", `/courses/${activeCourseDetailId}`, { period: e.target.value || null });
  const idx = state.courses.findIndex((c) => c.id === activeCourseDetailId);
  if (idx !== -1) updateCourseInState(updated);
  renderCourses();
  renderHome();
});

async function renderCourseResources(courseId) {
  const box = document.getElementById("course-detail-resources");
  const resources = await api(
    "GET",
    `/courses/${courseId}/resources`
  );

  if (resources.length === 0) {
    box.innerHTML = `
      <div class="empty-state">
        ${t("no_pdf_yet")}
      </div>
    `;
    return;
  }

  box.innerHTML = resources
    .map((r) => {
      const resourceName =
        r.originalName ||
        r.original_name ||
        r.originalname ||
        "Document PDF";

      const sizeKb =
        r.sizeKb ??
        r.size_kb ??
        0;

      const addedAt =
        r.addedAt ||
        r.addedAt ||
        r.addedAt ||
        null;

      const dateText = addedAt
        ? fmtDate(addedAt.slice(0, 10))
        : "";

      return `
        <div class="list-item" data-download="${r.id}">
          <div class="li-main">
            <span class="li-title">📄 ${resourceName}</span>
            <span class="li-sub">
              ${sizeKb} KB${dateText ? ` · ${dateText}` : ""}
            </span>
          </div>
        </div>
      `;
    })
    .join("");

  box.querySelectorAll("[data-download]").forEach((el) => {
    el.addEventListener("click", () => {
      window.open(
        `${API}/resources/${el.dataset.download}/download?token=${token}`,
        "_blank"
      );
    });
  });
}
/* ================= ATTENDANCE (absence tracker) ================= */
function renderAttendanceWidget(course) {
    if (window.OrbivyxAttendance) {
    return window.OrbivyxAttendance.render(course);
  }
  const box = document.getElementById("attendance-widget");
  const att = course.attendance || { present: 0, absent: 0 };
  const total = att.present + att.absent;
  const percent = total > 0 ? (att.present / total) * 100 : null;
  const isDanger = percent !== null && percent < 75;

  box.innerHTML = `
    <div class="attendance-summary">
      <div class="attendance-percent ${isDanger ? "attendance-danger" : ""}">${percent !== null ? percent.toFixed(0) + "%" : "—"}</div>
      <div class="attendance-detail">
        <span>${att.present} ${t("attendance_present").toLowerCase()} · ${att.absent} ${t("attendance_absent").toLowerCase()}</span>
        ${isDanger ? `<span class="attendance-alert-text">${t("attendance_alert")}</span>` : ""}
      </div>
    </div>
    <div class="attendance-buttons">
      <button class="btn btn-secondary" data-att="present">✅ ${t("attendance_present")}</button>
      <button class="btn btn-secondary" data-att="absent">❌ ${t("attendance_absent")}</button>
      <button class="btn btn-ghost" data-att-undo>↩ ${t("attendance_undo")}</button>
      <button class="btn btn-ghost" data-att-reset>🔄 ${t("attendance_reset")}</button>
    </div>
  `;

  box.querySelectorAll("[data-att]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const updated = await api("POST", `/courses/${activeCourseDetailId}/attendance/${btn.dataset.att}`, {});
      updateCourseInState(updated);
      renderAttendanceWidget(updated);
    });
  });
  const undoBtn = box.querySelector("[data-att-undo]");
  if (undoBtn) undoBtn.addEventListener("click", async () => {
    const updated = await api("POST", `/courses/${activeCourseDetailId}/attendance/present/undo`, {});
    updateCourseInState(updated);
    renderAttendanceWidget(updated);
  });
  const resetBtn = box.querySelector("[data-att-reset]");
  if (resetBtn) resetBtn.addEventListener("click", async () => {
    if (!confirm("?")) return;
    const updated = await api("POST", `/courses/${activeCourseDetailId}/attendance/reset`, {});
    updateCourseInState(updated);
    renderAttendanceWidget(updated);
  });
}

/* ================= FLASHCARDS ================= */
let activeStudyDeckId = null;
let studyCardIndex = 0;

function renderFlashcardDecks(course) {
  const list = document.getElementById("flashcard-decks-list");
  const decks = course.flashcardDecks || [];
  if (decks.length === 0) {
    list.innerHTML = `<div class="empty-state">${t("flashcards_no_decks")}</div>`;
    return;
  }
  list.innerHTML = decks
    .map((d) => `<div class="deck-row" data-deck="${d.id}">
      <div class="li-main">
        <span class="li-title">${d.name}</span>
        <span class="li-sub">${d.cards.length} cards</span>
      </div>
    </div>`)
    .join("");
  list.querySelectorAll("[data-deck]").forEach((el) => {
    el.addEventListener("click", () => openStudyDeck(course, el.dataset.deck));
  });
}

document.getElementById("new-deck-btn").addEventListener("click", async () => {
  const name = prompt(t("flashcards_new_deck") + ":");
  if (!name) return;
  const updated = await api("POST", `/courses/${activeCourseDetailId}/flashcard-decks`, { name, cards: [] });
  updateCourseInState(updated);
  renderFlashcardDecks(updated);
});

document.getElementById("generate-ai-deck-btn").addEventListener("click", () => {
  document.getElementById("ai-generate-form").classList.toggle("hidden");
});

document.getElementById("ai-generate-confirm-btn").addEventListener("click", async () => {
  const topic = document.getElementById("ai-topic-input").value.trim();
  const count = document.getElementById("ai-count-input").value;
  if (!topic) return showToast(t("toast_fill_title_date"));
  const btn = document.getElementById("ai-generate-confirm-btn");
  btn.disabled = true;
  try {
    const updated = await api("POST", `/courses/${activeCourseDetailId}/flashcard-decks/generate-ai`, { topic, count });
    updateCourseInState(updated);
    renderFlashcardDecks(updated);
    document.getElementById("ai-generate-form").classList.add("hidden");
    document.getElementById("ai-topic-input").value = "";
  } catch (err) {
    if (err.data && err.data.error === "no_api_key") showToast(t("flashcards_no_key"));
    else showToast(err.message);
  }
  btn.disabled = false;
});

function openStudyDeck(course, deckId) {
  const deck = (course.flashcardDecks || []).find((d) => d.id === deckId);
  if (!deck) return;
  activeStudyDeckId = deckId;
  studyCardIndex = 0;
  document.getElementById("study-deck-name").textContent = deck.name;
  renderStudyCard(course, deckId);
  openModal("modal-flashcards-study");
}

function renderStudyCard(course, deckId) {
  const deck = (course.flashcardDecks || []).find((d) => d.id === deckId);
  if (!deck || deck.cards.length === 0) {
    document.getElementById("flip-card-front").textContent = t("flashcards_no_decks");
    document.getElementById("flip-card-back").textContent = "";
    document.getElementById("flip-position").textContent = "0 / 0";
    return;
  }
  const card = deck.cards[studyCardIndex];
  const flipEl = document.getElementById("flip-card");
  flipEl.classList.remove("flipped");
  document.getElementById("flip-card-front").textContent = card.front;
  document.getElementById("flip-card-back").textContent = card.back;
  document.getElementById("flip-position").textContent = `${studyCardIndex + 1} / ${deck.cards.length}`;
}

document.getElementById("flip-card").addEventListener("click", () => {
  document.getElementById("flip-card").classList.toggle("flipped");
});

document.getElementById("flip-prev-btn").addEventListener("click", () => {
  const course = state.courses.find((c) => c.id === activeCourseDetailId);
  const deck = (course.flashcardDecks || []).find((d) => d.id === activeStudyDeckId);
  if (!deck) return;
  studyCardIndex = (studyCardIndex - 1 + deck.cards.length) % deck.cards.length;
  renderStudyCard(course, activeStudyDeckId);
});
document.getElementById("flip-next-btn").addEventListener("click", () => {
  const course = state.courses.find((c) => c.id === activeCourseDetailId);
  const deck = (course.flashcardDecks || []).find((d) => d.id === activeStudyDeckId);
  if (!deck) return;
  studyCardIndex = (studyCardIndex + 1) % deck.cards.length;
  renderStudyCard(course, activeStudyDeckId);
});

document.getElementById("delete-deck-btn").addEventListener("click", async () => {
  if (!confirm(t("delete_category_confirm"))) return;
  const updated = await api("DELETE", `/courses/${activeCourseDetailId}/flashcard-decks/${activeStudyDeckId}`);
  updateCourseInState(updated);
  renderFlashcardDecks(updated);
  closeModal();
});

document.getElementById("pdf-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !activeCourseDetailId) return;
  const formData = new FormData();
  formData.append("file", file);
  try {
    await api("POST", `/courses/${activeCourseDetailId}/resources`, formData, true);
    await renderCourseResources(activeCourseDetailId);
    showToast(t("toast_pdf_uploaded", { name: file.name }));
  } catch (err) {
    showToast(err.message);
  }
  e.target.value = "";
});

document.getElementById("delete-course-btn").addEventListener("click", async () => {
  if (!activeCourseDetailId) return;
  if (!confirm(t("delete_course_confirm"))) return;
  await api("DELETE", `/courses/${activeCourseDetailId}`);
  state.courses = state.courses.filter((c) => c.id !== activeCourseDetailId);
  closeModal();
  renderCourses();
  renderHome();
  renderTasks();
});

/* ================= NOTES (notebook) ================= */
let activeNoteId = null;
const offlineNoteDrafts = new Map();

 // Single explicit Math Studio action. The existing offline queue persists
 // the full note atomically; online-only devices use one authenticated POST.
 window.OrbivyxMathSaveNote = async function(data, expectedToken, expectedUser) {
   if (token !== expectedToken || state.user?.id !== expectedUser) throw Error("Session changed");
   if (typeof data?.title !== "string" || data.title.length > 512 || typeof data?.content !== "string" || data.content.length > 128000)
     throw Error("Invalid note");
   const edit = window.OrbivyxOfflineEdit, queued = !!edit?.canQueue();
   const note = queued ? await edit.create("note", data, expectedToken) : await api("POST", "/notes", data);
   if (token !== expectedToken || state.user?.id !== expectedUser || !note) throw Error("Session changed");
   if (!queued && !state.notes.some(n => n.id === note.id)) state.notes.unshift(note);
   return { id: note.id, queued };
 };

document.getElementById("new-note-btn").addEventListener("click", async (e) => {
  const btn=e.currentTarget,ownerToken=token,edit=window.OrbivyxOfflineEdit;
  if(btn.disabled)return;
  btn.disabled=true;
  try {
    const local=edit?.canQueue();
    const note=local?await edit.create("note",{},ownerToken):await api("POST","/notes");
    if(token!==ownerToken||!note)return;
    if(!local)state.notes.unshift(note);
    renderNotes(note.id);
  } catch(error){if(token===ownerToken)showToast(error.message);}
  finally{btn.disabled=false;}
});

function renderNotes(selectId) {
  const list = document.getElementById("notes-list");
  const courseSelect = document.getElementById("note-course");
  courseSelect.innerHTML = courseOptionsHTML();

  if (state.notes.length === 0) {
    list.innerHTML = `<div class="empty-state">${t("empty_no_notes")}</div>`;
    document.getElementById("note-title").value = "";
    document.getElementById("note-content").value = "";
    activeNoteId = null;
    return;
  }

  const sorted = [...state.notes].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  if (selectId && state.notes.some(note => note.id === selectId)) activeNoteId = selectId;
  if (!state.notes.some(note => note.id === activeNoteId)) activeNoteId = sorted[0].id;

  renderNotesListOnly();

  const active = state.notes.find((n) => n.id === activeNoteId);
  if (active) {
    const draft = offlineNoteDrafts.get(active.id);
    document.getElementById("note-title").value = draft?.title ?? active.title;
    document.getElementById("note-content").value = draft?.content ?? active.content;
    courseSelect.value = draft?.course_id ?? active.course_id ?? "";
    document.getElementById("save-indicator").textContent = draft
      ? (window.currentLang === "en" ? "Saving locally…" : "Se salvează local…")
      : window.OrbivyxOfflineEdit?.pendingFor("note",active.id)
        ? (window.currentLang === "en" ? "Saved locally" : "Salvat local") : "";
  }
}

function renderNotesListOnly() {
  const list = document.getElementById("notes-list");
  const sorted = [...state.notes].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  list.innerHTML = sorted
    .map((n) => {
      const course = state.courses.find((c) => c.id === n.course_id);
      return `<div class="list-item ${n.id === activeNoteId ? "selected" : ""}" data-id="${n.id}">
        <div class="li-main">
          <span class="li-title">${escapeHtml(n.title || "—")}</span>
          <span class="li-sub">${course ? escapeHtml(course.name) : t("no_course")}</span>
        </div>
      </div>`;
    })
    .join("");
  list.querySelectorAll(".list-item").forEach((el) => {
    el.addEventListener("click", () => renderNotes(el.dataset.id));
  });
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  const indicator = document.getElementById("save-indicator");
  indicator.textContent = t("note_save_saving");
  const noteId = activeNoteId, ownerToken = token;
  const title = document.getElementById("note-title").value;
  const content = document.getElementById("note-content").value;
  const courseId = document.getElementById("note-course").value;
  const edit = window.OrbivyxOfflineEdit;
  const row = state.notes.find(n=>n.id===noteId);
  if (!row) return;
  if (edit?.canQueue()) {
    const draft={title,content,course_id:courseId||null};
    offlineNoteDrafts.set(noteId,draft);
    void edit.save("note",row,draft,ownerToken).then(()=>{
      if(token!==ownerToken||offlineNoteDrafts.get(noteId)!==draft)return;
      offlineNoteDrafts.delete(noteId);
      if(activeNoteId===noteId)indicator.textContent=edit.pendingFor("note",noteId)
        ? (window.currentLang==="en"?"Saved locally · sync pending":"Salvat local · în așteptare")
        : t("note_save_done");
    }).catch(error=>{
      if(token===ownerToken&&activeNoteId===noteId&&offlineNoteDrafts.get(noteId)===draft) {
        indicator.textContent=window.currentLang==="en"?"Not saved locally":"Nesalvat local";
        showToast(error.message);
      }
    });
    return;
  }
  if(edit?.pendingFor("note",noteId)){
    indicator.textContent=window.currentLang==="en"?"Resolve the pending change first":"Sincronizează mai întâi modificarea locală";
    return;
  }
  saveTimer = setTimeout(async () => {
    if (!noteId || token !== ownerToken) return;
    try {
      const updated = await api("PUT", `/notes/${noteId}`, { title, content, courseId });
      if (token !== ownerToken) return;
      const idx = state.notes.findIndex((n) => n.id === noteId);
      if (idx !== -1) state.notes[idx] = updated;
      if (activeNoteId === noteId && document.getElementById("note-title").value === title &&
          document.getElementById("note-content").value === content &&
          document.getElementById("note-course").value === courseId) indicator.textContent = t("note_save_done");
      renderNotesListOnly();
      renderHome();
    } catch {
      if (token === ownerToken && activeNoteId === noteId) indicator.textContent = window.currentLang === "en"
        ? "Not saved — try again when online." : "Nesalvat — încearcă din nou online.";
    }
  }, 600);
}

document.getElementById("note-title").addEventListener("input", scheduleSave);
document.getElementById("note-content").addEventListener("input", scheduleSave);
document.getElementById("note-course").addEventListener("change", scheduleSave);

document.getElementById("delete-note-btn").addEventListener("click", async (e) => {
  const id=activeNoteId,row=state.notes.find(n=>n.id===id),ownerToken=token,edit=window.OrbivyxOfflineEdit,btn=e.currentTarget;
  if(!row||btn.disabled)return;
  if(offlineNoteDrafts.has(id)||(!edit?.canQueue()&&edit?.pendingFor("note",id))){
    showToast(window.currentLang==="en"?"Save this note first.":"Așteaptă salvarea notiței.");return;
  }
  if(!confirm(t("delete_note_confirm")))return;
  btn.disabled=true;
  try{
    if(edit?.canQueue())await edit.remove("note",row,ownerToken);
    else{
      await api("DELETE","/notes/"+id);
      if(token!==ownerToken)return;
      state.notes=state.notes.filter(n=>n.id!==id);
      if(activeNoteId===id)activeNoteId=null;
      renderNotes();renderHome();
    }
  }catch(error){if(token===ownerToken)showToast(error.message);}
  finally{btn.disabled=false;}
});

/* ================= TASKS ================= */
document.getElementById("new-task-btn").addEventListener("click", () => {
  document.getElementById("task-title").value = "";
  document.getElementById("task-course").innerHTML = courseOptionsHTML();
  document.getElementById("task-type").value = "tema";
  document.getElementById("task-due-date").value = window.OrbivyxPolish?.localDate?.() || todayISO();
  openModal("modal-task");
});

document.getElementById("save-task-btn").addEventListener("click", async (e) => {
  const btn=e.currentTarget,ownerToken=token,edit=window.OrbivyxOfflineEdit;
  if(btn.disabled)return;
  const title=document.getElementById("task-title").value.trim();
  const due=document.getElementById("task-due-date").value;
  if(!title||!due)return showToast(t("toast_fill_title_date"));
  const courseId=document.getElementById("task-course").value,type=document.getElementById("task-type").value;
  btn.disabled=true;
  try{
    const local=edit?.canQueue();
    const task=local?await edit.create("task",{title,due,course_id:courseId||null,type},ownerToken)
      :await api("POST","/tasks",{title,courseId,type,due});
    if(token!==ownerToken||!task)return;
    if(!local)state.tasks.push(task);
    closeModal();renderTasks();renderHome();window.OrbivyxExamCenter?.refresh?.();
    showToast(local&&edit.offline()?(window.currentLang==="en"?"Task saved locally":"Task salvat local"):t("toast_task_added"));
  }catch(error){if(token===ownerToken)showToast(error.message);}
  finally{btn.disabled=false;}
});

function urgencyBadge(due, status) {
  if (status === "done") return `<span class="badge badge-done">${t("badge_done")}</span>`;
  const d = daysUntil(due);
  if (d < 0) return `<span class="badge badge-urgent">${t("badge_late")}</span>`;
  if (d === 0) return `<span class="badge badge-urgent">${t("badge_today")}</span>`;
  if (d <= 2) return `<span class="badge badge-soon">${t("badge_in_days", { d })}</span>`;
  return `<span class="badge badge-ok">${fmtDate(due)}</span>`;
}

function typeLabel(type) {
  const map = { tema: "task_type_homework", examen: "task_type_exam", proiect: "task_type_project", checklist: "task_type_checklist" };
  return t(map[type] || "task_type_homework");
}

function renderTasks() {
  const courseFilter = document.getElementById("task-filter-course");
  const currentFilterVal = courseFilter.value || "all";
  courseFilter.innerHTML =
    `<option value="all">${t("filter_all_courses")}</option>` +
    state.courses.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
  courseFilter.value = currentFilterVal;

  const statusFilter = document.getElementById("task-filter-status").value;
  let list = [...state.tasks];
  if (courseFilter.value !== "all") list = list.filter((t2) => t2.course_id === courseFilter.value);
  if (statusFilter !== "all") list = list.filter((t2) => t2.status === statusFilter);
  list.sort((a, b) => new Date(a.due) - new Date(b.due));

  const box = document.getElementById("tasks-list");
  if (list.length === 0) {
    box.innerHTML = `<div class="empty-state">${t("no_tasks")}</div>`;
    return;
  }

  box.innerHTML = list
    .map((t2) => {
      const course = state.courses.find((c) => c.id === t2.course_id);
      const typeClass = ["tema", "examen", "proiect", "checklist"].includes(t2.type) ? t2.type : "tema";
      return `<div class="list-item" data-id="${t2.id}">
        <div class="task-type-strip type-${typeClass}"></div>
        <div class="task-checkbox ${t2.status === "done" ? "checked" : ""}" data-check="${t2.id}">${t2.status === "done" ? "✓" : ""}</div>
        <div class="li-main" style="flex:1">
          <div class="task-title-row"><span class="li-title" style="${t2.status === "done" ? "text-decoration:line-through;opacity:0.5;" : ""}">${escapeHtml(t2.title)}</span>
            <button type="button" class="task-delete" data-task-delete="${escapeHtml(t2.id)}" aria-label="${window.currentLang==="en"?"Delete task":"Șterge taskul"}" title="${window.currentLang==="en"?"Delete task":"Șterge taskul"}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6"/></svg></button>
          </div>
          <span class="li-sub">${course ? escapeHtml(course.name) : t("no_course")}${t2.source === "moodle" ? " · Moodle" : ""}</span>
        </div>
        <span class="type-tag type-${typeClass}">${typeLabel(t2.type)}</span>
        ${urgencyBadge(t2.due, t2.status)}
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-task-delete]").forEach(btn=>btn.addEventListener("click",async e=>{
    e.stopPropagation();
    const row=state.tasks.find(task=>task.id===btn.dataset.taskDelete),ownerToken=token,edit=window.OrbivyxOfflineEdit;
    if(!row||btn.disabled)return;
    if(!edit?.canQueue()&&edit?.pendingFor("task",row.id)){
      showToast(window.currentLang==="en"?"Sync the pending change first.":"Sincronizează mai întâi modificarea locală.");return;
    }
    if(!confirm(window.currentLang==="en"?"Delete this task?":"Ștergi acest task?"))return;
    btn.disabled=true;
    try{
      if(edit?.canQueue())await edit.remove("task",row,ownerToken);
      else{
        await api("DELETE","/tasks/"+row.id);
        if(token!==ownerToken)return;
        state.tasks=state.tasks.filter(task=>task.id!==row.id);renderTasks();renderHome();
      }
    }catch(error){if(token===ownerToken)showToast(error.message);}
    finally{btn.disabled=false;}
  }));

  box.querySelectorAll("[data-check]").forEach((el) => {
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      const task = state.tasks.find((t2) => t2.id === el.dataset.check);
      if(!task)return;
      const ownerToken=token, edit=window.OrbivyxOfflineEdit;
      const newStatus = task.status === "done" ? "todo" : "done";
      if(edit?.canQueue()) {
        if(el.dataset.saving==="1")return;
        el.dataset.saving="1";
        try{await edit.save("task",task,{status:newStatus},ownerToken);}
        catch(error){if(token===ownerToken)showToast(error.message);}
        finally{delete el.dataset.saving;}
        return;
      }
      if(edit?.pendingFor("task",task.id)){showToast(window.currentLang==="en"?"Sync the pending change first.":"Sincronizează mai întâi modificarea locală.");return;}
      let updated;
      try{updated = await api("PATCH", `/tasks/${task.id}`, { status: newStatus });}
      catch(error){showToast(error.message);return;}
      if(token!==ownerToken)return;
      const idx = state.tasks.findIndex((t2) => t2.id === task.id);
      state.tasks[idx] = updated;
      renderTasks();
      renderHome();
      if (updated.spAwardedNow && updated.spAwardedNow.gained) {
        state.wallet.balance = updated.spAwardedNow.balance;
        updateWalletPill();
        showToast(t("toast_task_sp_gained", { n: updated.spAwardedNow.gained }));
      }
    });
  });
}

// Keep the normal workspace; the outbox is the source of pending local edits.
window.OrbivyxOfflineBridge = {
  hasUnsaved(){return offlineNoteDrafts.size>0;},
  async retryDrafts(){
    const edit=window.OrbivyxOfflineEdit,ownerToken=token;
    for(const [id,draft] of [...offlineNoteDrafts]){
      if(token!==ownerToken||!edit?.canQueue())return;
      const row=state.notes.find(n=>n.id===id);
      if(!row)continue;
      try{
        await edit.save("note",row,draft,ownerToken);
        if(token!==ownerToken)return;
        if(offlineNoteDrafts.get(id)===draft)offlineNoteDrafts.delete(id);
        if(activeNoteId===id&&!offlineNoteDrafts.has(id))document.getElementById("save-indicator").textContent=
          edit.pendingFor("note",id)?(window.currentLang==="en"?"Saved locally":"Salvat local"):t("note_save_done");
      }catch(error){showToast(error.message);}
    }
  },
  overlay(record) {
    if(record.kind==="schedule"||record.kind==="attendance"){this.apply(record.kind,null,record,null,record.id);return;}
    if(record.kind==="grade"){
      const c=state.courses.find(x=>x.id===record.courseId),g=c?.grades?.find(g=>g.id===record.id);
      if(c)this.apply("grade",g?{...g,user_id:state.user?.id,course_id:c.id}:null,record,null,record.id,false,c.id);
      return;
    }
    const rows=record.kind==="note"?state.notes:state.tasks;
    const row=rows.find(x=>x.id===record.id);
    this.apply(record.kind,row,record);
  },
  apply(kind,row,record,reward,id,reviewed=false,courseId) {
    if(!state.user)return;
    if(kind==="schedule"){
      const display=record?window.OrbivyxOutbox.displayRow(record,row):row;
      if(display?.entries){state.scheduleEntries=display.entries.map(e=>({...e,user_id:state.user.id}));renderAll();}
      return;
    }
    if(kind==="attendance"){
      window.invalidateHomeAttendance?.();
      if(!record&&document.getElementById("attendance-widget")?.offsetParent){
        const course=state.courses.find(c=>c.id===activeCourseDetailId);
        if(course)void window.OrbivyxAttendance?.render(course);
      }
      return;
    }
    if(kind==="grade"){
      id=id||record?.id||row?.id;
      const c=state.courses.find(x=>x.id===(courseId||record?.courseId||row?.course_id));
      if(!c)return;
      const rows=[...(c.grades||[])],idx=rows.findIndex(g=>g.id===id);
      const display=record?window.OrbivyxOutbox.displayRow(record,row):row;
      if(idx>=0)rows.splice(idx,1);
      if(display)rows.splice(idx<0?rows.length:idx,0,{id:display.id,...window.OrbivyxOutbox.baseline("grade",display)});
      state.courses[state.courses.indexOf(c)]={...c,grades:rows};
      window.OrbivyxCourseHub?.offlineGradesChanged?.(c.id);
      if(activeGradesCourseId===c.id&&document.getElementById("tab-grades")?.classList.contains("active"))renderGradesBody();
      if(document.getElementById("tab-summary")?.classList.contains("active"))void renderSummaryTab(true);
      return;
    }
    const rows=kind==="note"?state.notes:state.tasks;
    id=id||row?.id||record?.id;
    const idx=rows.findIndex(x=>x.id===id);
    const display=record?window.OrbivyxOutbox.displayRow(record,row):row;
    if(!display){if(idx>=0)rows.splice(idx,1);}
    else if(idx>=0)rows[idx]=display;
    else rows.push(display);
    if(kind==="note") {
      if((reviewed||!display)&&activeNoteId===id){offlineNoteDrafts.delete(id);if(!display)activeNoteId=null;renderNotes();}
      else if(document.getElementById("tab-notes")?.classList.contains("active")) {
        renderNotesListOnly();
        if(activeNoteId===id&&!offlineNoteDrafts.has(id))document.getElementById("save-indicator").textContent=
          record?(window.currentLang==="en"?"Saved locally":"Salvat local"):t("note_save_done");
      }
    } else {
      if(document.getElementById("tab-tasks")?.classList.contains("active"))renderTasks();
      window.OrbivyxExamCenter?.refresh?.();
      if(reward?.gained&&state.wallet) {
        state.wallet.balance=reward.balance;
        updateWalletPill();showToast(t("toast_task_sp_gained",{n:reward.gained}));
      }
    }
    renderHome();
  }
};
document.getElementById("task-filter-course").addEventListener("change", renderTasks);
document.getElementById("task-filter-status").addEventListener("change", renderTasks);

/* ================= SYNC AUTOMAT MOODLE ================= */
document.getElementById("sync-moodle-btn").addEventListener("click", async () => {
  if(window.OrbivyxOfflineEdit?.hasPending()){showToast(window.currentLang==="en"?"Sync offline changes first.":"Sincronizează mai întâi modificările locale.");return;}
  if (!state.user.moodle_ics_url) {
    showToast(t("toast_save_moodle_first"));
    return;
  }
  const btn = document.getElementById("sync-moodle-btn");
  btn.disabled = true;
  btn.textContent = t("toast_syncing");
  try {
    const result = await api("POST", "/tasks/sync-moodle", {});
    const tasks = await api("GET", "/tasks");
    state.tasks = tasks;
    renderTasks();
    renderHome();
    showToast(`${result.imported} / ${result.skipped || 0}`);
  } catch (err) {
    showToast(err.message);
  }
  btn.disabled = false;
  btn.textContent = t("sync_moodle_btn");
});

/* ================= IMPORT MANUAL ICS ================= */
document.getElementById("import-ics-btn").addEventListener("click", () => {
  document.getElementById("ics-paste").value = "";
  document.getElementById("ics-course").innerHTML = courseOptionsHTML();
  openModal("modal-ics");
});

function parseICS(text) {
  const events = [];
  const blocks = text.split("BEGIN:VEVENT").slice(1);
  blocks.forEach((block) => {
    const summaryMatch = block.match(/SUMMARY:(.+)/);
    const dtstartMatch = block.match(/DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/);
    if (summaryMatch && dtstartMatch) {
      const [, y, m, d] = dtstartMatch;
      events.push({ title: summaryMatch[1].trim().replace(/\\,/g, ","), due: `${y}-${m}-${d}` });
    }
  });
  return events;
}

document.getElementById("import-ics-confirm-btn").addEventListener("click", async () => {
  if(window.OrbivyxOfflineEdit?.hasPending()){showToast(window.currentLang==="en"?"Sync offline changes first.":"Sincronizează mai întâi modificările locale.");return;}
  const raw = document.getElementById("ics-paste").value;
  if (!raw.includes("BEGIN:VEVENT")) return showToast(t("toast_invalid_ics"));
  const events = parseICS(raw);
  if (events.length === 0) return showToast(t("toast_no_events"));
  const courseId = document.getElementById("ics-course").value;
  try {
    const result = await api("POST", "/tasks/import-ics", { events, courseId });
    const tasks = await api("GET", "/tasks");
    state.tasks = tasks;
    closeModal();
    renderTasks();
    renderHome();
    showToast(t("toast_events_imported", { n: result.imported }));
  } catch (err) { showToast(err.message); }
});

/* ================= HOME ================= */
function renderCoursesCarousel() {
  const carousel = document.getElementById("home-courses-carousel");
  if (state.courses.length === 0) {
    carousel.innerHTML = `<div class="carousel-empty">${t("empty_no_courses")}</div>`;
    return;
  }
  carousel.innerHTML = state.courses
    .map((c, i) => {
      const noteCount = state.notes.filter((n) => n.course_id === c.id).length;
      const taskCount = state.tasks.filter((t2) => t2.course_id === c.id && t2.status !== "done").length;
      return `<div class="carousel-card" style="background:${courseGradient(c, i)}" data-id="${c.id}">
        <div class="cc-name">${window.OrbivyxPolish?.mark?.(c) || ""}${escapeHtml(c.name)}</div>
        <div class="cc-prof">${escapeHtml(c.professor || t("no_professor"))}${c.period ? " · " + escapeHtml(c.period) : ""}</div>
        <div class="cc-meta"><span>📝 ${noteCount}</span><span>✅ ${taskCount}</span></div>
      </div>`;
    })
    .join("");
  carousel.querySelectorAll(".carousel-card").forEach((el) => {
    el.addEventListener("click", () => openCourseDetail(el.dataset.id));
  });
}

document.getElementById("courses-carousel-prev").addEventListener("click", () => {
  document.getElementById("home-courses-carousel").scrollBy({ left: -240, behavior: "smooth" });
});
document.getElementById("courses-carousel-next").addEventListener("click", () => {
  document.getElementById("home-courses-carousel").scrollBy({ left: 240, behavior: "smooth" });
});

function renderHome() {
  if (!state.user || !document.getElementById("tab-home")?.classList.contains("active")) return;
  document.getElementById("home-date").textContent = new Date().toLocaleDateString(
    window.currentLang === "en" ? "en-GB" : "ro-RO",
    { weekday: "long", day: "numeric", month: "long" }
  );

 const firstName = getFirstName();
  const activeTasks = state.tasks.filter((t2) => t2.status !== "done");
  const dueSoon = activeTasks.filter((t2) => daysUntil(t2.due) <= 2 && daysUntil(t2.due) >= 0).length;

  document.getElementById("hero-greeting").textContent = `${t("greeting_hello")}, ${firstName}! 👋`;
  document.getElementById("hero-sub").textContent =
    dueSoon > 0
      ? (window.currentLang === "en"
        ? `You have ${dueSoon} deadline${dueSoon > 1 ? "s" : ""} in the next 2 days.`
        : `Ai ${dueSoon} deadline${dueSoon > 1 ? "-uri" : ""} în următoarele 2 zile.`)
      : t("hero_no_urgent");

  document.getElementById("hero-stats").innerHTML = `
    <div class="hero-stat"><strong>${state.courses.length}</strong><span>${t("stat_courses")}</span></div>
    <div class="hero-stat"><strong>${activeTasks.length}</strong><span>${t("stat_tasks")}</span></div>
    <div class="hero-stat"><strong>${state.notes.length}</strong><span>${t("stat_notes")}</span></div>
  `;

  checkDailyBonusAvailable();

  const upcoming = [...activeTasks].sort((a, b) => new Date(a.due) - new Date(b.due)).slice(0, 5);
  const todayBox = document.getElementById("home-today-tasks");
  todayBox.innerHTML = upcoming.length
    ? upcoming
      .map((t2) => {
        const course = state.courses.find((c) => c.id === t2.course_id);
        return `<div class="list-item">
            <div class="li-main">
              <span class="li-title">${escapeHtml(t2.title)}</span>
              <span class="li-sub">${course ? escapeHtml(course.name) : t("no_course")}</span>
            </div>
            ${urgencyBadge(t2.due, t2.status)}
          </div>`;
      })
      .join("")
    : `<div class="empty-state">${t("empty_nothing_urgent")}</div>`;

  const notesBox = document.getElementById("home-recent-notes");
  const recentNotes = [...state.notes].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 3);
  notesBox.innerHTML = recentNotes.length
    ? recentNotes
      .map((n) => `<div class="list-item">
          <div class="li-main">
            <span class="li-title">${escapeHtml(n.title || "—")}</span>
            <span class="li-sub">${new Date(n.updated_at).toLocaleDateString(window.currentLang === "en" ? "en-GB" : "ro-RO")}</span>
          </div>
        </div>`)
      .join("")
    : `<div class="empty-state">${t("empty_no_notes")}</div>`;
    renderHomeContextual();
}

/* ================= GRADES (note ponderate + grafic evoluție) ================= */

function populateGradesCourseSelect() {
  const select = document.getElementById("grades-course-select");
  select.innerHTML = state.courses.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("");
  if (activeGradesCourseId && state.courses.some((c) => c.id === activeGradesCourseId)) {
    select.value = activeGradesCourseId;
  } else if (state.courses.length > 0) {
    activeGradesCourseId = state.courses[0].id;
    select.value = activeGradesCourseId;
  }
}

// 30.3.3: the same pure engine is used by Node and by all grade displays.
function computeGradingResult(course) {
  try { return window.OrbivyxGrading.calculate(course); }
  catch { return null; }
}
function computeWeightedAverage(course) {
  return computeGradingResult(course)?.score ?? null;
}
function categoryAverage(course, categoryId) {
  const r=computeGradingResult(course);
  const row=r?.categories.find(c=>c.id===categoryId);
  return row?.percent==null ? null : row.percent*r.scaleMax/100;
}
function gradingModeLabel(mode) {
  const en=window.currentLang==='en';
  return mode==='average'?(en?'Arithmetic average':'Medie aritmetică'):mode==='points'?(en?'Accumulated points':'Punctaj acumulat'):(en?'Weighted average':'Medie ponderată');
}
function gradingDisplay(n,digits=2) {
  return n==null?'—':Number(n).toLocaleString(window.currentLang==='en'?'en-GB':'ro-RO',{maximumFractionDigits:digits,minimumFractionDigits:digits===2?2:0});
}

function renderGradesTab() {
  populateGradesCourseSelect();
  const emptyState = document.getElementById("grades-empty-state");
  const body = document.getElementById("grades-body");
  if (window.OrbivyxGradePlannerUI?.refresh()) {
    releaseGradesChart();
    return;
  }

  if (state.courses.length === 0) {
    releaseGradesChart();
    emptyState.classList.remove("hidden");
    body.classList.add("hidden");
    return;
  }
  emptyState.classList.add("hidden");
  body.classList.remove("hidden");
  renderGradesBody();
}

function computeAverageEvolution(course) {
  const gradeDate = grade => grade.addedAt || grade.added_at || grade.addedat || new Date().toISOString();
  const grades=(course.grades||[]).slice().sort((a,b)=>new Date(gradeDate(a))-new Date(gradeDate(b)));
  const points=[];
  // Limit chart snapshots for large catalogs; the last point always uses all grades.
  const step=Math.max(1,Math.ceil(grades.length/150));
  for(let i=0;i<grades.length;i++) {
    if(i%step!==0 && i!==grades.length-1)continue;
    const r=computeGradingResult({...course,grades:grades.slice(0,i+1)});
    if(r?.score!=null)points.push({label:grades[i].label||fmtDate(gradeDate(grades[i]).slice(0,10)),value:r.score});
  }
  return points;
}

function releaseGradesChart() {
  gradesChartRequest++;
  if (gradesChartInstance) {
    gradesChartInstance.destroy();
    gradesChartInstance = null;
  }
}

function gradesChartVisible() {
  return !!state.user && document.getElementById("tab-grades")?.classList.contains("active") &&
    !document.getElementById("grades-body")?.classList.contains("hidden");
}

function gradesChartStatus(kind) {
  const canvas = document.getElementById("grades-chart");
  const empty = document.getElementById("chart-empty-state");
  const status = document.getElementById("chart-load-status");
  const message = document.getElementById("chart-load-message");
  const retry = document.getElementById("chart-load-retry");
  const en = window.currentLang === "en";
  canvas.parentElement.classList.toggle("hidden", kind !== "chart");
  canvas.classList.toggle("hidden", kind !== "chart");
  empty.classList.toggle("hidden", kind !== "empty");
  status.classList.toggle("hidden", kind !== "loading" && kind !== "error");
  retry.classList.toggle("hidden", kind !== "error");
  message.textContent = kind === "loading" ? (en ? "Loading chart…" : "Se încarcă graficul…") :
    kind === "error" ? (en ? "Chart unavailable. Your grades are still available." : "Grafic indisponibil. Notele tale sunt în continuare disponibile.") : "";
  retry.textContent = en ? "Retry" : "Încearcă din nou";
}

async function renderGradesChart(precomputedResult) {
  releaseGradesChart();
  if (!gradesChartVisible()) return;
  const course = state.courses.find(c => c.id === activeGradesCourseId);
  if (!course) return;
  const canvas = document.getElementById("grades-chart");
  const request = gradesChartRequest;
  const ownerId = state.user.id, ownerToken = token;
  const current = () => request === gradesChartRequest && gradesChartVisible() &&
    activeGradesCourseId === course.id && state.user?.id === ownerId && token === ownerToken &&
    state.courses.find(c => c.id === course.id) === course;
  const points = computeAverageEvolution(course);
  if (!points.length) {
    gradesChartStatus("empty");
    return;
  }
  const result = precomputedResult ?? computeGradingResult(course);
  try {
    if (typeof window.Chart !== "function") {
      gradesChartStatus("loading");
      await window.OrbivyxLibraries.load("chart");
    }
    if (!current()) return;
    gradesChartStatus("chart");

    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const gridColor = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
    const textColor = isDark ? "#9294ab" : "#6b6d80";
    const primaryColor = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#5b5bf0";

    gradesChartInstance = new window.Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels: points.map((p) => p.label),
        datasets: [{
          label: gradingModeLabel(result?.policy.mode),
          data: points.map((p) => p.value.toFixed(2)),
          borderColor: primaryColor,
          backgroundColor: primaryColor + "20",
          fill: true,
          tension: 0.35,
          pointBackgroundColor: primaryColor,
          pointRadius: 4,
          borderWidth: 2.5
        }]
      },
      options: {
        responsive: true,
        animation: false,
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { min: 0, max: result?.scaleMax || 10, grid: { color: gridColor }, ticks: { color: textColor } },
          x: { grid: { display: false }, ticks: { color: textColor } }
        }
      }
    });

  } catch {
    if (current()) gradesChartStatus("error");
  }
}

document.getElementById("chart-load-retry").addEventListener("click", () => renderGradesChart());

function renderGradesBody() {
  if (window.OrbivyxGradePlannerUI?.refresh()) {
    releaseGradesChart();
    return;
  }
  const course = state.courses.find((c) => c.id === activeGradesCourseId);
  if (!course) {
    releaseGradesChart();
    return;
  }

  const r=computeGradingResult(course);
  const avg=r?.score??null;
  document.getElementById("grades-average-label").textContent=gradingModeLabel(r?.policy.mode);
  document.getElementById("grades-average").textContent=avg===null?'—':gradingDisplay(avg)+' / '+gradingDisplay(r.scaleMax,6);
  const warningBox=document.getElementById("grades-weight-warning");
  const en=window.currentLang==='en';
  warningBox.textContent=!r?(en?'Check grading rules':'Verifică regulile de evaluare'):r.policy.mode==='weighted'&&course.gradingCategories?.length?(t("weight_total_warning")+' '+(r.configuredWeight??'—')+'%'):r.policy.mode==='points'?(gradingDisplay(r.earnedPoints)+' / '+gradingDisplay(r.policy.pointsTarget)+' '+(en?'points':'puncte')):'';
  document.getElementById('add-category-btn').hidden=Boolean(course.gradingPolicy);
  renderGradesChart(r);
  const list=document.getElementById("categories-list");
  // Custom courses are managed in Course Hub, so legacy dialogs cannot apply conflicting rules.
  if(course.gradingPolicy){
    list.replaceChildren();
    const card=document.createElement('div');card.className='card';
    const message=document.createElement('p');message.className='muted';message.textContent=en?'Manage grades and custom assessment rules in the course page. The chart uses the current rules.':'Gestionează notele și regulile personalizate din pagina materiei. Graficul folosește regulile actuale.';
    const b=document.createElement('button');b.type='button';b.className='btn btn-primary';b.textContent=en?'Open gradebook':'Deschide catalogul';
    b.addEventListener('click',async()=>{await openCourseDetail(course.id);window.OrbivyxCourseHub?.showGrades();});
    card.append(message,b);list.append(card);return;
  }

  if ((course.gradingCategories || []).length === 0) {
    list.innerHTML = `<div class="empty-state">${t("no_categories_yet")}</div>`;
    return;
  }

  list.innerHTML = course.gradingCategories
    .map((cat) => {
      const catGrades = (course.grades || []).filter((g) => g.categoryId === cat.id);
      const categoryResult = r?.categories.find(item => item.id === cat.id);
      const catAvg = categoryResult?.percent == null ? null : categoryResult.percent * r.scaleMax / 100;
      return `<div class="category-card">
        <div class="category-card-head">
          <div class="category-card-title">
            <strong>${escapeHtml(cat.name)}</strong>
            <span>${cat.weight}%</span>
          </div>
          <div class="category-actions">
            <button class="btn-icon" data-del-cat="${escapeHtml(cat.id)}" title="Delete">🗑</button>
          </div>
        </div>
        ${catAvg !== null ? `<div class="category-avg">${t("weighted_average")}: <strong>${catAvg.toFixed(2)}</strong></div>` : ""}
        <div class="grades-mini-list">
          ${catGrades
          .map(
            (g) => `<div class="grade-row">
                <span>${escapeHtml(g.label || "—")}</span>
                <span class="gr-value">${g.value}/${g.maxValue}</span>
                <button type="button" class="offline-grade-edit" data-edit-grade="${escapeHtml(g.id)}" aria-label="${en?"Edit grade":"Editează nota"}" title="${en?"Edit grade":"Editează nota"}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1 12-12-5-5L4 14z"/></svg></button>
                <span class="gr-remove" data-del-grade="${escapeHtml(g.id)}">✕</span>
              </div>`
          )
          .join("")}
        </div>
        <button class="btn btn-secondary add-grade-inline-btn" data-add-grade="${escapeHtml(cat.id)}">${t("add_grade_btn")}</button>
      </div>`;
    })
    .join("");

  list.querySelectorAll("[data-del-cat]").forEach((el) => {
    el.addEventListener("click", async () => {
      if (!confirm(t("delete_category_confirm"))) return;
      try{const updated = await api("DELETE", `/courses/${course.id}/grading-categories/${el.dataset.delCat}`);
      updateCourseInState(updated);renderGradesBody();}catch(error){showToast(error.message);}
    });
  });
  list.querySelectorAll("[data-del-grade]").forEach((el) => {
    el.addEventListener("click", async () => {
      if(el.dataset.saving==="1"||!confirm(en?"Delete this grade?":"Ștergi această notă?"))return;
      el.dataset.saving="1";
      try{await persistCourseGrade(course.id,"DELETE",el.dataset.delGrade);renderGradesBody();}
      catch(error){showToast(error.message);}finally{delete el.dataset.saving;}
    });
  });
  list.querySelectorAll("[data-edit-grade]").forEach(el=>el.addEventListener("click",()=>{
    const g=state.courses.find(c=>c.id===course.id)?.grades.find(g=>g.id===el.dataset.editGrade);
    if(g)openLegacyGrade(course.id,g.categoryId,g);
  }));
  list.querySelectorAll("[data-add-grade]").forEach(el=>el.addEventListener("click",()=>openLegacyGrade(course.id,el.dataset.addGrade,null)));
}

function updateCourseInState(updatedCourse) {
  const idx = state.courses.findIndex((c) => c.id === updatedCourse.id);
  if (idx !== -1) state.courses[idx] = window.OrbivyxOfflineEdit?.overlayGrades?.(updatedCourse)||updatedCourse;
}
function openLegacyGrade(courseId,categoryId,grade){
  activeCategoryIdForGrade=categoryId;
  gradeModalScope={courseId,categoryId,grade:grade?structuredClone(grade):null,token};
  document.getElementById("grade-label").value=grade?.label||"";
  document.getElementById("grade-value").value=grade?.value??"";
  document.getElementById("grade-max").value=grade?.maxValue??10;
  document.querySelector("#modal-grade h3").textContent=grade?(window.currentLang==="en"?"Edit grade":"Editează nota"):t("add_grade_btn");
  openModal("modal-grade");
}
async function persistCourseGrade(courseId,method,gradeId,body,baseGrade){
  const ownerToken=token,edit=window.OrbivyxOfflineEdit,c=state.courses.find(x=>x.id===courseId);
  if(!c)throw Error(window.currentLang==="en"?"Course no longer exists.":"Materia nu mai există.");
  const old=gradeId?c.grades.find(g=>g.id===gradeId):null;
  if(gradeId&&!old)throw Error(window.currentLang==="en"?"Grade no longer exists.":"Nota nu mai există.");
  if(edit?.canQueue()){
    const ok=await edit.changeGrade(c,method==="POST"?"create":method==="PATCH"?"update":"delete",baseGrade||old,body,ownerToken);
    if(!ok||token!==ownerToken)return null;
    return state.courses.find(x=>x.id===courseId);
  }
  if(edit?.pendingGradesFor?.(courseId))throw Error(window.currentLang==="en"?"Sync pending grades first.":"Sincronizează mai întâi notele.");
  if(baseGrade&&JSON.stringify(window.OrbivyxOutbox.baseline("grade",old))!==JSON.stringify(window.OrbivyxOutbox.baseline("grade",baseGrade)))
    throw Error(window.currentLang==="en"?"The grade changed. Reopen the form.":"Nota s-a modificat. Redeschide formularul.");
  const updated=await api(method,"/courses/"+encodeURIComponent(courseId)+"/grades"+(gradeId?"/"+encodeURIComponent(gradeId):""),body);
  if(token!==ownerToken)return null;
  updateCourseInState(updated);return updated;
}

document.getElementById("grades-course-select").addEventListener("change", (e) => {
  activeGradesCourseId = e.target.value;
  renderGradesBody();
});

document.getElementById("add-category-btn").addEventListener("click", () => {
  document.getElementById("category-name").value = "";
  document.getElementById("category-weight").value = "";
  openModal("modal-category");
});

document.getElementById("save-category-btn").addEventListener("click", async () => {
  const name = document.getElementById("category-name").value.trim();
  const weight = Number(document.getElementById("category-weight").value);
  if (!name || !weight || weight <= 0) return showToast(t("toast_fill_title_date"));
  try {
    const updated = await api("POST", `/courses/${activeGradesCourseId}/grading-categories`, { name, weight });
    updateCourseInState(updated);
    closeModal();
    renderGradesBody();
  } catch (err) { showToast(err.message); }
});

document.getElementById("save-grade-btn").addEventListener("click",async e=>{
  const btn=e.currentTarget,scope=gradeModalScope;
  if(btn.disabled||!scope||token!==scope.token)return;
  const label=document.getElementById("grade-label").value.trim();
  const raw=document.getElementById("grade-value").value,maxRaw=document.getElementById("grade-max").value;
  const value=Number(raw),maxValue=Number(maxRaw);
  if(!raw.trim()||!maxRaw.trim()||!Number.isFinite(value)||!Number.isFinite(maxValue)||maxValue<=0||value<0||value>maxValue)
    return showToast(window.currentLang==="en"?"Grade must be between zero and its maximum.":"Nota trebuie să fie între zero și maximul posibil.");
  btn.disabled=true;
  try{
    const updated=await persistCourseGrade(scope.courseId,scope.grade?"PATCH":"POST",scope.grade?.id,
      {categoryId:scope.categoryId,label,value,maxValue},scope.grade);
    if(!updated||token!==scope.token)return;
    if(gradeModalScope===scope){gradeModalScope=null;closeModal();}
    renderGradesBody();
  }catch(error){if(token===scope.token)showToast(error.message);}
  finally{btn.disabled=false;}
});

/* ================= SUMMARY (rezumat pe perioadă) ================= */
let summaryRenderSequence = 0;
async function renderSummaryTab(useLocal=false) {
  const requestVersion = ++summaryRenderSequence;
  const ownerId = state.user?.id, ownerToken = token;
  const current = () => requestVersion === summaryRenderSequence && !!ownerId &&
    state.user?.id === ownerId && token === ownerToken;
  if (!current()) return;
  const emptyState = document.getElementById("summary-empty-state");
  const body = document.getElementById("summary-body");
  let periods;
  try {
    if(useLocal||window.OrbivyxOfflineEdit?.offline()){
      const grouped=new Map();
      for(const c of state.courses){
        const period=c.period||"—";
        if(!grouped.has(period))grouped.set(period,{period,courses:[]});
        grouped.get(period).courses.push({id:c.id,name:c.name,color:c.color});
      }
      periods=[...grouped.values()];
    }else periods = await api("GET", "/summary/periods");
  } catch (err) {
    if (current()) showToast(err.message);
    return;
  }
  if (!current()) return;

  const withPeriod = periods.filter((p) => p.period && p.period !== "—");
  if (withPeriod.length === 0) {
    emptyState.classList.remove("hidden");
    body.innerHTML = "";
    return;
  }
  emptyState.classList.add("hidden");

  body.innerHTML = withPeriod
    .map((p) => {
      const entries=p.courses.map(c=>({id:c.id,result:computeGradingResult(state.courses.find(x=>x.id===c.id)||{})}));
      const available=entries.map(e=>e.result).filter(r=>r?.score!=null);
      const normalizedAvg=available.length?available.reduce((sum,r)=>sum+10*r.score/r.scaleMax,0)/available.length:null;
      const avgText=normalizedAvg===null?t("no_average_yet"):gradingDisplay(normalizedAvg)+' / 10';
      return `<div class="period-card">
        <div class="period-card-head">
          <h3>${escapeHtml(p.period)}</h3>
          <div>
            <span class="muted">${t("overall_average_label")} (${window.currentLang==="en"?"normalized":"normalizată"}): </span>
            <span class="period-overall-avg">${avgText}</span>
          </div>
        </div>
        <div class="muted" style="margin-bottom:10px">${p.courses.length} ${t("courses_in_period")}</div>
        ${p.courses
          .map(
            (c) => {
              const r=entries.find(x=>x.id===c.id)?.result;
              return `<div class="period-course-row"><div class="pcr-name"><span class="pcr-dot" style="background:${escapeHtml(c.color)}"></span>${escapeHtml(c.name)}</div><div class="${r?.score!=null?'pcr-avg':'pcr-avg no-avg'}">${r?.score!=null?gradingDisplay(r.score)+' / '+gradingDisplay(r.scaleMax,6):t("no_average_yet")}</div></div>`;
            }
          )
          .join("")}
      </div>`;
    })
    .join("");
}

/* ================= REMINDERS (configurabile din Setări) ================= */
function requestNotificationPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
}

function hoursUntil(due) {
  const target = new Date(due + "T23:59:59");
  return (target - new Date()) / 3600000;
}

function checkReminders() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (!state.user) return;
  const thresholds = state.user.reminder_hours_before || [24, 1];

  state.tasks
    .filter((t2) => t2.status !== "done")
    .forEach((t2) => {
      const hoursLeft = hoursUntil(t2.due);
      thresholds.forEach((threshold) => {
        const key = `notified_${t2.id}_${threshold}`;
        if (hoursLeft <= threshold && hoursLeft > threshold - 1 && !sessionStorage.getItem(key)) {
          new Notification("Deadline", { body: `${escapeHtml(t2.title)} — ~${threshold}h` });
          sessionStorage.setItem(key, "1");
        }
      });
    });
}
setInterval(checkReminders, 60000);

/* ================= INIT ================= */
function renderAll() {
  if (!state.user) return;
  const current = document.querySelector(".tab.active")?.id;
  switch (current) {
    case "tab-home": renderHome(); break;
    case "tab-notes": renderNotes(); break;
    case "tab-courses": renderCourses(); break;
    case "tab-tasks": renderTasks(); break;
    case "tab-schedule": renderSchedule(); break;
    case "tab-grades": renderGradesTab(); break;
    case "tab-summary": renderSummaryTab(); break;
    case "tab-exam-center": window.OrbivyxExamCenter?.refresh?.(); break;
  }
}
const params = new URLSearchParams(window.location.search);

if (params.get("authError") === "invalid_alpha") {
  const errorBox = document.getElementById("oauth-error");

  errorBox.textContent = t("alpha_code_invalid");
  errorBox.classList.remove("hidden");

  window.history.replaceState({}, "", window.location.pathname);
}
(async function init() {
  consumeGoogleRedirectToken();
  if (token) {
    await bootstrapApp();
  } else {
    loginScreen.classList.remove("hidden");
    appScreen.classList.add("hidden");
  }
})();
/* ================= SCHEDULE SCAN (AI) ================= */
const scanBtn = document.getElementById("scan-schedule-btn");
const fileInput = document.getElementById("schedule-file-input");
const previewModal = document.getElementById("schedule-scan-preview");
const coursesList = document.getElementById("scan-courses-list");
const entriesList = document.getElementById("scan-entries-list");
const cancelScanBtn = document.getElementById("cancel-scan-btn");
const confirmScanBtn = document.getElementById("confirm-scan-btn");
const noticeScanBtn = document.getElementById("schedule-notice-scan-btn");

noticeScanBtn?.addEventListener("click", () => {
  scanBtn?.click();
});

let scanPreviewData = null;

if (scanBtn && fileInput && previewModal) {
  scanBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    const isUniversity = state.user?.education_level === "facultate";

    if (isUniversity) {
      const group = state.user?.study_group || prompt("Introdu grupa ta (ex: 2202A):");
      if (!group) {
        showToast("Grupa este necesară pentru orarul de facultate.");
        return;
      }
      formData.append("studyGroup", group);
      if (state.user?.study_subgroup) {
        formData.append("studySubgroup", state.user.study_subgroup);
      }
    }

    try {
      const res = await fetch(`${API}/schedule/scan/preview`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("studyapp_token")}` },
        body: formData
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Eroare la scanare.");
      }

      scanPreviewData = data;
      renderScanPreview(data);
      previewModal.classList.remove("hidden");
    } catch (err) {
      showToast(err.message || "Eroare la scanare.");
    } finally {
      fileInput.value = "";
    }
  });

  cancelScanBtn.addEventListener("click", () => {
    previewModal.classList.add("hidden");
    scanPreviewData = null;
  });

  confirmScanBtn.addEventListener("click", async () => {
    if (!scanPreviewData) return;

    const payload = collectEditedScanData();

    try {
      const scanOwnerToken = token;
      const res = await fetch("/api/schedule/scan/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("studyapp_token")}`
        },
        body: JSON.stringify(payload)
      });

      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || "Eroare la salvare.");
      }

      previewModal.classList.add("hidden");
      scanPreviewData = null;
      showToast("Orarul a fost salvat.");
      if (scanOwnerToken === token) window.OrbivyxOffline?.changed("POST", "/schedule/scan/confirm", scanOwnerToken);
      renderSchedule();
    } catch (err) {
      showToast(err.message || "Eroare la salvare.");
    }
  });
}

function renderScanPreview(data) {
  coursesList.innerHTML = data.courses.map((c, idx) => `
    <div class="scan-course-item" data-idx="${idx}">
      <label>Nume materie</label>
      <input type="text" class="scan-course-name" value="${escapeHtml(c.name)}">
      <label>Profesor</label>
      <input type="text" class="scan-course-prof" value="${escapeHtml(c.professor || "")}" placeholder="Opțional">
      <label>Culoare</label>
      <input type="color" class="scan-course-color" value="${escapeHtml(c.color)}">
    </div>
  `).join("");

  const dayNames = window.currentLang === "en"
    ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    : ["Dum", "Lun", "Mar", "Mie", "Joi", "Vin", "Sâm"];

  const typeOptions = ["curs", "laborator", "seminar", "proiect", "altul"];
  const parityOptions = ["saptamanal", "saptamana-impara", "saptamana-pare"];

  entriesList.innerHTML = data.entries.map((e, idx) => `
    <div class="scan-entry-item" data-idx="${idx}">
      <div class="full-width">
        <label>Materie</label>
        <select class="scan-entry-course">
          ${data.courses.map((c, i) => `
            <option value="${i}" ${c.name === e.courseName ? "selected" : ""}>
              ${escapeHtml(c.name)}
            </option>
          `).join("")}
        </select>
      </div>

      <div>
        <label>Zi</label>
        <select class="scan-entry-day">
          ${dayNames.map((d, i) => `
            <option value="${i}" ${i === e.day ? "selected" : ""}>${d}</option>
          `).join("")}
        </select>
      </div>

      <div>
        <label>Tip</label>
        <select class="scan-entry-type">
          ${typeOptions.map((t) => `
            <option value="${t}" ${t === e.type ? "selected" : ""}>${t}</option>
          `).join("")}
        </select>
      </div>

      <div>
        <label>Început</label>
        <input type="time" class="scan-entry-start" value="${escapeHtml(e.startTime)}">
      </div>

      <div>
        <label>Sfârșit</label>
        <input type="time" class="scan-entry-end" value="${escapeHtml(e.endTime)}">
      </div>

      <div class="full-width">
        <label>Sală</label>
        <input type="text" class="scan-entry-room" value="${escapeHtml(e.room)}">
      </div>

      <div class="full-width">
        <label>Paritate</label>
        <select class="scan-entry-parity">
          ${parityOptions.map((p) => `
            <option value="${p}" ${p === e.parity ? "selected" : ""}>${p}</option>
          `).join("")}
        </select>
      </div>
    </div>
  `).join("");
}

function collectEditedScanData() {
  const courses = Array.from(coursesList.querySelectorAll(".scan-course-item")).map((el) => ({
    name: el.querySelector(".scan-course-name").value.trim(),
    professor: el.querySelector(".scan-course-prof").value.trim() || null,
    color: el.querySelector(".scan-course-color").value
  })).filter((c) => c.name);

  const entries = Array.from(entriesList.querySelectorAll(".scan-entry-item")).map((el) => {
    const courseIdx = Number(el.querySelector(".scan-entry-course").value);
    const courseName = courses[courseIdx]?.name || "";

    return {
      courseName,
      day: Number(el.querySelector(".scan-entry-day").value),
      startTime: el.querySelector(".scan-entry-start").value,
      endTime: el.querySelector(".scan-entry-end").value,
      room: el.querySelector(".scan-entry-room").value.trim() || "TBA",
      type: el.querySelector(".scan-entry-type").value,
      parity: el.querySelector(".scan-entry-parity").value
    };
  });

  return { courses, entries };
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
/* ===== Meniul de acțiuni pentru orar ===== */

(() => {
  const tools = document.getElementById("schedule-tools");
  if (!tools) return;

  const trigger = tools.querySelector("summary");

  // Închidem meniul la click în exterior.
  document.addEventListener("click", (event) => {
    if (tools.open && !tools.contains(event.target)) {
      tools.open = false;
    }
  });

  // Închidem meniul cu Escape.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tools.open) {
      tools.open = false;
      trigger?.focus();
    }
  });

  // Închidem după Oră nouă, Scanare sau Export.
  tools.addEventListener("click", (event) => {
    if (event.target.closest("button.schedule-tools-item")) {
      tools.open = false;
    }
  });

  // Pentru import, închidem după selectarea fișierului.
  document
    .getElementById("import-schedule-input")
    ?.addEventListener("change", () => {
      tools.open = false;
    });
})();
/* =====================================================
   SCANNER — Actualizare etichete la schimbarea limbii
   Nu modifică imaginile sau starea editorului.
   ===================================================== */

function refreshDocumentScannerPageTranslations() {
  const pagesList = document.getElementById(
    "document-scanner-pages-list"
  );

  const thumbnails = pagesList
    ? pagesList.querySelectorAll(".document-scanner-page-thumb")
    : [];

  const countElement = document.getElementById(
    "document-scanner-page-count"
  );

  if (countElement) {
    countElement.textContent = documentScannerPageLabel(
      thumbnails.length
    );
  }

  thumbnails.forEach((thumbnail, index) => {
    const label = t("scanner_page_number", {
      n: index + 1
    });

    const image = thumbnail.querySelector(
      ".document-scanner-page-thumb-image"
    );

    const title = thumbnail.querySelector(
      ".document-scanner-page-thumb-copy strong"
    );

    const subtitle = thumbnail.querySelector(
      ".document-scanner-page-thumb-copy span"
    );

    if (image) {
      image.alt = label;
    }

    if (title) {
      title.textContent = label;
    }

    if (subtitle) {
      subtitle.textContent = t("scanner_thumbnail_hint");
    }
  });

  const previewImage = document.getElementById(
    "document-scanner-preview-image"
  );

  if (previewImage) {
    previewImage.alt = t("scanner_preview_alt");
  }
}
function setDocumentScannerButtonLabel(button, key) {
  if (!button) return;

  button.dataset.i18n = key;
  button.textContent = t(key);
}
/* ================= ONBOARDING FLOW v4 ================= */

const ONBOARDING_STEPS = ["welcome", "profile", "subjects", "schedule", "first-activity", "done"];
const ONBOARDING_ACTION_STEPS = ["subjects", "schedule", "first-activity"];

let onboardingCurrentStep = 0;
let onboardingEarnedSP = 0;
let onboardingBaseline = null;
let onboardingDockTimer = null;

function onboardingStorageKey() {
  return `studyapp_onboarding_${state.user ? state.user.id : "guest"}`;
}

function readOnboardingState() {
  try {
    return JSON.parse(localStorage.getItem(onboardingStorageKey())) || null;
  } catch (error) {
    return null;
  }
}

function writeOnboardingState(patch) {
  const current = readOnboardingState() || { status: "in_progress", step: 0, earned: 0 };
  localStorage.setItem(onboardingStorageKey(), JSON.stringify({ ...current, ...patch }));
}

async function claimOnboardingReward(stepKey) {
  const saved = readOnboardingState() || {};
  const claimed = saved.claimed || {};

  if (claimed[stepKey]) return false;

  try {
    const result = await api("POST", "/wallet/onboarding-reward", { step: stepKey });

    onboardingEarnedSP += result.gained;
    state.wallet.balance = result.balance;
    updateWalletPill();

    writeOnboardingState({
      earned: onboardingEarnedSP,
      claimed: { ...claimed, [stepKey]: true }
    });

    renderOnboardingChrome();
    return true;
  } catch (error) {
    if (error.data && error.data.error === "already_claimed") {
      writeOnboardingState({ claimed: { ...claimed, [stepKey]: true } });
    }
    return false;
  }
}

/* ---------- Verificarea pașilor finalizați ---------- */

function countFilledNotes() {
  return state.notes.filter((note) => (note.title || "").trim() || (note.content || "").trim()).length;
}

function getOnboardingCounts() {
  return {
    schedule: state.scheduleEntries.length,
    notes: countFilledNotes(),
    tasks: state.tasks.length
  };
}

function hasTypedOnboardingSubject() {
  return Array.from(document.querySelectorAll("#onboarding-flow-subjects-list .onboarding-subject-name"))
    .some((input) => input.value.trim());
}

function isOnboardingStepComplete(stepName) {
  const saved = readOnboardingState() || {};

  if (stepName === "subjects") return state.courses.length > 0 || hasTypedOnboardingSubject();
  const claimed = saved.claimed || {};

  if (stepName === "schedule") return Boolean(claimed.schedule) || state.scheduleEntries.length > 0;
  if (stepName === "first-activity") {
    return Boolean(claimed.activity) || countFilledNotes() > 0 || state.tasks.length > 0;
  }

  return true;
}

function hasOnboardingActionProgress(stepName) {
  const now = getOnboardingCounts();
  const base = onboardingBaseline || now;

  if (stepName === "schedule") return now.schedule > base.schedule;
  if (stepName === "first-activity") return now.notes > base.notes || now.tasks > base.tasks;

  return false;
}

async function awardOnboardingStepIfComplete(stepName) {
  if (stepName === "schedule" && isOnboardingStepComplete("schedule")) {
    await claimOnboardingReward("schedule");
  }

  if (stepName === "first-activity" && isOnboardingStepComplete("first-activity")) {
    await claimOnboardingReward("activity");
  }
}

/* ---------- Aspectul modalului ---------- */

function renderOnboardingChrome() {
  const total = ONBOARDING_STEPS.length;
  const stepName = ONBOARDING_STEPS[onboardingCurrentStep];
  const isFirst = onboardingCurrentStep === 0;
  const isLast = onboardingCurrentStep === total - 1;
  const isAction = ONBOARDING_ACTION_STEPS.includes(stepName);
  const complete = isOnboardingStepComplete(stepName);

  const fill = document.getElementById("onboarding-progress-fill");
  const label = document.getElementById("onboarding-progress-label");
  const backBtn = document.getElementById("onboarding-back-btn");
  const skipBtn = document.getElementById("onboarding-skip-btn");
  const nextBtn = document.getElementById("onboarding-next-btn");
  const addSubjectBtn = document.getElementById("onboarding-add-subject-btn");
  const totalLabel = document.getElementById("onboarding-total-sp");
  const scanChoice = document.getElementById("onboarding-scan-schedule-btn");

  if (fill) fill.style.width = `${Math.round(((onboardingCurrentStep + 1) / total) * 100)}%`;
  if (label) label.textContent = t("onboarding_step_of", { current: onboardingCurrentStep + 1, total });

  backBtn.textContent = t("onboarding_back");
  skipBtn.textContent = t("onboarding_later");
  nextBtn.textContent = isFirst ? t("onboarding_start") : isLast ? t("onboarding_finish") : t("onboarding_next");

  const mustFillProfile = stepName === "profile" && state.user && state.user.needs_onboarding;
  backBtn.classList.toggle("hidden", isFirst);
  skipBtn.classList.toggle("hidden", isFirst || isLast || Boolean(mustFillProfile) || (isAction && complete));

  nextBtn.classList.toggle("is-waiting", isAction && !complete);
  nextBtn.classList.toggle("is-ready", isAction && complete);

  if (addSubjectBtn) addSubjectBtn.textContent = t("onboarding_add_subject");
  if (totalLabel) totalLabel.textContent = `${onboardingEarnedSP} OP`;

  if (scanChoice) {
    scanChoice.classList.toggle("hidden", !state.user || state.user.education_level === "facultate");
  }

  document.querySelectorAll(".onboarding-subject-name").forEach((input) => {
    input.placeholder = t("onboarding_subject_name_ph");
  });

  document.querySelectorAll("[data-onboarding-lang]").forEach((button) => {
    button.classList.toggle("active", button.dataset.onboardingLang === window.currentLang);
  });

  ONBOARDING_ACTION_STEPS.forEach((name) => {
    const step = document.getElementById(`onboarding-step-${name}`);
    if (!step) return;

    let note = step.querySelector(".onboarding-success");
    if (!note) {
      note = document.createElement("p");
      note.className = "onboarding-success hidden";
      step.appendChild(note);
    }

    const done = name === stepName && complete;
    note.textContent = t("onboarding_step_done");
    note.classList.toggle("hidden", !done);
    step.classList.toggle("is-complete", done);
  });
}

function showOnboardingStep(index) {
  onboardingCurrentStep = Math.max(0, Math.min(index, ONBOARDING_STEPS.length - 1));

  document.querySelectorAll(".onboarding-step").forEach((step) => step.classList.remove("active"));

  const stepName = ONBOARDING_STEPS[onboardingCurrentStep];
  const stepElement = document.getElementById(`onboarding-step-${stepName}`);
  if (stepElement) stepElement.classList.add("active");

  if (stepName === "subjects") ensureOnboardingSubjectRow();

  awardOnboardingStepIfComplete(stepName);

  const reachedEnd = onboardingCurrentStep === ONBOARDING_STEPS.length - 1;
  writeOnboardingState({
    step: onboardingCurrentStep,
    earned: onboardingEarnedSP,
    status: reachedEnd ? "done" : "in_progress"
  });

  renderOnboardingChrome();
  renderOnboardingHomeCard();
}

function toggleOnboardingFlowFields(level) {
  const isUniversity = level === "facultate";
  document.getElementById("onboarding-flow-group-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("onboarding-flow-subgroup-field").classList.toggle("hidden", !isUniversity);
  document.getElementById("onboarding-flow-class-field").classList.toggle("hidden", isUniversity);
}

function openOnboardingFlow() {
  if (!state.user) return;

  const saved = readOnboardingState();
  if (saved && saved.status === "done") return;

  hideOnboardingDock();

  const needsPassword = Boolean(state.user.needs_onboarding);
  document.getElementById("onboarding-flow-username").classList.toggle("hidden", !needsPassword);
  document.getElementById("onboarding-flow-password").classList.toggle("hidden", !needsPassword);

  const levelSelect = document.getElementById("onboarding-flow-level");
  levelSelect.value = state.user.education_level || "facultate";
  toggleOnboardingFlowFields(levelSelect.value);

  document.getElementById("onboarding-flow-group").value = state.user.study_group || "";
  document.getElementById("onboarding-flow-subgroup").value = state.user.study_subgroup || "";
  document.getElementById("onboarding-flow-class").value = state.user.class_name || "";
  document.getElementById("onboarding-flow-error").classList.add("hidden");

  onboardingEarnedSP = saved && saved.earned ? saved.earned : 0;
  const startStep = saved && saved.status === "in_progress" ? saved.step || 0 : 0;

  openModal("modal-onboarding-flow");
  showOnboardingStep(startStep);
}

function closeOnboardingFlow() {
  closeModal();
  renderOnboardingHomeCard();
}

/* ---------- Bara minimizată (dock) ---------- */

function ensureOnboardingDock() {
  let dock = document.getElementById("onboarding-dock");
  if (dock) return dock;

  dock = document.createElement("div");
  dock.id = "onboarding-dock";
  dock.className = "onboarding-dock hidden";
  dock.setAttribute("role", "status");
  dock.innerHTML = `
    <div class="onboarding-dock-info">
      <span id="onboarding-dock-step" class="onboarding-dock-step"></span>
      <strong id="onboarding-dock-hint"></strong>
      <div class="onboarding-progress-bar">
        <div id="onboarding-dock-fill" class="onboarding-progress-fill"></div>
      </div>
    </div>
    <div class="onboarding-dock-actions">
      <button type="button" id="onboarding-dock-later" class="btn btn-ghost"></button>
      <button type="button" id="onboarding-dock-expand" class="btn btn-primary"></button>
    </div>
  `;
  document.body.appendChild(dock);

  dock.querySelector("#onboarding-dock-expand").addEventListener("click", () => expandOnboardingFromDock());
  dock.querySelector("#onboarding-dock-later").addEventListener("click", () => {
    hideOnboardingDock();
    openModal("modal-onboarding-flow");
    showOnboardingStep(onboardingCurrentStep + 1);
  });

  return dock;
}

function showOnboardingDock() {
  const dock = ensureOnboardingDock();
  const total = ONBOARDING_STEPS.length;
  const stepName = ONBOARDING_STEPS[onboardingCurrentStep];
  const hintKey = stepName === "schedule" ? "onboarding_dock_hint_schedule" : "onboarding_dock_hint_activity";

  dock.querySelector("#onboarding-dock-step").textContent = t("onboarding_step_of", {
    current: onboardingCurrentStep + 1,
    total
  });
  dock.querySelector("#onboarding-dock-hint").textContent = t(hintKey);
  dock.querySelector("#onboarding-dock-fill").style.width = `${Math.round(((onboardingCurrentStep + 1) / total) * 100)}%`;
  dock.querySelector("#onboarding-dock-later").textContent = t("onboarding_later");
  dock.querySelector("#onboarding-dock-expand").textContent = t("onboarding_dock_expand");

  dock.classList.remove("hidden");

  clearInterval(onboardingDockTimer);
  onboardingDockTimer = setInterval(checkOnboardingDock, 700);
}

function hideOnboardingDock() {
  clearInterval(onboardingDockTimer);
  onboardingDockTimer = null;

  const dock = document.getElementById("onboarding-dock");
  if (dock) dock.classList.add("hidden");
}

function isAnyModalOpen() {
  const overlay = document.getElementById("modal-overlay");
  const scanPreview = document.getElementById("schedule-scan-preview");

  return Boolean(
    (overlay && !overlay.classList.contains("hidden")) ||
    (scanPreview && !scanPreview.classList.contains("hidden"))
  );
}

function checkOnboardingDock() {
  if (!state.user) {
    hideOnboardingDock();
    return;
  }

  const stepName = ONBOARDING_STEPS[onboardingCurrentStep];

  if (!hasOnboardingActionProgress(stepName)) return;
  if (isAnyModalOpen()) return;

  expandOnboardingFromDock();
}

function expandOnboardingFromDock() {
  hideOnboardingDock();
  openModal("modal-onboarding-flow");
  showOnboardingStep(onboardingCurrentStep);
}

function dockOnboardingTo(tabName, afterNavigate) {
  onboardingBaseline = getOnboardingCounts();

  closeModal();
  showOnboardingDock();
  switchTab(tabName);

  if (typeof afterNavigate === "function") afterNavigate();
}

/* ---------- Materii ---------- */

function createOnboardingSubjectRow() {
  const list = document.getElementById("onboarding-flow-subjects-list");
  const row = document.createElement("div");
  row.className = "onboarding-subject-row";

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "onboarding-subject-name";
  nameInput.placeholder = t("onboarding_subject_name_ph");

  const colorInput = document.createElement("input");
  colorInput.type = "color";
  colorInput.className = "onboarding-subject-color";
  colorInput.value = "#5b5bf0";

  row.append(nameInput, colorInput);
  list.appendChild(row);
}

function ensureOnboardingSubjectRow() {
  const list = document.getElementById("onboarding-flow-subjects-list");
  if (list && list.children.length === 0) createOnboardingSubjectRow();
}

async function saveOnboardingProfile() {
  const needsPassword = Boolean(state.user && state.user.needs_onboarding);
  const educationLevel = document.getElementById("onboarding-flow-level").value;
  const studyGroup = document.getElementById("onboarding-flow-group").value.trim();
  const studySubgroup = document.getElementById("onboarding-flow-subgroup").value.trim();
  const className = document.getElementById("onboarding-flow-class").value.trim();
  const errorBox = document.getElementById("onboarding-flow-error");

  errorBox.classList.add("hidden");

  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
    return false;
  };

  const payload = { educationLevel };

  if (needsPassword) {
    const username = document.getElementById("onboarding-flow-username").value.trim();
    const password = document.getElementById("onboarding-flow-password").value;

    if (!username) return showError(t("onboarding_username_required"));
    if (!password) return showError(t("onboarding_password_required"));
    if (password.length < 8) return showError(t("onboarding_password_short"));

    payload.username = username;
    payload.password = password;
  }

  if (educationLevel === "facultate") {
    if (!studyGroup) return showError(t("onboarding_group_required"));

    payload.studyGroup = studyGroup;
    payload.studySubgroup = studySubgroup || null;
    payload.className = null;
  } else {
    payload.studyGroup = null;
    payload.studySubgroup = null;
    payload.className = className || null;
  }

  try {
    const response = await fetch("/auth/onboarding", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || t("onboarding_save_error"));
    }

    state.user = data.user;
    updateScheduleScanAvailability();
    populatePeriodOptions();

     await claimOnboardingReward("profile");

    return true;
  } catch (error) {
    return showError(error.message);
  }
}

async function saveOnboardingSubjects() {
  const rows = Array.from(
    document.querySelectorAll("#onboarding-flow-subjects-list .onboarding-subject-row")
  ).filter((row) => row.dataset.saved !== "true");

  let createdCount = 0;

  for (const row of rows) {
    const name = row.querySelector(".onboarding-subject-name").value.trim();
    if (!name) continue;

    const color = row.querySelector(".onboarding-subject-color").value;

    try {
      const course = await api("POST", "/courses", { name, professor: "", color, period: null });
      state.courses.unshift(course);
      row.dataset.saved = "true";
      row.querySelectorAll("input").forEach((input) => {
        input.disabled = true;
      });
      createdCount += 1;
    } catch (error) {
      showToast(error.message);
      return false;
    }
  }

   if (createdCount > 0) {
    renderCourses();
    renderHome();
  }

  if (state.courses.length >= 1) await claimOnboardingReward("subjects_first");
  if (state.courses.length >= 3) await claimOnboardingReward("subjects_three");

  return true;
}

/* ---------- Cardul din Home ---------- */

function renderOnboardingHomeCard() {
  const home = document.getElementById("tab-home");
  if (!home) return;

  let card = document.getElementById("onboarding-home-card");

  if (!card) {
    card = document.createElement("div");
    card.id = "onboarding-home-card";
    card.className = "onboarding-home-card hidden";
    card.innerHTML = `
      <div class="onboarding-home-card-main">
        <strong id="onboarding-home-card-title"></strong>
        <span id="onboarding-home-card-text" class="muted"></span>
        <div class="onboarding-progress-bar">
          <div id="onboarding-home-card-fill" class="onboarding-progress-fill"></div>
        </div>
      </div>
      <button type="button" id="onboarding-home-card-btn" class="btn btn-primary"></button>
    `;
    card.querySelector("#onboarding-home-card-btn").addEventListener("click", () => openOnboardingFlow());
    home.prepend(card);
  }

  const saved = state.user ? readOnboardingState() : null;

  if (!saved || saved.status !== "in_progress") {
    card.classList.add("hidden");
    return;
  }

  const total = ONBOARDING_STEPS.length;
  const step = Math.min(saved.step || 0, total - 1);

  document.getElementById("onboarding-home-card-title").textContent = t("onboarding_home_title");
  document.getElementById("onboarding-home-card-text").textContent = t("onboarding_step_of", { current: step + 1, total });
  document.getElementById("onboarding-home-card-fill").style.width = `${Math.round(((step + 1) / total) * 100)}%`;
  document.getElementById("onboarding-home-card-btn").textContent = t("onboarding_home_continue");
  card.classList.remove("hidden");
}

/* ---------- Evenimente ---------- */

document.getElementById("onboarding-flow-level").addEventListener("change", (event) => {
  toggleOnboardingFlowFields(event.target.value);
  renderOnboardingChrome();
});

document.getElementById("onboarding-flow-subjects-list").addEventListener("input", () => {
  renderOnboardingChrome();
});

document.querySelectorAll("[data-onboarding-lang]").forEach((button) => {
  button.addEventListener("click", async () => {
    const language = button.dataset.onboardingLang;

    setLang(language);
    renderOnboardingChrome();

    if (state.user) state.user.language = language;

    try {
      await api("PUT", "/settings", { language });
    } catch (error) {
      console.warn("Limba nu a putut fi salvată pe server.", error);
    }
  });
});

document.getElementById("onboarding-back-btn").addEventListener("click", () => {
  showOnboardingStep(onboardingCurrentStep - 1);
});

document.getElementById("onboarding-skip-btn").addEventListener("click", () => {
  if (onboardingCurrentStep < ONBOARDING_STEPS.length - 1) {
    showOnboardingStep(onboardingCurrentStep + 1);
  }
});

document.getElementById("onboarding-next-btn").addEventListener("click", async () => {
  const nextButton = document.getElementById("onboarding-next-btn");
  const stepName = ONBOARDING_STEPS[onboardingCurrentStep];

  if (nextButton.classList.contains("is-waiting")) return;

  nextButton.disabled = true;

  try {
    if (stepName === "profile" && !(await saveOnboardingProfile())) return;
    if (stepName === "subjects" && !(await saveOnboardingSubjects())) return;

    if (onboardingCurrentStep === ONBOARDING_STEPS.length - 1) {
      closeOnboardingFlow();
      switchTab("home");
      return;
    }

    showOnboardingStep(onboardingCurrentStep + 1);
  } finally {
    nextButton.disabled = false;
  }
});

document.getElementById("onboarding-add-subject-btn").addEventListener("click", () => {
  createOnboardingSubjectRow();
  renderOnboardingChrome();
});

document.getElementById("onboarding-manual-schedule-btn").addEventListener("click", () => {
  dockOnboardingTo("schedule", () => openScheduleModal());
});

document.getElementById("onboarding-scan-schedule-btn").addEventListener("click", () => {
  dockOnboardingTo("schedule", () => {
    const scanButton = document.getElementById("scan-schedule-btn");
    if (scanButton) scanButton.click();
  });
});

document.getElementById("onboarding-create-note-btn").addEventListener("click", () => {
  dockOnboardingTo("notes");
});

document.getElementById("onboarding-create-task-btn").addEventListener("click", () => {
  dockOnboardingTo("tasks", () => {
    const newTaskButton = document.getElementById("new-task-btn");
    if (newTaskButton) newTaskButton.click();
  });
});

const originalRenderHome = renderHome;
renderHome = function () {
  originalRenderHome();
  renderOnboardingHomeCard();
};

const originalRenderAll = renderAll;
renderAll = function () {
  originalRenderAll();
  renderOnboardingHomeCard();
};
/* ================= ONBOARDING: profil obligatoriu pentru conturi fără parolă ================= */

function isOnboardingProfileLocked() {
  const overlay = document.getElementById("modal-overlay");
  const modal = document.getElementById("modal-onboarding-flow");

  return Boolean(
    state.user &&
    state.user.needs_onboarding &&
    overlay && !overlay.classList.contains("hidden") &&
    modal && !modal.classList.contains("hidden")
  );
}

function showOnboardingProfileRequired() {
  if (ONBOARDING_STEPS[onboardingCurrentStep] !== "profile") {
    showOnboardingStep(ONBOARDING_STEPS.indexOf("profile"));
  }

  const errorBox = document.getElementById("onboarding-flow-error");
  errorBox.textContent = t("onboarding_credentials_required");
  errorBox.classList.remove("hidden");

  const modal = document.getElementById("modal-onboarding-flow");
  modal.classList.remove("onboarding-shake");
  void modal.offsetWidth;
  modal.classList.add("onboarding-shake");

  const usernameInput = document.getElementById("onboarding-flow-username");
  const passwordInput = document.getElementById("onboarding-flow-password");

  if (!usernameInput.value.trim()) usernameInput.focus();
  else passwordInput.focus();
}

document.addEventListener("click", (event) => {
  if (!isOnboardingProfileLocked()) return;

  const clickedClose = event.target.closest(
    "#modal-onboarding-flow .modal-close-btn, #modal-onboarding-flow [data-close-modal]"
  );
  const clickedBackdrop = event.target.id === "modal-overlay";

  if (!clickedClose && !clickedBackdrop) return;

  event.preventDefault();
  event.stopPropagation();
  showOnboardingProfileRequired();
}, true);

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !isOnboardingProfileLocked()) return;

  event.preventDefault();
  event.stopPropagation();
  showOnboardingProfileRequired();
}, true);

["onboarding-flow-username", "onboarding-flow-password"].forEach((id) => {
  document.getElementById(id).addEventListener("input", () => {
    document.getElementById("onboarding-flow-error").classList.add("hidden");
  });
});
/* ===== CONTEXTUAL HOME — PASUL 2: LOGICA DE TIMP ===== */
function normalizeScheduleParity(value) {
  const v = String(value || "all").toLowerCase();

  if (["all", "saptamanal", "săptămânal"].includes(v)) return "all";
  if (["odd", "saptamana-impara", "săptămâna-impară"].includes(v)) return "odd";
  if (["even", "saptamana-pare", "săptămâna-pară"].includes(v)) return "even";

  return "all";
}

function getCurrentWeekParity() {
  const anchorDate = state.user?.week_parity_anchor_date;
  const anchorParity = state.user?.week_parity_anchor;

  if (!anchorDate || !["odd", "even"].includes(anchorParity)) return null;

  const anchor = new Date(`${anchorDate}T00:00:00`);
    const today = window.__homeTestNow ? new Date(window.__homeTestNow) : new Date();

  const startOfWeek = date => {
    const d = new Date(date);
    const day = d.getDay();
    const diff = (day + 6) % 7;
    d.setDate(d.getDate() - diff);
    d.setHours(0, 0, 0, 0);
    return d;
  };

  const weeks = Math.round(
    (startOfWeek(today).getTime() - startOfWeek(anchor).getTime()) / (7 * 24 * 60 * 60 * 1000)
  );

  const isOdd = anchorParity === "odd";
  return (weeks % 2 === 0) === isOdd ? "odd" : "even";
}

function getHomeScheduleContext() {
    const now = window.__homeTestNow ? new Date(window.__homeTestNow) : new Date();
  const day = now.getDay();
  const parity = getCurrentWeekParity();

  const entries = state.scheduleEntries
    .filter(entry => Number(entry.day) === day)
    .filter(entry => {
      const entryParity = normalizeScheduleParity(entry.parity);
      return entryParity === "all" || !parity || entryParity === parity;
    })
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));

  const toMinutes = time => {
    const [h, m] = String(time).split(":").map(Number);
    return h * 60 + m;
  };

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const active = entries.find(entry =>
    nowMinutes >= toMinutes(entry.startTime) &&
    nowMinutes < toMinutes(entry.endTime)
  );

  const next = entries.find(entry => toMinutes(entry.startTime) > nowMinutes);

  let mode = "free";

  if (active) mode = "now";
  else if (next) mode = nowMinutes < toMinutes(entries[0].startTime) ? "before" : "between";
  else if (entries.length) mode = "after";
  else mode = "free";

  return {
    mode,
    parity,
    active,
    next,
    entries,
    minutesUntilNext: next ? toMinutes(next.startTime) - nowMinutes : null
  };
}

window.getHomeScheduleContext = getHomeScheduleContext;
window.getCurrentWeekParity = getCurrentWeekParity;

/* ===== CONTEXTUAL HOME — PASUL 3: CARDUL PRINCIPAL ===== */
function getCourseForEntry(entry) {
  const id = entry.course_id ?? entry.courseId;
  return state.courses.find(course => course.id === id) || null;
}

function formatHomeTime(time) {
  return String(time || "").slice(0, 5);
}

function homeDaysUntil(iso, now) {
  const target = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

function getHomeUrgentTasks(now, maxDays = 1) {
  return state.tasks
    .filter(task => task.status !== "done" && task.due && homeDaysUntil(task.due, now) <= maxDays)
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));
}

function formatHomeDuration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function getNextClassDay(now) {
  for (let offset = 1; offset <= 7; offset += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const entries = getEntriesForDate(day);
    if (entries.length) return { offset, day, entries };
  }
  return null;
}

function homeDaysUntil(iso, now) {
  const target = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

function getHomeUrgentTasks(now, maxDays = 1) {
  return state.tasks
    .filter(task => task.status !== "done" && task.due && homeDaysUntil(task.due, now) <= maxDays)
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));
}

function formatHomeDuration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function getHomeFocusCardHTML() {
  const context = getHomeScheduleContext();
  const en = window.currentLang === "en";
  const now = getHomeNow();
  const isEvening = now.getHours() >= 18 || now.getHours() < 5;
  const entry = context.active || context.next;
  const course = entry ? getCourseForEntry(entry) : null;
  const color = courseAccent(entry?.color || course?.color);

  let kicker = en ? "Up next" : "Urmează";
  let title = "";
  let subtitle = "";
  let progress = 0;
  let showAttendance = false;
  let rows = "";

  if (context.mode === "now" && context.active) {
    kicker = en ? "Now" : "Acum";
    title = context.active.title || course?.name || (en ? "Activity" : "Activitate");
    subtitle = `${formatHomeTime(context.active.startTime)}–${formatHomeTime(context.active.endTime)}`;
    if (context.active.room) subtitle += ` · ${context.active.room}`;

    const startMinutes = homeToMinutes(context.active.startTime);
    const endMinutes = homeToMinutes(context.active.endTime);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    progress = Math.min(100, Math.max(0,
      ((nowMinutes - startMinutes) / (endMinutes - startMinutes)) * 100
    ));
    showAttendance = true;
  } else if ((context.mode === "before" || context.mode === "between") && context.next) {
    title = context.next.title || course?.name || (en ? "Next activity" : "Următoarea activitate");
    subtitle = `${en ? "In" : "În"} ${formatHomeDuration(context.minutesUntilNext)} · ${formatHomeTime(context.next.startTime)}`;
    if (context.next.room) subtitle += ` · ${context.next.room}`;
  } else {
    kicker = isEvening ? (en ? "Tonight" : "Diseară") : (en ? "Today" : "Azi");

    title = isEvening
      ? (en ? "Day summary" : "Rezumatul zilei")
      : context.mode === "after"
        ? (en ? "Classes are over for today" : "Orele de azi s-au terminat")
        : (en ? "Free day" : "Zi liberă");

    const nextDay = getNextClassDay(now);

    if (nextDay && nextDay.offset === 1) {
      const count = nextDay.entries.length;
      const first = formatHomeTime(nextDay.entries[0].startTime);
      subtitle = en
        ? `Tomorrow: ${count} ${count === 1 ? "class" : "classes"}, first at ${first}.`
        : `Mâine ai ${count} ${count === 1 ? "oră" : "ore"}, prima la ${first}.`;
    } else if (nextDay) {
      const weekday = nextDay.day.toLocaleDateString(en ? "en-GB" : "ro-RO", { weekday: "long" });
      const first = formatHomeTime(nextDay.entries[0].startTime);
      subtitle = en
        ? `Next class: ${weekday}, ${first}.`
        : `Următoarea oră: ${weekday}, ${first}.`;
    } else {
      subtitle = en
        ? "No classes scheduled in the next days."
        : "Nu ai ore programate în următoarele zile.";
    }

    const urgent = getHomeUrgentTasks(now, 1).slice(0, 3);
    const label = en ? "To do" : "De rezolvat";

    if (urgent.length) {
      rows = `
        <div class="home-focus-section-label">${label}</div>
        <ul class="home-focus-rows">
          ${urgent.map(task => {
            const days = homeDaysUntil(task.due, now);
            const when = days < 0
              ? (en ? "overdue" : "întârziat")
              : days === 0
                ? (en ? "today" : "azi")
                : (en ? "tomorrow" : "mâine");
            return `<li><span>${homeEscape(task.title)}</span><em>${when}</em></li>`;
          }).join("")}
        </ul>`;
    } else {
      rows = `<p class="home-focus-note">${en ? "Nothing urgent for tomorrow." : "Nimic urgent pentru mâine."}</p>`;
    }
  }
   const parityBadge = context.parity
    ? `<button type="button" class="home-parity-badge" data-home-parity-fix
         title="${en ? "Tap to correct the week" : "Atinge pentru a corecta săptămâna"}">${context.parity === "odd"
        ? (en ? "Odd week" : "Săptămâna impară")
        : (en ? "Even week" : "Săptămâna pară")}</button>`
    : "";
  return `
    <div class="home-focus-card" style="--focus-color:${homeEscape(color)}">
      <div class="home-focus-kicker">${homeEscape(kicker)} ${parityBadge}</div>
      <h3 class="home-focus-title">${homeEscape(title)}</h3>
      <p class="home-focus-subtitle">${homeEscape(subtitle)}</p>
      ${context.mode === "now" ? `
        <div class="home-focus-progress">
          <div class="home-focus-progress-fill" style="width:${progress}%"></div>
        </div>` : ""}
      ${rows}
      ${getHomeAttendanceHTML(context, now, en)}
    </div>`;
}

const homeMarkup = new WeakMap();
function updateHomeMarkup(element, markup) {
  const previous = homeMarkup.get(element);
  if (previous?.markup === markup && previous.first === element.firstChild &&
      previous.last === element.lastChild && previous.count === element.childNodes.length) return false;
  element.innerHTML = markup;
  homeMarkup.set(element, { markup, first: element.firstChild, last: element.lastChild, count: element.childNodes.length });
  return true;
}

function renderHomeFocusCard() {
  const home = document.getElementById("tab-home");
  if (!home) return;

  const hero = home.querySelector(".hero-card");
  const scheduleCard = home.querySelector(".schedule-preview-card");

  let card = document.getElementById("home-focus-card");

  if (!card) {
    card = document.createElement("div");
    card.id = "home-focus-card";
    card.className = "home-focus-card-wrap";
  }

  // Cardul stă direct sub hero, în afara lui.
  if (card.parentElement !== home) {
    if (hero) hero.after(card);
    else if (scheduleCard) scheduleCard.before(card);
    else home.prepend(card);
  }

  updateHomeMarkup(card, getHomeFocusCardHTML());
}

function tickVisibleHome() {
  if (state.user && homeAttendanceVisible()) renderHomeContextual();
}
setInterval(tickVisibleHome, 60000);
window.renderHomeFocusCard = renderHomeFocusCard;

/* ===== CONTEXTUAL HOME — PASUL 4: URMEAZĂ, REZUMAT, ETICHETE ===== */
const homeEscape = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

function getHomeNow() {
  return window.__homeTestNow ? new Date(window.__homeTestNow) : new Date();
}

function homeToMinutes(time) {
  const [h, m] = String(time || "0:0").split(":").map(Number);
  return h * 60 + m;
}

function getWeekParityForDate(date) {
  const anchorDate = state.user?.week_parity_anchor_date;
  const anchorParity = state.user?.week_parity_anchor;
  if (!anchorDate || !["odd", "even"].includes(anchorParity)) return null;

  const monday = value => {
    const d = new Date(value);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    d.setHours(0, 0, 0, 0);
    return d;
  };

  const weeks = Math.round(
    (monday(date) - monday(`${anchorDate}T00:00:00`)) / (7 * 24 * 60 * 60 * 1000)
  );

  return (weeks % 2 === 0) === (anchorParity === "odd") ? "odd" : "even";
}

function getEntriesForDate(date) {
  const parity = getWeekParityForDate(date);

  return state.scheduleEntries
    .filter(entry => Number(entry.day) === date.getDay())
    .filter(entry => {
      const entryParity = normalizeScheduleParity(entry.parity);
      return entryParity === "all" || !parity || entryParity === parity;
    })
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
}

function renderHomeUpNext() {
  const box = document.getElementById("home-schedule-preview");
  if (!box || !state.user) return;

  const en = window.currentLang === "en";
  const now = getHomeNow();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const context = getHomeScheduleContext();
  const focus = context.active || context.next;

  let label = en ? "Later today" : "Mai târziu azi";
  let items = getEntriesForDate(now).filter(entry =>
    homeToMinutes(entry.startTime) > nowMinutes && entry !== focus
  );

  if (!items.length) {
    for (let offset = 1; offset <= 7 && !items.length; offset += 1) {
      const day = new Date(now);
      day.setDate(day.getDate() + offset);
      items = getEntriesForDate(day);

      if (items.length) {
        label = offset === 1
          ? (en ? "Tomorrow" : "Mâine")
          : day.toLocaleDateString(en ? "en-GB" : "ro-RO", { weekday: "long" });
      }
    }
  }

  if (!items.length) {
    updateHomeMarkup(box, `<div class="empty-state">${t("schedule_empty_preview")}</div>`);
    return;
  }

  label = label.charAt(0).toUpperCase() + label.slice(1);

  const school = typeof isSchoolSchedule === "function" && isSchoolSchedule();
  const typeKeys = {
    curs: "schedule_type_curs",
    seminar: "schedule_type_seminar",
    lab: "schedule_type_lab",
    laborator: "schedule_type_lab",
    ora: "schedule_type_ora"
  };

  const markup =
    `<div class="home-up-next-label">${homeEscape(label)}</div>` +
    items.slice(0, 3).map(entry => {
      const course = getCourseForEntry(entry);
      const color = entry.color || course?.color || "#5b5bf0";
      const typeText = !school && entry.type
        ? (typeKeys[entry.type] ? t(typeKeys[entry.type]) : entry.type)
        : "";
      const meta = [entry.room, typeText].filter(Boolean).join(" · ");

      return `
        <button type="button" class="home-up-next-item"
          data-up-next-entry="${homeEscape(entry.id)}"
          style="--item-color:${homeEscape(courseAccent(color))}">
          <span class="home-up-next-time">${homeEscape(formatHomeTime(entry.startTime))}</span>
          <span class="home-up-next-main">
            <strong>${homeEscape(entry.title || course?.name || "")}</strong>
            ${meta ? `<small>${homeEscape(meta)}</small>` : ""}
          </span>
        </button>`;
    }).join("");

  if (!updateHomeMarkup(box, markup)) return;
  box.querySelectorAll("[data-up-next-entry]").forEach(button => {
    button.addEventListener("click", () => openScheduleModal(button.dataset.upNextEntry));
  });
}

function renderHomeSummaryLine() {
  const sub = document.getElementById("hero-sub");
  if (!sub || !state.user) return;

  const en = window.currentLang === "en";
  const classes = getEntriesForDate(getHomeNow()).length;
  const urgent = state.tasks.filter(task =>
    task.status !== "done" && task.due && daysUntil(task.due) <= 2
  ).length;

  if (!classes && !urgent) {
    const fallback = t("hero_no_urgent");
    if (sub.textContent !== fallback) sub.textContent = fallback;
    return;
  }

  const parts = [];

  parts.push(classes
    ? (en
      ? `${classes} ${classes === 1 ? "class" : "classes"} today`
      : `${classes} ${classes === 1 ? "oră" : "ore"} azi`)
    : (en ? "No classes today" : "Fără ore azi"));

  if (urgent) {
    parts.push(en
      ? `${urgent} urgent ${urgent === 1 ? "deadline" : "deadlines"}`
      : `${urgent} ${urgent === 1 ? "termen urgent" : "termene urgente"}`);
  }

  const text = parts.join(" · ");
  if (sub.textContent !== text) sub.textContent = text;
}

function renderHomeCourseChips() {
  const box = document.getElementById("home-courses-carousel");
  if (!box || !state.user) return;

  if (!state.courses.length) {
    updateHomeMarkup(box, `<div class="carousel-empty">${t("empty_no_courses")}</div>`);
    return;
  }

  const markup = state.courses.map(course => `
    <button type="button" class="home-course-chip"
      data-course-chip="${homeEscape(course.id)}"
      style="--chip-color:${homeEscape(courseAccent(course.color))}">
      ${window.OrbivyxPolish?.mark?.(course,true) || '<span class="home-course-chip-dot"></span>'}
      <span>${homeEscape(course.name)}</span>
    </button>`).join("");

  if (!updateHomeMarkup(box, markup)) return;
  box.querySelectorAll("[data-course-chip]").forEach(button => {
    button.addEventListener("click", () => openCourseDetail(button.dataset.courseChip));
  });
}

function renderHomeContextual() {
  if (!state.user) return;
    updateHomeGreeting();
  renderHomeFocusCard();
  renderHomeParityPrompt();
  renderHomeUpNext();
  renderHomeSummaryLine();
  renderHomeCourseChips();
}

window.renderHomeContextual = renderHomeContextual;

/* ===== CONTEXTUAL HOME — PASUL 6: SĂPTĂMÂNA ȘI PREZENȚA ===== */
const homeIsEn = () => window.currentLang === "en";

function toLocalISO(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getMondayISO(date = new Date()) {
  const d = new Date(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toLocalISO(d);
}

async function setCurrentWeekParity(parity) {
  try {
    const updated = await api("PUT", "/settings", {
      weekParityAnchorDate: getMondayISO(),
      weekParityAnchor: parity
    });
    state.user.week_parity_anchor_date = updated.week_parity_anchor_date;
    state.user.week_parity_anchor = updated.week_parity_anchor;
    renderHomeContextual();
    showToast(homeIsEn() ? "Week saved." : "Săptămâna a fost salvată.");
  } catch (error) {
    showToast(error.message || (homeIsEn() ? "Could not save the week." : "Nu am putut salva săptămâna."));
  }
}

function renderHomeParityPrompt() {
  const wrap = document.getElementById("home-focus-card");
  if (!wrap) return;

  let prompt = document.getElementById("home-parity-prompt");
  const needsPrompt = state.user && !state.user.week_parity_anchor &&
    state.scheduleEntries.some(entry =>
      ["odd", "even"].includes(normalizeScheduleParity(entry.parity))
    );

  if (!needsPrompt) {
    prompt?.remove();
    return;
  }

  if (!prompt) {
    prompt = document.createElement("div");
    prompt.id = "home-parity-prompt";
    prompt.className = "home-parity-prompt";
    wrap.before(prompt);
  }

  const en = homeIsEn();
  updateHomeMarkup(prompt, `
    <strong>${en ? "Which week is it now?" : "Ce săptămână este acum?"}</strong>
    <p>${en
      ? "Your timetable has odd/even weeks. Pick the current week so we show the right classes."
      : "Orarul tău are ore pe săptămâni pare/impare. Alege săptămâna curentă ca să afișăm orele corecte."}</p>
    <div class="home-parity-actions">
      <button type="button" data-home-parity-set="odd">${en ? "Odd" : "Impară"}</button>
      <button type="button" data-home-parity-set="even">${en ? "Even" : "Pară"}</button>
    </div>`);
}

/* ---- Home attendance V2: server sessions, legacy markers kept separate ---- */
let homeAttendanceCache = null;
const HOME_ATTENDANCE_TTL = 30000;

function homeAttendanceKey(now) {
  return `studyapp_attendance_${state.user?.id}_${toLocalISO(now)}`;
}

function readHomeAttendance(now) {
  try {
    const value = JSON.parse(localStorage.getItem(homeAttendanceKey(now)) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function homeAttendanceScope(now) {
  if (!state.user || !token) return null;
  const date = toLocalISO(now);
  if (!homeAttendanceCache || homeAttendanceCache.token !== token ||
      homeAttendanceCache.userId !== state.user.id || homeAttendanceCache.date !== date) {
    homeAttendanceCache = { token, userId: state.user.id, date, sessions: [],
      loadedAt: 0, pending: false, error: false, busy: false, version: 0 };
  }
  return homeAttendanceCache;
}

function homeAttendanceValid(cache) {
  return cache && cache === homeAttendanceCache && cache.token === token &&
    cache.userId === state.user?.id && cache.date === toLocalISO(getHomeNow());
}

function homeAttendanceVisible() {
  return !document.hidden && document.getElementById("tab-home")?.classList.contains("active");
}

function homeAttendanceRender() {
  if (state.user && homeAttendanceVisible()) renderHomeContextual();
}

function refreshHomeAttendance(cache) {
  if (!homeAttendanceValid(cache) || cache.pending || cache.busy || !homeAttendanceVisible()) return;
  if (cache.loadedAt && Date.now() - cache.loadedAt < HOME_ATTENDANCE_TTL) return;
  cache.pending = true;
  cache.error = false;
  const version = ++cache.version;
  (async () => {
    try {
      const result = await api("GET", "/attendance/v2/sessions");
      if (!Array.isArray(result?.sessions)) throw new Error("Invalid attendance response");
      if (!homeAttendanceValid(cache) || version !== cache.version) return;
      cache.sessions = result.sessions.filter(s => String(s.sessionDate).slice(0, 10) === cache.date);
      cache.loadedAt = Date.now();
    } catch {
      if (!homeAttendanceValid(cache) || version !== cache.version) return;
      cache.error = true;
      cache.loadedAt = Date.now();
    } finally {
      if (homeAttendanceValid(cache) && version === cache.version) {
        cache.pending = false;
        homeAttendanceRender();
      }
    }
  })();
}

function invalidateHomeAttendance() {
  const cache = homeAttendanceCache;
  if (homeAttendanceValid(cache)) {
    cache.loadedAt = 0;
    cache.error = false;
    cache.pending = false;
    cache.version++;
  }
  homeAttendanceRender();
}

window.invalidateHomeAttendance = invalidateHomeAttendance;
let lastHomeResume = 0;
function refreshHomeOnResume() {
  if (!state.user || !homeAttendanceVisible()) return;
  const now = Date.now();
  if (now - lastHomeResume < 1000) return;
  lastHomeResume = now;
  // Respect the attendance cache TTL and pending request guard.
  homeAttendanceRender();
}
document.addEventListener("visibilitychange", refreshHomeOnResume);
window.addEventListener("focus", refreshHomeOnResume);

function homeAttendanceType(value) {
  const type = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  return type === "laborator" ? "lab" : type;
}

function homeAttendanceSession(cache, entry) {
  const course = getCourseForEntry(entry);
  if (!course) return null;
  const sessions = cache.sessions.filter(s => s.courseId === course.id);
  return sessions.find(s => s.scheduleEntryId === entry.id) ||
    sessions.find(s => homeAttendanceType(s.activityType) === homeAttendanceType(entry.type) &&
      formatHomeTime(s.startTime) === formatHomeTime(entry.startTime)) || null;
}

function homeAttendanceEligible(entry, now) {
  if (!entry || !getCourseForEntry(entry) || Number(entry.day) !== now.getDay()) return false;
  const parity = normalizeScheduleParity(entry.parity);
  if (parity !== "all" && parity !== getWeekParityForDate(now)) return false;
  const start = homeToMinutes(entry.startTime);
  const end = homeToMinutes(entry.endTime);
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  return toLocalISO(now) <= today && Number.isFinite(start) && Number.isFinite(end) &&
    end > start && start <= now.getHours() * 60 + now.getMinutes();
}

function homeAttendanceEntry(entryId, now) {
  const entry = state.scheduleEntries.find(item => item.id === entryId);
  return homeAttendanceEligible(entry, now) ? entry : null;
}

function homeAttendanceLegacy(now, id) {
  const status = readHomeAttendance(now)[id];
  return ["present", "absent"].includes(status) ? status : null;
}

function homeAttendanceReady(cache) {
  return homeAttendanceValid(cache) && cache.loadedAt && !cache.pending &&
    !cache.error && !cache.busy && Date.now() - cache.loadedAt < HOME_ATTENDANCE_TTL;
}

async function recordHomeAttendance(entryId, status) {
  const now = getHomeNow();
  const entry = homeAttendanceEntry(entryId, now);
  const cache = homeAttendanceScope(now);
  if (!entry || !["present", "absent"].includes(status) || !homeAttendanceReady(cache) ||
      homeAttendanceSession(cache, entry) || homeAttendanceLegacy(now, entryId)) {
    homeAttendanceRender(); return;
  }
  const course = getCourseForEntry(entry);
  cache.busy = true;
  homeAttendanceRender();
  try {
    const result = await api("POST", `/attendance/v2/courses/${encodeURIComponent(course.id)}/sessions`,
      { scheduleEntryId: entry.id, sessionDate: cache.date, status });
    if (!result?.ok || !result.session?.id) throw new Error("Save not confirmed");
    if (homeAttendanceValid(cache)) {
      cache.visualFeedback = { sessionId: result.session.id, status, at: Date.now() };
      showToast(t(status === "present" ? "home_av2_present_saved" : "home_av2_absent_saved"));
    }
  } catch (error) {
    if (homeAttendanceValid(cache)) showToast(t(error.data?.code === "session_conflict"
      ? "att_v2_session_conflict" : "att_v2_session_error"));
  } finally {
    if (homeAttendanceValid(cache)) {
      cache.busy = false;
      invalidateHomeAttendance();
    }
  }
}

function homeAttendanceCanUndo(session, entry) {
  return session && session.scheduleEntryId === entry.id &&
    !session.recoveryDate && !String(session.notes || "").trim() &&
    ["present", "absent"].includes(session.status);
}

async function undoHomeAttendance(entryId) {
  const now = getHomeNow();
  const entry = homeAttendanceEntry(entryId, now);
  const cache = homeAttendanceScope(now);
  if (!entry || !homeAttendanceReady(cache)) { homeAttendanceRender(); return; }
  const session = homeAttendanceSession(cache, entry);
  if (!homeAttendanceCanUndo(session, entry) || !confirm(t("home_av2_confirm_undo"))) return;
  cache.busy = true;
  homeAttendanceRender();
  try {
    // Recheck before deletion to avoid undoing a record modified elsewhere.
    const result = await api("GET", `/attendance/v2/sessions?courseId=${encodeURIComponent(session.courseId)}`);
    if (!homeAttendanceValid(cache)) return;
    if (!Array.isArray(result?.sessions)) throw new Error("Invalid attendance response");
    const fresh = result.sessions.find(s => s.id === session.id);
    if (!homeAttendanceCanUndo(fresh, entry) || fresh.status !== session.status ||
        fresh.updatedAt !== session.updatedAt) throw new Error("Session changed");
    const deleted = await api("DELETE", `/attendance/v2/sessions/${encodeURIComponent(session.id)}`);
    if (!deleted?.ok) throw new Error("Delete not confirmed");
    if (homeAttendanceValid(cache)) showToast(t("home_av2_undone"));
  } catch {
    if (homeAttendanceValid(cache)) showToast(t("att_v2_history_error"));
  } finally {
    if (homeAttendanceValid(cache)) {
      cache.busy = false;
      invalidateHomeAttendance();
    }
  }
}

function skipHomeAttendance(entryId) {
  const now = getHomeNow();
  const entry = homeAttendanceEntry(entryId, now);
  if (!entry || homeToMinutes(entry.endTime) > now.getHours() * 60 + now.getMinutes()) return;
  const answered = readHomeAttendance(now);
  if (["present", "absent"].includes(answered[entryId])) return;
  try {
    answered[entryId] = "skip";
    localStorage.setItem(homeAttendanceKey(now), JSON.stringify(answered));
  } catch { return; }
  homeAttendanceRender();
}

function getHomeAttendanceHTML(context, now, en) {
  const cache = homeAttendanceScope(now);
  if (!cache) return "";
  const answered = readHomeAttendance(now);
  const finished = getEntriesForDate(now).filter(entry =>
    homeAttendanceEligible(entry, now) &&
    homeToMinutes(entry.endTime) <= now.getHours() * 60 + now.getMinutes());
  let entry = homeAttendanceEligible(context.active, now) ? context.active : null;
  if (!entry && !finished.length) return "";
  refreshHomeAttendance(cache);

  const message = (key, retry = false) => `
    <div class="home-attendance-bar${retry ? "" : " is-loading"}">
      <span class="home-attendance-label" role="status">${retry ? "" : '<span class="home-attendance-loading-dot" aria-hidden="true"></span>'}${homeEscape(t(key))}</span>
      ${retry ? `<button type="button" class="home-attendance-undo" data-att-retry>${homeEscape(t("att_v2_retry"))}</button>` : ""}
    </div>`;
  if (cache.busy) return message("home_av2_saving");
  if (cache.pending || !cache.loadedAt) return message("att_v2_loading");
  if (cache.error) return message("att_v2_error", true);
  if (!entry) {
    const visible = finished.filter(item => answered[item.id] !== "skip" || homeAttendanceSession(cache, item));
    const unanswered = visible.filter(item => !homeAttendanceSession(cache, item) && !homeAttendanceLegacy(now, item.id));
    entry = unanswered.at(-1) || visible.at(-1);
  }
  if (!entry) return "";
  const ended = homeToMinutes(entry.endTime) <= now.getHours() * 60 + now.getMinutes();
  const session = homeAttendanceSession(cache, entry);
  const legacy = homeAttendanceLegacy(now, entry.id);
  const course = getCourseForEntry(entry);
  const type = homeAttendanceType(entry.type);
  const typeKey = `att_v2_${type}`;
  const typeName = t(typeKey) === typeKey ? type : t(typeKey);
  const activity = [course.name || entry.title, typeName].filter(Boolean).join(" · ");
  if (session || legacy) {
    const key = session?.recoveryDate ? "att_v2_recovered_status" :
      (session?.status || legacy) === "present" ? "home_av2_present_saved" : "home_av2_absent_saved";
    const outcome = session?.recoveryDate ? "recovered" :
      (session?.status || legacy) === "present" ? "present" : "absent";
    const styleState = session ? outcome : "legacy";
    const detail = [ended ? activity : typeName, !session ? t("home_av2_legacy") : ""].filter(Boolean).join(" · ");
    const feedback = cache.visualFeedback;
    const fresh = !!(session && feedback?.sessionId === session.id && feedback.status === outcome &&
      Date.now() - feedback.at < 8000 && homeAttendanceVisible());
    if (fresh) cache.visualFeedback = null;
    return `
      <div class="home-attendance-bar is-done">
        <div class="home-attendance-result${fresh ? " is-fresh" : ""}" data-state="${styleState}" role="status">
          <span class="home-attendance-icon" aria-hidden="true">${outcome === "absent" ? "×" : "✓"}</span>
          <span class="home-attendance-result-text">
            <strong>${homeEscape(t(key))}</strong>
            ${detail ? `<small>${homeEscape(detail)}</small>` : ""}
          </span>
        </div>
        ${homeAttendanceCanUndo(session, entry) ? `<button type="button" class="home-attendance-undo" data-att-undo data-entry="${homeEscape(entry.id)}">${homeEscape(t("home_av2_undo"))}</button>` : ""}
      </div>`;
  }
  const label = t(ended ? "home_av2_finished" : "home_av2_current", {activity: ended ? activity : typeName});
  return `
    <div class="home-attendance-bar">
      <span class="home-attendance-label">${homeEscape(label)}</span>
      <div class="home-attendance-seg" role="group" aria-label="${homeEscape(label)}">
        <button type="button" data-att-record="present" data-entry="${homeEscape(entry.id)}"><span class="home-attendance-icon" aria-hidden="true">✓</span><span>${homeEscape(t("att_v2_mark_present"))}</span></button>
        <button type="button" data-att-record="absent" data-entry="${homeEscape(entry.id)}"><span class="home-attendance-icon" aria-hidden="true">×</span><span>${homeEscape(t("att_v2_mark_absent"))}</span></button>
      </div>
      ${ended ? `<button type="button" class="home-attendance-skip" data-att-skip data-entry="${homeEscape(entry.id)}" aria-label="${homeEscape(t("home_av2_dismiss"))}">×</button>` : ""}
    </div>`;
}

document.addEventListener("click", event => {
  if (event.target.closest("[data-att-retry]")) return invalidateHomeAttendance();
  const record = event.target.closest("[data-att-record]");
  if (record) return recordHomeAttendance(record.dataset.entry, record.dataset.attRecord);

  const undo = event.target.closest("[data-att-undo]");
  if (undo) return undoHomeAttendance(undo.dataset.entry);

  const skip = event.target.closest("[data-att-skip]");
  if (skip) return skipHomeAttendance(skip.dataset.entry);

  const setParity = event.target.closest("[data-home-parity-set]");
  if (setParity) return setCurrentWeekParity(setParity.dataset.homeParitySet);

  if (event.target.closest("[data-home-parity-fix]")) {
    const current = getWeekParityForDate(new Date());
    const next = current === "odd" ? "even" : "odd";
    const name = homeIsEn()
      ? (next === "odd" ? "odd" : "even")
      : (next === "odd" ? "impară" : "pară");
    const question = homeIsEn()
      ? `Set the current week as ${name}?`
      : `Setezi săptămâna curentă ca ${name}?`;

    if (confirm(question)) setCurrentWeekParity(next);
  }
});
// iOS: previne decalajul paginii dupa tastatura
document.addEventListener("focusout", () => {
  setTimeout(() => {
    const active = document.activeElement;

    if (!active || !/INPUT|TEXTAREA|SELECT/.test(active.tagName)) {
      window.scrollTo(0, 0);
    }
  }, 120);
});

// iOS: mentine butoanele din modale deasupra tastaturii
(function setupKeyboardAwareModals() {
  const viewport = window.visualViewport;
  if (!viewport) return;

  const root = document.documentElement;

  function updateKeyboard() {
    const keyboardHeight = Math.max(
      0,
      window.innerHeight - viewport.height - viewport.offsetTop
    );

    root.style.setProperty("--kb-height", `${Math.round(keyboardHeight)}px`);
    root.classList.toggle("keyboard-open", keyboardHeight > 80);
  }

  viewport.addEventListener("resize", updateKeyboard);
  viewport.addEventListener("scroll", updateKeyboard);
  updateKeyboard();

  document.addEventListener("focusin", (event) => {
    const field = event.target;

    if (!field.closest || !field.closest(".modal")) return;

    setTimeout(() => {
      field.scrollIntoView({
        block: "center",
        behavior: "smooth"
      });
    }, 320);
  });
})();