// 오프라인에서도 마지막으로 받은 호를 볼 수 있게 한다. 자료·잠금 정보는 새것 먼저, 글꼴·사진은 저장된 것 먼저.
const SHELL = "tbh-shell-202612171830";
const STATIC = "tbh-static-v1";
const FILES = ["./", "index.html", "app.css", "app.js", "manifest.webmanifest", "vendor/fonts.css",
  "vendor/photoswipe/photoswipe.css", "vendor/photoswipe/photoswipe.esm.min.js"];

self.addEventListener("install", (e) => {
  // HTTP 캐시(깃허브 10분)를 건너뛰고 새 판을 받는다
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== STATIC).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 화면 파일과 자료는 네트워크 먼저(새 판이 바로 보이게). 3.5초 안에 안 오면 저장된 것을 보여 주고, 끊기면 저장된 것.
// 사진·글꼴은 바뀌지 않으므로 저장된 것 먼저.
function fresh(req) {
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((got) => {
    // 페이지 열기 요청에 ‘넘겨받은’ 응답을 그대로 주면 브라우저가 막으므로 새 응답으로 감싼다
    const res = got.redirected ? new Response(got.body, { status: got.status, statusText: got.statusText, headers: got.headers }) : got;
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(req, copy));
    }
    return res;
  });
  const fallback = () => caches.match(req).then((hit) => hit || Promise.reject(new Error("offline")));
  const slow = new Promise((resolve) => setTimeout(resolve, 3500)).then(() => caches.match(req));
  return Promise.race([net.catch(fallback), slow.then((hit) => hit || net.catch(fallback))]);
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (/\/(i\/|vendor\/fonts\/)/.test(url.pathname)) {
    e.respondWith(caches.open(STATIC).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
  } else {
    e.respondWith(fresh(e.request));
  }
});
