/* Orbivyx 31.4 — device-local visual effects preferences. */
(() => {
  "use strict";
  const root = document.documentElement;
  const key = "orbivyx_visual_effects";
  const valid = ["auto", "full", "eco"];
  const narrowTouch = window.matchMedia("(max-width: 859px) and (hover: none)");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const select = document.getElementById("orbivyx-visual-effects");
  let preference = "auto";
  try {
    const saved = localStorage.getItem(key);
    if (valid.includes(saved)) preference = saved;
  } catch { /* Optional, device-local preference. */ }

  function effective() {
    // Always respect the OS accessibility preference.
    if (reduced.matches || preference === "eco") return "eco";
    if (preference === "full") return "full";
    const memory = Number(navigator.deviceMemory);
    return narrowTouch.matches || (memory > 0 && memory <= 4) ? "eco" : "full";
  }
  function labels() {
    if (!select) return;
    const en = root.lang === "en";
    document.getElementById("orbivyx-visual-label").textContent = en ? "Visual effects" : "Efecte vizuale";
    const options = en ? ["Automatic", "Full", "Economy"] : ["Automat", "Complete", "Economic"];
    Array.from(select.options).forEach((option, i) => { option.textContent = options[i]; });
    select.value = preference;
    const mode = effective();
    document.getElementById("orbivyx-visual-hint").textContent = mode === "eco"
      ? (en ? "Active: lighter graphics and fewer continuous effects." : "Activ: grafică mai ușoară, mai puține efecte continue.")
      : (en ? "Active: all theme effects." : "Activ: toate efectele temei.");
  }
  function apply() {
    const mode = effective(), changed = root.dataset.visualPerformance !== mode;
    root.dataset.visualPerformance = mode;
    labels();
    if (changed) document.dispatchEvent(new CustomEvent("orbivyx-visual-change"));
  }
  if (select) {
    select.addEventListener("change", () => {
      if (!valid.includes(select.value)) return;
      preference = select.value;
      try { localStorage.setItem(key, preference); } catch {}
      apply();
    });
    new MutationObserver(labels).observe(root, { attributes: true, attributeFilter: ["lang"] });
  }
  for (const media of [narrowTouch, reduced]) {
    if (media.addEventListener) media.addEventListener("change", apply);
    else media.addListener?.(apply);
  }
  apply();

  // Local diagnostics only: aggregate counts, no URLs, credentials or user data.
  window.OrbivyxPerformance = Object.freeze({
    snapshot() {
      const resources = performance.getEntriesByType("resource");
      const local = resources.map(r => { try { return new URL(r.name); } catch { return null; } }).filter(Boolean);
      const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
      const result = {
        visualMode: effective(),
        preference,
        domNodes: document.getElementsByTagName("*").length,
        runningAnimations: animations.filter(a => a.playState === "running").length,
        runningInfiniteAnimations: animations.filter(a => a.playState === "running" && a.effect?.getTiming().iterations === Infinity).length,
        optionalLibraryRequests: resources.filter(r => /chart\.js|jspdf|opencv\.js/i.test(r.name)).length,
        apiRequests: local.filter(u => u.origin === window.location.origin && /^\/(?:api|auth)(?:\/|$)/.test(u.pathname)).length,
        shopOfferRequests: local.filter(u => u.origin === window.location.origin && /^\/api\/wallet\/(?:packages|pro-plans)$/.test(u.pathname)).length,
        historyRequests: local.filter(u => u.origin === window.location.origin && u.pathname === "/api/wallet/transactions").length
      };
      console.table(result);
      return result;
    }
  });
})();
