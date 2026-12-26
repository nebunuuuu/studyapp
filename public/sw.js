/* Orbivyx Campus 30.6: versioned public app shell only. */
"use strict";
const CACHE_NAME = "orbivyx-shell-campus-30.6";
const SHELL_FILES = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icons/favicon-32.png",
  "/icons/apple-touch-icon.png?v=2",
  "/style.css?v=campus-30.6",
  "/themes.css?v=campus-30.6",
  "/shop.css?v=campus-30.6",
  "/smart-schedule.css?v=campus-30.6",
  "/attendance-v2.css?v=campus-30.6",
  "/course-hub.css?v=campus-30.6",
  "/grade-planner.css?v=campus-30.6",
  "/pwa-install.js?v=campus-30.6",
  "/schedule-sharing-ui.css?v=campus-30.6",
  "/campus-release.css?v=campus-30.6",
  "/i18n.js?v=campus-30.6",
  "/themes.js?v=campus-30.6",
  "/grading-engine.js?v=campus-30.6",
  "/app.js?v=campus-30.6",
  "/ui-rebuild.js?v=campus-30.6",
  "/smart-schedule.js?v=campus-30.6",
  "/schedule-sharing-ui.js?v=campus-30.6",
  "/attendance-v2.js?v=campus-30.6",
  "/grade-planner.js?v=campus-30.6",
  "/grade-planner-ui.js?v=campus-30.6",
  "/course-hub.js?v=campus-30.6",
  "/campus-release.js?v=campus-30.6",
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
    event.source?.postMessage({ type: "ORBIVYX_SHELL_VERSION", release: "campus-30.6" });
  }
});
