/* ================= PWA INSTALL ================= */

(() => {
  "use strict";

  let deferredPrompt = null;
  let installed = false;
  let showTimer = null;

  const DISMISS_KEY = "orbivyx_install_dismissed";
  const DISMISS_DURATION = 7 * 24 * 60 * 60 * 1000;

  const standalone = window.matchMedia(
    "(display-mode: standalone)"
  );

  function isStandalone() {
    return standalone.matches ||
      navigator.standalone === true;
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" &&
       navigator.maxTouchPoints > 1);
  }

  function wasDismissed() {
    try {
      const timestamp = Number(
        localStorage.getItem(DISMISS_KEY) || 0
      );

      return Date.now() - timestamp < DISMISS_DURATION;
    } catch {
      return false;
    }
  }

  function hideBanner() {
    clearTimeout(showTimer);
    showTimer = null;

    const banner = document.getElementById("pwa-install-banner");
    if (banner) banner.hidden = true;
  }

  function dismissBanner() {
    try {
      localStorage.setItem(DISMISS_KEY, Date.now().toString());
    } catch {}

    hideBanner();
  }
function isOnboardingActive() {
  const card = document.getElementById("onboarding-home-card");
  const modal = document.getElementById("modal-onboarding-flow");

  return Boolean(
    (card && !card.classList.contains("hidden")) ||
    (modal && !modal.classList.contains("hidden"))
  );
}
  function canShowBanner() {
    const app = document.getElementById("app");

    return Boolean(
      app &&
      !app.classList.contains("hidden") &&
      !installed &&
      !isStandalone() &&
      !wasDismissed() &&
      !isOnboardingActive() &&
      (deferredPrompt || isIOS())
    );
  }
  function updateSettingsInstall() {
  const section = document.getElementById(
    "pwa-settings-section"
  );

  if (!section) return;

  section.hidden =
    installed ||
    isStandalone() ||
    !(deferredPrompt || isIOS());
}
  function updateBanner() {
    updateSettingsInstall();
    const banner = document.getElementById("pwa-install-banner");

    if (!banner) return;

    if (!canShowBanner()) {
      hideBanner();
      return;
    }

    if (!banner.hidden || showTimer !== null) return;

    showTimer = setTimeout(() => {
      showTimer = null;

      if (canShowBanner()) {
        banner.hidden = false;
      }
    }, 4000);
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    updateBanner();
  });

  window.addEventListener("appinstalled", () => {
    installed = true;
    deferredPrompt = null;
    hideBanner();
    updateSettingsInstall();
  });

  async function installApp() {
    if (isStandalone() || installed) {
      hideBanner();
      return;
    }

    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      updateSettingsInstall();

      hideBanner();

      try {
        await promptEvent.prompt();

        const result = await promptEvent.userChoice;

        if (result.outcome === "accepted") {
          installed = true;
          hideBanner();
        } else {
          dismissBanner();
        }
      } catch (error) {
        console.warn("Orbivyx PWA install:", error);
        hideBanner();
      }

      return;
    }

    if (isIOS()) {
  const dialog = document.getElementById("pwa-ios-dialog");

  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}
  }

  function init() {
    document.getElementById("pwa-settings-install-btn")
  ?.addEventListener("click", installApp);
    const app = document.getElementById("app");
    const installBtn = document.getElementById("pwa-install-btn");
    const dismissBtn = document.getElementById("pwa-dismiss-btn");

    if (!app || !installBtn || !dismissBtn) return;

    installBtn.addEventListener("click", installApp);
    dismissBtn.addEventListener("click", dismissBanner);

    const observer = new MutationObserver(updateBanner);

    observer.observe(app, {
      attributes: true,
      attributeFilter: ["class"]
    })
    const onboardingObserver = new MutationObserver(updateBanner);

onboardingObserver.observe(
  document.getElementById("tab-home"),
  {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"]
  }
);

const onboardingModal = document.getElementById(
  "modal-onboarding-flow"
);

if (onboardingModal) {
  onboardingObserver.observe(onboardingModal, {
    attributes: true,
    attributeFilter: ["class"]
  });
};

    standalone.addEventListener?.("change", updateBanner);

    updateBanner();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();