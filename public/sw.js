/* Orbivyx Performance 31.4: versioned public app shell only. */
"use strict";
const CACHE_NAME = "orbivyx-shell-performance-31.4";
const SHELL_FILES = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icons/favicon-32.png",
  "/icons/apple-touch-icon.png?v=2",
  "/style.css?v=performance-31.4",
  "/themes.css?v=performance-31.4",
  "/shop.css?v=performance-31.4",
  "/smart-schedule.css?v=performance-31.4",
  "/attendance-v2.css?v=performance-31.4",
  "/course-hub.css?v=performance-31.4",
  "/grade-planner.css?v=performance-31.4",
  "/pwa-install.js?v=performance-31.4",
  "/schedule-sharing-ui.css?v=performance-31.4",
  "/campus-release.css?v=performance-31.4",
  "/performance-mode.css?v=performance-31.4",
  "/i18n.js?v=performance-31.4",
  "/performance-mode.js?v=performance-31.4",
  "/themes.js?v=performance-31.4",
  "/grading-engine.js?v=performance-31.4",
  "/performance-loader.js?v=performance-31.4",
  "/app.js?v=performance-31.4",
  "/ui-rebuild.js?v=performance-31.4",
  "/smart-schedule.js?v=performance-31.4",
  "/schedule-sharing-ui.js?v=performance-31.4",
  "/attendance-v2.js?v=performance-31.4",
  "/grade-planner.js?v=performance-31.4",
  "/grade-planner-ui.js?v=performance-31.4",
  "/course-hub.js?v=performance-31.4",
  "/campus-release.js?v=performance-31.4",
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
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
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
    event.source?.postMessage({ type: "ORBIVYX_SHELL_VERSION", release: "performance-31.4" });
  }
});
