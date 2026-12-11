// ׳©׳•׳׳¨ ׳¢׳•׳×׳§ ׳›׳“׳™ ׳©׳”׳׳₪׳׳™׳§׳¦׳™׳” ׳×׳™׳₪׳×׳— ׳’׳ ׳‘׳׳™ ׳׳™׳ ׳˜׳¨׳ ׳˜. ׳›׳©׳™׳© ׳¨׳©׳×, ׳×׳׳™׳“ ׳׳‘׳™׳׳™׳ ׳׳× ׳”׳—׳“׳©
const CACHE = "reality-mask-v2";

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(c => c.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
