/* עבודה בלי קליטה: שומר את קבצי התוכנה בטלפון.
   הדף עצמו: קודם מהרשת (כדי לקבל עדכונים), ובלי רשת מהשמור. ספריות וגופנים: מהשמור. */
const CACHE = "neeman-inventory-v1";
const FILES = ["./", "index.html", "manifest.json", "icon-192.png", "icon-512.png", "lib/xlsx.full.min.js", "lib/jspdf.umd.min.js", "lib/zxing.min.js", "fonts/heebo-hebrew.woff2", "fonts/heebo-latin.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("neeman-inventory-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url); if (u.origin !== location.origin || !u.pathname.startsWith(new URL("./", location.href).pathname)) return;
  const page = r.mode === "navigate" || u.pathname.endsWith("/") || u.pathname.endsWith("/index.html");
  if (page) {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put("index.html", cp)); } return res; })
      .catch(() => caches.match("index.html")));
  } else {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); } return res; })));
  }
});
