/* Orbivyx Offline 32.1: versioned public app shell only. */
"use strict";
const CACHE_NAME = "orbivyx-shell-market-35.2.1";
const SHELL_FILES = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icons/favicon-32.png",
  "/icons/apple-touch-icon.png?v=2",
  "/style.css?v=market-35.2.1",
  "/themes.css?v=market-35.2.1",
  "/shop.css?v=market-35.2.1",
  "/smart-schedule.css?v=market-35.2.1",
  "/attendance-v2.css?v=market-35.2.1",
  "/course-hub.css?v=market-35.2.1",
  "/grade-planner.css?v=market-35.2.1",
  "/pwa-install.js?v=market-35.2.1",
  "/schedule-sharing-ui.css?v=market-35.2.1",
  "/campus-release.css?v=market-35.2.1",
  "/performance-mode.css?v=market-35.2.1",
  "/offline-mode.css?v=market-35.2.1",
  "/math-studio.css?v=market-35.2.1",
  "/exam-center.css?v=market-35.2.1",
  "/orbivyx-polish.css?v=market-35.2.1",
  "/mythic-themes.css?v=market-35.2.1",
  "/mythic-motion.css?v=market-35.2.1",
  "/orbit-market.css?v=market-35.2.1",
  "/icons/mythic-aurora.svg?v=market-35.2.1",
  "/icons/mythic-solstice.svg?v=market-35.2.1",
  "/icons/mythic-lucid.svg?v=market-35.2.1",
  "/icons/mythic-aqua.svg?v=market-35.2.1",
  "/i18n.js?v=market-35.2.1",
  "/performance-mode.js?v=market-35.2.1",
  "/mythic-motion.js?v=market-35.2.1",
  "/themes.js?v=market-35.2.1",
  "/grading-engine.js?v=market-35.2.1",
  "/performance-loader.js?v=market-35.2.1",
  "/offline-campus-model.js?v=market-35.2.1",
  "/offline-store.js?v=market-35.2.1",
  "/offline-outbox.js?v=market-35.2.1",
  "/offline-edit.js?v=market-35.2.1",
  "/offline-mode.js?v=market-35.2.1",
  "/offline-campus.js?v=market-35.2.1",
  "/course-customization.js?v=market-35.2.1",
  "/app.js?v=market-35.2.1",
  "/ui-rebuild.js?v=market-35.2.1",
  "/smart-schedule.js?v=market-35.2.1",
  "/schedule-sharing-ui.js?v=market-35.2.1",
  "/attendance-v2.js?v=market-35.2.1",
  "/grade-planner.js?v=market-35.2.1",
  "/grade-planner-ui.js?v=market-35.2.1",
  "/course-hub.js?v=market-35.2.1",
  "/math-studio-engine.js?v=market-35.2.1",
  "/math-notebook-cloud.js?v=market-35.2.1",
  "/semester-pass-ui.js?v=market-35.2.1",
  "/math-studio.js?v=market-35.2.1",
  "/exam-center-model.js?v=market-35.2.1",
  "/exam-center.js?v=market-35.2.1",
  "/orbivyx-polish.js?v=market-35.2.1",
  "/orbit-market-purchase.js?v=market-35.2.1",
  "/campus-release.js?v=market-35.2.1",
  "/icons/icon-192.png",
  "/icons/icon-512.png"
];
const STATIC_URLS = new Set(SHELL_FILES.filter(path => path !== "/" && path !== "/index.html"));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_FILES.map(path => new Request(new URL(path, self.location.origin), { cache: "reload", credentials: "same-origin" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("orbivyx-shell-") && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Let OAuth navigation and redirects go directly through the browser.
  if (request.mode === "navigate" && /^\/auth(?:\/|$)/.test(url.pathname)) return;
  if (/^\/(?:api|auth)(?:\/|$)/.test(url.pathname)) {
    // Never serve or persist personal data via Cache Storage.
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() =>
      new Response(JSON.stringify({ error: "Fără conexiune la server. Reconectează-te la rețea." }), {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Orbivyx-Offline": "1" }
      })
    ));
    return;
  }
  if (request.method !== "GET") return;
  if (request.mode === "navigate" && !url.search && (url.pathname === "/" || url.pathname === "/index.html")) {
    // Online navigation sees the latest HTML, offline fallback is this worker's shell.
    event.respondWith(fetch(request, { cache: "no-cache" }).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(new URL("/index.html", self.location.origin).href)) ||
        new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }));
    return;
  }
  if (!STATIC_URLS.has(url.pathname + url.search)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(request)) || fetch(request);
  })());
});

self.addEventListener("message", event => {
  if (event.data?.type === "ORBIVYX_SHELL_VERSION") {
    event.source?.postMessage({ type: "ORBIVYX_SHELL_VERSION", release: "market-35.2.1" });
  }
});
