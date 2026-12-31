const cachePrefix = "kaipai-";
const cacheName = `${cachePrefix}v22`;
const url = path => new URL(path, self.registration.scope).href;
const home = url("./index.html");
const catalog = url("./cards-cn.json?v=22");
const required = [
  home, catalog, url("./style.css?v=22"), url("./app.js?v=22"), url("./deck.js?v=22"),
  url("./storage.js?v=22"), url("./library.js?v=22"), url("./poses.js?v=22"),
];
const extras = [
  "./moonlake.jpg", "./fonts/kaipai-serif.woff2", "./poses.svg?v=22",
  "./manifest.webmanifest", "./icons/kaipai-32.png", "./icons/kaipai-192.png",
  "./icons/kaipai-512.png", "./icons/kaipai-maskable.png",
].map(url);
const shell = [...required, ...extras];

async function validCatalog(response) {
  try {
    const data = await response.clone().json();
    const ids = new Set();
    for (const level of ["1", "2", "3", "4"]) {
      if (!Array.isArray(data[level]) || !data[level].length) return false;
      for (const card of data[level]) {
        if (!Number.isSafeInteger(card.id) || card.id < 0 || ids.has(card.id) ||
            typeof (card.textFree ?? card.text) !== "string") return false;
        ids.add(card.id);
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function download(path) {
  const response = await fetch(path, {cache:"reload"});
  if (!response.ok || (path === catalog && !await validCatalog(response))) {
    throw Error("Invalid offline resource: " + path);
  }
  return response;
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    let loaded = 0;
    // Drain large responses as they arrive to free network connections.
    // WebKit can retain an incomplete cache if installation fails mid-write.
    const responses = await Promise.all(required.map(async path => {
      const response = await download(path);
      if (path !== catalog) await response.clone().arrayBuffer();
      loaded++;
      for (const client of windows) {
        if (client.url.startsWith(self.registration.scope)) {
          client.postMessage({type:"launch-progress", loaded, total:required.length});
        }
      }
      return response;
    }));
    const cache = await caches.open(cacheName);
    await Promise.all(responses.map((response,i) => cache.put(required[i],response)));
    const stored = new Set((await cache.keys()).map(request => request.url));
    if (!required.every(path => stored.has(path))) throw Error("Incomplete offline package");
    // Existing clients may be offline by the next visit. Warm the artwork in
    // the background update, but never wait on it during a cold start.
    if (self.registration.active) {
      await Promise.race([repairExtras(), new Promise(done => setTimeout(done, 1000))]);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(cachePrefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Decorations can be slow or unavailable without blocking the first game.
// Share downloads with requests from the CSS and other open windows.
const pending = new Map();
async function fill(cache, path) {
  if (!pending.has(path)) {
    pending.set(path, download(path).then(async response => {
      await cache.put(path, response.clone());
      return response;
    }).finally(() => pending.delete(path)));
  }
  return (await pending.get(path)).clone();
}

async function repairExtras() {
  const cache = await caches.open(cacheName);
  const stored = new Set((await cache.keys()).map(request => request.url));
  await Promise.allSettled(extras.filter(path => !stored.has(path)).map(path => fill(cache, path)));
}

self.addEventListener("message", event => {
  if (event.data?.type === "cache-extras") event.waitUntil(repairExtras());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  const navigating = request.mode === "navigate";
  // The SVG fragment selects a drawing, but all drawings use one cached file.
  const path = navigating ? home : request.url.split("#", 1)[0];
  if (!shell.includes(path)) return;
  if (navigating) event.waitUntil(repairExtras());
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(path);
    if (cached && (path !== catalog || await validCatalog(cached))) return cached;
    if (cached) await cache.delete(path);
    return fill(cache, path);
  })());
});
