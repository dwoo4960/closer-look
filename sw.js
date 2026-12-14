// 오프라인에서도 마지막으로 받은 호를 볼 수 있게 한다. 자료·잠금 정보는 새것 먼저, 글꼴·사진은 저장된 것 먼저.
const SHELL = "tbh-shell-202612150107";
const STATIC = "tbh-static-v1";
const FILES = ["./", "index.html", "app.css", "app.js", "manifest.webmanifest", "vendor/fonts.css",
  "vendor/photoswipe/photoswipe.css", "vendor/photoswipe/photoswipe.esm.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== STATIC).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const path = url.pathname;
  if (/\/(data\.bin|lock\.json)$/.test(path)) {
    e.respondWith(fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
  } else if (/\/(i\/|vendor\/fonts\/)/.test(path)) {
    e.respondWith(caches.open(STATIC).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok) caches.open(SHELL).then((c) => c.put(e.request, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});
