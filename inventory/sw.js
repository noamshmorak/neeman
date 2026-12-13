/* עבודה בלי קליטה: כל קבצי התוכנה נשמרים בטלפון בגרסה אחת, ומוגשים מהעותק השמור (מהר, וגם בקליטה חלשה או בלי קליטה).
   כל הקבצים מאותה גרסה, כך שלעולם לא נפתח קובץ חדש עם קובץ ישן.
   עדכון: CACHE הוא טביעת האצבע של כל הקבצים (node tools/stamp.js). כשמשהו משתנה, הדפדפן מוריד את sw.js החדש,
   שומר את כל הקבצים מחדש בגרסה החדשה, והדף מציג "יש גרסה חדשה" עם כפתור לרענון. */
const CACHE = "neeman-inventory-00bafe0ec330";
const FILES = ["./", "index.html", "style.css", "app.js", "logic.js", "manifest.json", "icon-192.png", "icon-512.png", "lib/xlsx.full.min.js", "lib/jspdf.umd.min.js", "lib/zxing.min.js", "fonts/heebo-hebrew.woff2", "fonts/heebo-latin.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("neeman-inventory-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url), base = new URL("./", location.href).pathname;
  if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const rel = u.pathname.slice(base.length), key = r.mode === "navigate" || rel === "" ? "index.html" : rel;
  if (key === "sw.js") return;
  e.respondWith(caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit || fetch(r)));
});
