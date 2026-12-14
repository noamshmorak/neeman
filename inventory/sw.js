/* עבודה בלי קליטה: כל קבצי התוכנה נשמרים בטלפון בגרסה אחת, ומוגשים מהעותק השמור (מהר, וגם בקליטה חלשה או בלי קליטה).
   CACHE ו-HASHES נכתבים ב-node tools/stamp.js. בהתקנה כל קובץ נבדק מול הטביעה שלו: אם השרת הגיש קובץ מגרסה אחרת,
   ההתקנה נכשלת והדפדפן ינסה שוב אחר כך. הגרסה החדשה לא נכנסת לבד: הדף מציג "יש גרסה חדשה", ורק בלחיצה על "רענן עכשיו"
   היא נכנסת והדף נטען מחדש. כך דף פתוח לעולם לא מקבל קובץ מגרסה אחרת (גם לא קובץ שנטען מאוחר, כמו ספריית המצלמה). */
const CACHE = "neeman-inventory-afe38005a794";
const HASHES = {"index.html":"2c0d902cb5d1f4d02c40e2c6a3cfff6ca46b17913c2c4913782b90b3473e5b3f","style.css":"a856dcb90c1e1cd3d9dbe92615dcdb35886f1cd61d70cdd029a6412c8092d366","app.js":"5dd426f9a24d4f7d22b8c7548b7d1c2d96e1ee6703e5d62b3eb26ca3d1aabfb8","logic.js":"fbed16e346f4d07ed3a7968d21d4c985f857e27d94f6f70366bb1da833f5eba5","manifest.json":"11e0199e1bc241be6754acdb81f0a88104e910d9d0afb92302c98a215f62eba0","icon-192.png":"cd988c4c9ee51ae5280fd13ff71b1481837808e2cd94fe2e68bd105ca9a39b73","icon-512.png":"e5cdfd3cdebadbfae41916a5dbffb73b441c05609644734851dd4e35b2e462d9","lib/xlsx.full.min.js":"cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41","lib/jspdf.umd.min.js":"e6551fcdc32f09d6853b2c5126d18d01d9447e0da618a41a11ebeee0f6c20d54","lib/zxing.min.js":"3ede94153fb0c5b67a12d7adff6decd827c2b22714fdc6faecf27a8f20937ea6","fonts/heebo-hebrew.woff2":"f1f7cfaef59431c7b391df81fb05520273303840bbe917213a2ab9f41b839675","fonts/heebo-latin.woff2":"50dae2e12dae22c920388023e35aaebcd1e1d27bbe915c83d64210377e083e60"};
const FILES = Object.keys(HASHES);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
self.addEventListener("install", e => {
  let mine = false; // only a cache this install opened may be deleted when it fails: never the one the phone works from now
  e.waitUntil((async () => {
    const got = await Promise.all(FILES.map(async f => {
      const res = await fetch(new Request(f, { cache: "reload" }));
      if (!res.ok) throw new Error("missing " + f);
      const body = await res.clone().arrayBuffer();
      if (hex(await crypto.subtle.digest("SHA-256", body)) !== HASHES[f]) throw new Error("other version " + f);
      return [f, res];
    }));
    // a cache of this exact version may already exist but be partial (an earlier install was cut off): fill it with every file that was just downloaded and checked.
    // Only a cache created here is deleted when this fails; an existing one is never deleted.
    mine = !(await caches.has(CACHE)); const c = await caches.open(CACHE);
    await Promise.all(got.map(([f, res]) => c.put(f, res)));
  })().catch(async err => { if (mine) await caches.delete(CACHE); throw err; }));
});
self.addEventListener("message", e => { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("neeman-inventory-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url), base = new URL("./", location.href).pathname;
  if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const rel = u.pathname.slice(base.length), key = r.mode === "navigate" || rel === "" ? "index.html" : rel;
  if (key === "sw.js") return;
  e.respondWith(caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit || fetch(r)));
});
