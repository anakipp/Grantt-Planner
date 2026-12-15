// Schedule Sheet service worker.
//
// - The app itself (index.html, css/, js/) is fetched NETWORK-FIRST: when you're online
//   you always get the latest version from GitHub Pages, so updates show up without any
//   manual step. When offline, the last cached copy is used.
// - Icons and the manifest are CACHE-FIRST (they rarely change).
//
// You only need to bump CACHE if you change the icons or manifest.
const CACHE = "schedule-sheet-v5";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./css/app.css",
  "./js/util.js",
  "./js/state.js",
  "./js/ui.js",
  "./js/sheet.js",
  "./js/details.js",
  "./js/overview.js",
  "./js/team.js",
  "./js/board.js",
  "./js/dialogs.js",
  "./js/io.js",
  "./js/commands.js",
  "./js/main.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isPage(req) {
  if (req.mode === "navigate") return true;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return false;
  return /(\/|\.html|\.js|\.css)$/.test(url.pathname);
}

function putInCache(req, res) {
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  if (isPage(e.request)) {
    // Network first, fall back to cache when offline.
    e.respondWith(
      fetch(e.request, { cache: "no-cache" })
        .then((res) => putInCache(e.request, res))
        .catch(() =>
          caches
            .match(e.request, { ignoreSearch: true })
            .then((hit) => hit || caches.match("./index.html")),
        ),
    );
    return;
  }
  // Cache first for static assets.
  e.respondWith(
    caches
      .match(e.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(e.request).then((res) => putInCache(e.request, res)))
      .catch(() => caches.match("./index.html")),
  );
});
