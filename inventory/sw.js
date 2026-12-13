/* עבודה בלי קליטה: שומר את קבצי התוכנה בטלפון.
   קבצי התוכנה (הדף, app.js, logic.js): קודם מהרשת, כדי לקבל עדכונים, ובלי רשת מהשמור.
   ספריות וגופנים (lib/, fonts/): מהשמור. כשמחליפים אחד מהם, מעדכנים את הטביעה ב-lib/CHECKSUMS.txt, מחשבים מחדש את VERSION
   ומעתיקים אותו ל-CACHE (הבדיקה test/logic.test.js מחשבת ונכשלת אם שכחו), ואז הטלפונים מורידים את החדש.
   קליטה חלשה: אם הרשת לא עונה תוך 3 שניות (לדף) או שנייה וחצי (לשאר הקבצים), נפתח העותק השמור, והעדכון מהרשת נשמר לפעם הבאה. */
const CACHE = "neeman-inventory-c0c66896ca5c";
const FILES = ["./", "index.html", "app.js", "logic.js", "manifest.json", "icon-192.png", "icon-512.png", "lib/xlsx.full.min.js", "lib/jspdf.umd.min.js", "lib/zxing.min.js", "fonts/heebo-hebrew.woff2", "fonts/heebo-latin.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("neeman-inventory-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
let slowUntil = 0;
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url), base = new URL("./", location.href).pathname;
  if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const rel = u.pathname.slice(base.length);
  if (/^(lib|fonts)\//.test(rel)) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); } return res; })));
  } else {
    const key = r.mode === "navigate" || rel === "" ? "index.html" : rel;
    const fromCache = () => caches.match(key).then(hit => hit || caches.match(r, { ignoreSearch: true }));
    const net = fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(key, cp)); } return res; });
    const nav = r.mode === "navigate";
    // the page itself came from the saved copy because the network was slow: its other files come from there too, at once (and match it)
    if (!nav && Date.now() < slowUntil) { e.respondWith(fromCache().then(hit => hit || net)); return; }
    const slow = new Promise(ok => setTimeout(ok, nav ? 3000 : 1500)) /* the browser may restart this worker and forget slowUntil: every file has its own limit too */.then(() => { if (nav) slowUntil = Date.now() + 60000; return fromCache(); });
    e.respondWith(Promise.race([net.catch(() => { if (nav) slowUntil = Date.now() + 60000; return fromCache(); }), slow.then(hit => hit || net)]).then(res => res || net));
  }
});
