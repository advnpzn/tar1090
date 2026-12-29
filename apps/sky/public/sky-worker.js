// Only cache this build's UI. Never intercept observations, API calls or map tiles.
const scope = new URL(self.registration.scope);
const cacheName = "sky-shell-" + scope.pathname;
const shell = scope.href;
const assets = new URL("sky-assets/", scope).href;
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  const page = request.mode === "navigate" && url.pathname === scope.pathname;
  if (!page && !url.href.startsWith(assets)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const key = page ? shell : request;
      if (!page) {
        const hit = await cache.match(key);
        if (hit) return hit;
      }
      try {
        const response = await fetch(request);
        if (response.ok && !response.redirected) {
          const clone = response.clone();
          if (
            !page ||
            (await response.clone().text()).includes("./sky-assets/")
          ) {
            await cache.put(key, clone).catch(() => {});
          }
        }
        return response;
      } catch (error) {
        const previous = await cache.match(key);
        if (previous) return previous;
        throw error;
      }
    })(),
  );
});
