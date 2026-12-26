/* Orbivyx Campus release notice. Never reload while the user is editing. */
(() => {
  "use strict";
  if (!("serviceWorker" in navigator)) return;
  const serviceWorker = navigator.serviceWorker;
  const pageRelease = "performance-31.4";
  let registration, lastCheck = 0, checking = false, offeredRelease = "";
  let banner, title, reload, dismiss;
  function localize() {
    if (!banner) return;
    const en = document.documentElement.lang === "en";
    title.textContent = en ? "An update is ready" : "O versiune nouă este disponibilă";
    reload.textContent = en ? "Reload" : "Reîncarcă";
    dismiss.setAttribute("aria-label", en ? "Later" : "Mai târziu");
    dismiss.title = en ? "Later" : "Mai târziu";
  }
  function showUpdate(release) {
    if (!release || release === pageRelease || release === offeredRelease) return;
    offeredRelease = release;
    if (!banner) {
      banner = document.createElement("aside");
      banner.id = "orbivyx-release-notice";
      banner.innerHTML = '<span class="orn-title" role="status"></span><button type="button" class="orn-reload"></button><button type="button" class="orn-dismiss">×</button>';
      title = banner.querySelector(".orn-title");
      reload = banner.querySelector(".orn-reload");
      dismiss = banner.querySelector(".orn-dismiss");
      reload.addEventListener("click", () => window.location.reload());
      dismiss.addEventListener("click", () => { banner.hidden = true; });
      document.body.append(banner);
      new MutationObserver(localize).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    }
    localize();
    banner.hidden = false;
  }
  function askVersion() {
    serviceWorker.controller?.postMessage({ type: "ORBIVYX_SHELL_VERSION" });
  }
  serviceWorker.addEventListener("message", event => {
    if (event.source === serviceWorker.controller && event.data?.type === "ORBIVYX_SHELL_VERSION" && typeof event.data.release === "string")
      showUpdate(event.data.release);
  });
  serviceWorker.addEventListener("controllerchange", askVersion);
  async function checkForUpdate() {
    if (!registration || document.hidden || !navigator.onLine || checking || Date.now() - lastCheck < 300000) return;
    checking = true;
    lastCheck = Date.now();
    try { await registration.update(); } catch { /* Retry on a subsequent visit. */ }
    finally { checking = false; }
  }
  async function start() {
    try {
      registration = await serviceWorker.register("/sw.js", { updateViaCache: "none" });
      lastCheck = Date.now();
      askVersion();
      document.addEventListener("visibilitychange", checkForUpdate);
      window.addEventListener("focus", checkForUpdate);
    } catch { /* The website works without a worker. */ }
  }
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
})();
