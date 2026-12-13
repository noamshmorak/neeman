/* עבודה בלי קליטה: שומר את קבצי התוכנה בטלפון.
   קבצי התוכנה (הדף, app.js, logic.js): קודם מהרשת, כדי לקבל עדכונים, ובלי רשת מהשמור.
   ספריות וגופנים (lib/, fonts/): מהשמור. כשמחליפים אחד מהם, מעלים את CACHE לגרסה שבשורה VERSION ב-lib/CHECKSUMS.txt
   (הבדיקה test/logic.test.js נכשלת אם שכחו), ואז הטלפונים מורידים את החדש. */
const CACHE = "neeman-inventory-2026-12-14";
const FILES = ["./", "index.html", "app.js", "logic.js", "manifest.json", "icon-192.png", "icon-512.png", "lib/xlsx.full.min.js", "lib/jspdf.umd.min.js", "lib/zxing.min.js", "fonts/heebo-hebrew.woff2", "fonts/heebo-latin.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("neeman-inventory-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url), base = new URL("./", location.href).pathname;
  if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const rel = u.pathname.slice(base.length);
  if (/^(lib|fonts)\//.test(rel)) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); } return res; })));
  } else {
    const key = r.mode === "navigate" || rel === "" ? "index.html" : rel;
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(key, cp)); } return res; })
      .catch(() => caches.match(key).then(hit => hit || caches.match(r, { ignoreSearch: true }))));
  }
});
