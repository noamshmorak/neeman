"use strict";
/* the app could not start: say so in plain words, keep the person's data, and let them download it */
function fatal(msg, reloadOnce) {
  if (reloadOnce) { try { if (!sessionStorage.getItem("neeman-inventory-reloaded")) { sessionStorage.setItem("neeman-inventory-reloaded", "1"); location.reload(); return; } } catch (e) {} }
  const v = document.getElementById("view") || document.body; v.textContent = "";
  const box = document.createElement("div"); box.className = "panel fatal";
  const p = document.createElement("p"); p.textContent = msg + " המידע שלך שמור בטלפון. אפשר להוריד אותו כקובץ, ולנסות שוב לרענן.";
  const dl = document.createElement("button"); dl.className = "btn primary big"; dl.textContent = "הורד את המידע שלי";
  dl.onclick = () => { let data = {}; try { for (const k of Object.keys(localStorage)) if (k.startsWith("neeman-inventory-")) data[k] = localStorage.getItem(k); } catch (e) {}
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" })); a.download = "המידע-של-ספירת-מלאי.json"; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };
  const re = document.createElement("button"); re.className = "btn big"; re.textContent = "רענן"; re.onclick = () => location.reload();
  box.append(p, dl, re); v.append(box);
}
/* the app must not run inside another site's frame (clickjacking) */
if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("framed"); }
/* app.js and logic.js must come from the same version (the phone keeps both); otherwise stop with a clear message instead of a blank screen */
if (!window.LOGIC || LOGIC.API !== 5) { fatal("התוכנה באמצע עדכון.", true); throw new Error("version"); }
const { MAX_QTY, dropped, esc, norm, digits, barcodeForms, buildIndex, lookup, searchNames, matchTokens, looksLikeCode, lineKey, pickCell, validateBackup, parseQty, applyQty, fmtQty, paginate, fitText, sortLines, totals, notCounted, CAT_FIELDS, guessCols, guessHeader, catalogRows, MISSING_REASONS, MISSING_DEFAULT, MISSING_OTHER, MISSING_NOTE_MAX, missingList, missingState, MISSING_HIDDEN_MSG, putMissing } = LOGIC;
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TZ = "Asia/Jerusalem";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const fmtDate = t => new Date(t).toLocaleString("he-IL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
function toast(msg) { document.querySelectorAll(".toast").forEach(t => t.remove()); const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite"); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
const MAX_CAT_BYTES = 20 * 1024 * 1024, MAX_BAK_BYTES = 30 * 1024 * 1024, BACKUP_DAYS = 7;
const QUOTA_CHARS = 5e6, FULL_MSG = "הזיכרון של הדפדפן מלא, ולא נשמר. הורד גיבוי ומחק ספירה ישנה (לשונית ספירה ← ספירות קודמות ← מחק).";

/* ---------- storage on this device ---------- */
const DBKEY = "neeman-inventory-db-v1", CATKEY = "neeman-inventory-cat-v1", BROKENKEY = "neeman-inventory-broken";
const EMPTY = () => ({ settings: { business: "", branch: "", counter: "", continuous: false, pdfSort: "name", lastBackupAt: 0 }, counts: {}, lines: {}, deleted: [], events: [] });
let DB = EMPTY(), CAT = null; // CAT = { fname, at, rows:[{code,name}] }
let IDX = new Map(), loadProblem = "", catChars = 0;
/* damaged data that could not be put aside (no room): nothing is saved until it is downloaded, so it is never lost */
let brokenRaw = null;
/* an earlier copy that was not downloaded yet is never overwritten: then this one must be downloaded first */
function keepBroken(raw) { try { const old = localStorage.getItem(BROKENKEY); if (old === raw) return true; if (old) return false; localStorage.setItem(BROKENKEY, raw); return true; } catch (e) { return false; } }
/* stored data goes through the same check as a backup file: broken data never stops the app, and is never thrown away silently */
function load() {
  loadProblem = ""; brokenRaw = null;
  let rd = null, rc = null;
  try { rd = localStorage.getItem(DBKEY); rc = localStorage.getItem(CATKEY); } catch (e) {}
  let d = null, c = null; try { d = rd ? JSON.parse(rd) : null; } catch (e) {} try { c = rc ? JSON.parse(rc) : null; } catch (e) {}
  // no try here: if the check itself fails it is a bug in the app, not bad data. Then the app stops with a message and touches nothing.
  const v = validateBackup({ app: "neeman-inventory", db: d || EMPTY(), cat: c });
  const lost = v ? dropped(v.stats) : 0;
  const bad = (rd && (!d || !v)) || (rc && !(v && v.cat)) || lost > 0;
  DB = v ? { ...EMPTY(), ...v.db, settings: { ...EMPTY().settings, ...v.db.settings } } : EMPTY();
  CAT = v ? v.cat : null;
  IDX = CAT ? buildIndex(CAT.rows) : new Map(); catChars = rc && CAT ? rc.length : 0;
  if (bad) {
    const raw = JSON.stringify({ app: "neeman-inventory-broken", db: rd, cat: rc });
    if (keepBroken(raw)) {
      loadProblem = d && v && lost ? `${lost} פריטים פגומים הוסרו מהמידע השמור. עותק של המידע המקורי נשמר בצד (הגדרות ← גיבוי).` : "המידע השמור בטלפון היה פגום. עותק שלו נשמר בצד (הגדרות ← גיבוי), ומה שהיה תקין נשאר. אם יש לך גיבוי, אפשר לשחזר אותו.";
      save(); saveCat();
    } else { brokenRaw = raw; loadProblem = "המידע השמור בטלפון פגום, ואין איפה לשמור עותק שלו (אין מקום, או שיש כבר עותק פגום קודם). הורד אותו לפני שממשיכים, כדי שלא יאבד."; }
  } else if (v && v.stats.merged) save(); // lines of an older version moved to their new keys
}
function save() {
  if (brokenRaw) { toast("קודם הורד את המידע הפגום (הכפתור בראש המסך)."); return false; }
  try { localStorage.setItem(DBKEY, JSON.stringify(DB)); return true; } catch (e) { toast(FULL_MSG); return false; }
}
function saveCat() {
  if (brokenRaw) { toast("קודם הורד את המידע הפגום (הכפתור בראש המסך)."); return false; }
  try { if (CAT) { const t = JSON.stringify(CAT); localStorage.setItem(CATKEY, t); catChars = t.length; } else { localStorage.removeItem(CATKEY); catChars = 0; } return true; } catch (e) { toast("הקטלוג גדול מדי לזיכרון של הדפדפן, ולא נשמר. מחק ספירות ישנות ונסה שוב."); return false; }
}
/* change DB, save, and undo the change in memory when saving failed. Returns true when saved. */
function commit(change) { const before = JSON.stringify(DB); change(); if (save()) return true; DB = JSON.parse(before); return false; }
function logEvent(type, detail) { (DB.events ||= []).push({ type, at: Date.now(), by: DB.settings.counter || "", detail: String(detail || "").slice(0, 300) }); DB.events = DB.events.slice(-500); }
/* how full the browser's storage is, roughly (about 5 million characters for each site address) */
const usedPct = () => { let other = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== DBKEY && k !== CATKEY) other += (localStorage.getItem(k) || "").length + k.length; } } catch (e) {} return Math.round((JSON.stringify(DB).length + catChars + other) / QUOTA_CHARS * 100); };
const openCount = () => Object.values(DB.counts).find(c => c.status === "open") || null;
const linesOf = cid => Object.values(DB.lines).filter(l => l.countId === cid);
try { navigator.storage?.persist?.(); } catch (e) {}

/* the app open in two windows: the last one to save would erase the other's lines */
let otherWindow = false, updateReady = false, staleVersion = false, pendingRender = false;
/* a redraw from a background event (another window, a new version) must never erase unsaved work: wait until nothing is open or typed */
function renderSoon() { if (busy()) pendingRender = true; else render(); }
function flushRender() { setTimeout(() => { if (pendingRender && !busy()) render(); }, 0); }
["input", "change", "focusout", "click"].forEach(t => document.addEventListener(t, flushRender));
const OW_NOTE = `<div class="note bad" id="ow">התוכנה פתוחה גם בחלון או בלשונית אחרת. סגור אחד מהם, אחרת שורות עלולות להימחק.</div>`;
try {
  const bc = new BroadcastChannel("neeman-inventory");
  const mark = v => {
    if (otherWindow === v) return;
    otherWindow = v;
    if (busy()) { // no redraw: show or hide the warning in place
      pendingRender = true;
      if (v) { if (!$("#ow")) $("#view")?.insertAdjacentHTML("afterbegin", OW_NOTE); } else $("#ow")?.remove();
    } else render();
  };
  bc.onmessage = e => { if (e.data === "hello") { bc.postMessage("here"); mark(true); } else if (e.data === "here") mark(true); else if (e.data === "bye") mark(false); };
  bc.postMessage("hello");
  addEventListener("pagehide", () => { try { bc.postMessage("bye"); } catch (e) {} });
} catch (e) {}

/* ---------- routing ---------- */
const VIEWS = ["count", "list", "summary", "setup"];
let view = "count";
function route() {
  const h = location.hash.slice(1); view = VIEWS.includes(h) ? h : "count";
  document.querySelectorAll("#tabs a").forEach(a => { const on = a.dataset.v === view; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  render();
}
addEventListener("hashchange", route);
function go(v) { if (location.hash !== "#" + v) location.hash = v; else route(); }
/* the person is in the middle of something that a reload would erase: an open card, the catalog column mapping, the camera,
   or details typed in the settings and not saved yet */
function settingsDirty() { // compared with what was drawn (defaultValue), not with DB.settings: another window may have saved newer details
  return ["#sBus", "#sBr", "#sCnt"].some(id => { const e = $(id); return !!e && e.value.trim() !== (e.defaultValue || "").trim(); });
}
/* a reason note typed in "לא נספרו" and not saved yet (the change event comes only when the field is left), or a search typed in #q */
function typedNotSaved() {
  const q = $("#q"); if (q && q.value.trim() !== (q.defaultValue || "").trim()) return true;
  return [...document.querySelectorAll("[data-rn]")].some(e => !e.hidden && e.value.trim() !== (e.defaultValue || "").trim());
}
const typing = () => settingsDirty() || typedNotSaved(); // what a redraw of the screen would erase
const busy = () => !!(CARD || catMap || scanStop || typing());
const staleNote = () => `<div class="note bad" id="stale">התוכנה עודכנה בחלון אחר. סיים ולחץ רענן עכשיו<div class="mt8 row"><button class="btn mini" data-a="reload">רענן עכשיו</button></div></div>`;
/* another window switched to a new version while this one is busy: say so without redrawing (a redraw would erase what was typed) */
const updNote = () => `<div class="note" id="upd">יש גרסה חדשה של התוכנה.<div class="mt8 row"><button class="btn mini" data-a="reload">רענן עכשיו</button></div></div>`;
function markStale() { staleVersion = true; $("#upd")?.remove(); if (!$("#stale")) $("#view")?.insertAdjacentHTML("afterbegin", staleNote()); }
function render() {
  pendingRender = false;
  if (staleVersion && !busy()) { location.reload(); return; } // another window switched to a new version, and nothing is open here
  const s = DB.settings; $("#hdr").textContent = [s.business, s.branch].filter(Boolean).join(" · ");
  const top = (loadProblem ? `<div class="note bad">${esc(loadProblem)}${brokenRaw ? `<div class="mt8 row"><button class="btn mini" data-a="dlbroken">הורד את המידע הפגום</button></div>` : ""}</div>` : "") + (otherWindow ? `<div class="note bad">התוכנה פתוחה גם בחלון או בלשונית אחרת. סגור אחד מהם, אחרת שורות עלולות להימחק.</div>` : "");
  const upd = updateReady ? updNote() : "";
  $("#view").innerHTML = (staleVersion ? staleNote() : upd) + top + ({ count: vCount, list: vList, summary: vSummary, setup: vSetup })[view]();
  after[view]?.();
}
const after = {};
const backupDue = () => (Object.keys(DB.lines).length > 0) && Date.now() - (DB.settings.lastBackupAt || 0) > BACKUP_DAYS * 864e5;
const fullNote = () => { const p = usedPct(); return p >= 70 ? `<div class="note warn">הזיכרון של הדפדפן מלא ב-${p}% בערך. כדי שהספירה לא תיעצר, הורד גיבוי ומחק ספירות ישנות (למטה, ספירות קודמות ← מחק).</div>` : ""; };
const backupNote = () => backupDue() ? `<div class="note warn">${DB.settings.lastBackupAt ? `עברו יותר מ-${BACKUP_DAYS} ימים מהגיבוי האחרון.` : "עוד לא הורדת גיבוי."} כל המידע נמצא רק בטלפון הזה.<div class="mt8 row"><button class="btn mini" data-a="backup">הורד גיבוי עכשיו</button></div></div>` : "";

/* ---------- COUNT ---------- */
const SC = { q: "", msg: "", msgKind: "", choices: [], pendingCode: "", pendingLabel: "" };
let fromCamera = false;
function vCount() {
  const c = openCount();
  const noCat = !CAT || !CAT.rows.length;
  if (!c) return `<div class="panel"><h2>ספירת מלאי</h2>
    ${noCat ? `<div class="note warn">עוד לא נטען קטלוג הקופה. אפשר לספור גם בלעדיו, אבל אז צריך להקליד שם לכל מוצר. טוענים אותו פעם אחת בלשונית <a href="#setup">הגדרות</a>.</div>` : `<div class="note">קטלוג הקופה טעון: ${CAT.rows.length.toLocaleString("he-IL")} מוצרים.</div>`}
    <label class="fld">שם הספירה<input id="cName" class="in" maxlength="120" value="${esc([DB.settings.branch, today()].filter(Boolean).join(" "))}"></label>
    <button class="btn primary big" data-a="start">התחל ספירה חדשה</button></div>${fullNote()}${backupNote()}${prevCountsPanel()}`;
  const L = linesOf(c.id), T = totals(L);
  const recent = L.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 10);
  const msg = SC.msg ? `<div class="note ${SC.msgKind}">${esc(SC.msg)}${SC.pendingCode ? `<div class="mt8 row"><button class="btn mini" data-a="forcenew">${esc(SC.pendingLabel || "הוסף כמוצר חדש")}</button></div>` : ""}</div>` : "";
  const choices = SC.choices.length ? `<div class="list">${SC.choices.map(i => `<div class="li click" data-a="pick" data-i="${i}"><div class="nm"><b>${esc(CAT.rows[i].name || "(בלי שם)")}</b><span class="code">${esc(CAT.rows[i].code)}</span></div></div>`).join("")}</div>` : "";
  return `<div class="panel">
    <div class="row between"><h2>${esc(c.name)}</h2><span class="small muted">התחילה ${esc(fmtDate(c.startedAt))}</span></div>
    <div class="stats"><div class="stat"><span class="small muted">מוצרים</span><b>${T.items.toLocaleString("he-IL")}</b></div><div class="stat"><span class="small muted">סך הכמויות</span><b>${fmtQty(T.units)}</b></div></div>
    <button class="btn primary big" data-a="cam">📷 סרוק ברקוד</button>
    <div class="scan"><input id="q" class="in" placeholder="ברקוד או שם מוצר" aria-label="ברקוד או שם מוצר" maxlength="80" value="${esc(SC.q)}" autocomplete="off" enterkeyhint="search"><button class="btn" data-a="go">חפש</button></div>
    <label class="switch"><input type="checkbox" id="cont" ${DB.settings.continuous ? "checked" : ""}> סריקה רציפה: אחרי שמירה המצלמה נפתחת שוב</label>
    ${noCat ? `<div class="note warn">אין קטלוג קופה, לכן כל מוצר ייכנס כמוצר חדש עם שם שתקליד.</div>` : ""}
    ${msg}${choices}
  </div>${fullNote()}${backupNote()}
  <div class="panel"><div class="row between"><h3>נספרו לאחרונה</h3><a href="#list" class="small">לכל הרשימה</a></div>
    ${recent.length ? linesList(recent) : `<p class="muted">עוד לא נספר שום מוצר. סרוק ברקוד כדי להתחיל.</p>`}</div>`;
}
function linesList(L, locked) {
  return `<div class="list">${L.map(l => `<div class="li"><div class="nm"><b>${esc(l.name || "(בלי שם)")}</b><span class="code">${esc(l.code)}</span>${l.isNew ? ` <span class="pill">לא בקטלוג</span>` : ""}</div><div class="q">${fmtQty(l.qty)}</div>${locked ? "" : `<button class="btn mini" data-a="edit" data-k="${esc(l.id)}">ערוך</button><button class="btn mini danger" data-a="del" data-k="${esc(l.id)}">מחק</button>`}</div>`).join("")}</div>`;
}
function prevCountsPanel() {
  const closed = Object.values(DB.counts).filter(c => c.status === "closed").sort((a, b) => b.closedAt - a.closedAt);
  if (!closed.length) return "";
  return `<div class="panel"><h3>ספירות קודמות</h3><div class="list">${closed.map(c => { const T = totals(linesOf(c.id)); return `<div class="li click" data-a="viewcount" data-c="${esc(c.id)}"><div class="nm"><b>${esc(c.name)}</b><span class="small muted">נסגרה ${esc(fmtDate(c.closedAt))} · ${T.items} מוצרים · סך הכמויות ${fmtQty(T.units)}</span></div><button class="btn mini danger" data-a="delcount" data-c="${esc(c.id)}">מחק</button></div>`; }).join("")}</div></div>`;
}
after.count = () => { const q = $("#q"); if (q && !$(".modal-bg")) q.focus(); };
function startCount() {
  const name = (($("#cName")?.value || "").trim() || "ספירה " + today()).slice(0, 120);
  const id = uid();
  if (!commit(() => { DB.counts[id] = { id, name, branch: DB.settings.branch || "", counter: DB.settings.counter || "", startedAt: Date.now(), status: "open" }; })) return;
  SC.q = ""; SC.msg = ""; SC.choices = []; render();
}
function clearMsg() { SC.q = ""; SC.msg = ""; SC.msgKind = ""; SC.choices = []; SC.pendingCode = ""; SC.pendingLabel = ""; }
function handleInput(raw) {
  const q = String(raw || "").trim().slice(0, 80); clearMsg();
  if (!q) return render();
  const hasCat = CAT && CAT.rows.length;
  // the exact code as written in the catalog first (also codes with letters, like ABC123)
  if (hasCat) { const ex = IDX.get("=" + q); if (ex && ex.length === 1) return openCard({ code: CAT.rows[ex[0]].code, name: CAT.rows[ex[0]].name }); }
  if (/^[\d\s-]+$/.test(q)) {
    const code = digits(q);
    if (!code) return render();
    if (code.length > 40) { SC.msg = "זה לא נראה כמו ברקוד (יותר מ-40 ספרות). סרוק שוב."; SC.msgKind = "bad"; return render(); }
    if (hasCat) {
      const L = lookup(IDX, code);
      if (L.i >= 0) return openCard({ code: CAT.rows[L.i].code, name: CAT.rows[L.i].name });
      if (L.ambiguous) { SC.choices = L.ambiguous.slice(0, 8); SC.msg = `הברקוד ${code} מתאים ליותר ממוצר אחד בקטלוג. בחר את הנכון:`; return render(); }
      if (L.invalid) { SC.msg = `הקריאה ${code} לא תקינה (ספרת הביקורת לא מתאימה). סרוק שוב או הקלד את הברקוד.`; SC.msgKind = "bad"; SC.pendingCode = code; SC.pendingLabel = "זה נכון, הוסף כמוצר חדש"; return render(); }
    }
    if (!hasCat && barcodeForms(code).invalid) { SC.msg = `הקריאה ${code} לא תקינה (ספרת הביקורת לא מתאימה). סרוק שוב או הקלד את הברקוד.`; SC.msgKind = "bad"; SC.pendingCode = code; SC.pendingLabel = "זה נכון, הוסף כמוצר חדש"; return render(); }
    return openCard({ code, name: "", isNew: true });
  }
  if (hasCat) SC.choices = searchNames(CAT.rows, q);
  if (!SC.choices.length) {
    SC.msg = hasCat ? `לא מצאתי מוצר "${q}" בקטלוג.` : "אין קטלוג קופה, אז אי אפשר לחפש לפי שם. סרוק או הקלד ברקוד."; SC.msgKind = "warn";
    if (looksLikeCode(q)) { SC.pendingCode = q; SC.pendingLabel = `הוסף את ${q} כמוצר חדש`; }
  } else SC.q = q;
  render();
}

/* product card: name, code, and how many there are */
let CARD = null;
function openCard(p, editKey) {
  const c = openCount(); if (!c) return;
  let key = editKey || lineKey(c.id, p.code);
  const ex = DB.lines[key] || (!editKey && linesOf(c.id).find(l => l.code === String(p.code))) || null;
  if (ex) key = ex.id;
  CARD = { key, code: ex ? ex.code : String(p.code).slice(0, 40), name: ex ? ex.name : p.name, isNew: ex ? !!ex.isNew : !!p.isNew, ex, mode: ex ? (editKey ? "set" : "add") : "set", edit: !!editKey };
  if (view !== "count" && !editKey) go("count");
  drawCard();
}
function trapFocus(bg) {
  bg.addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    const f = [...bg.querySelectorAll("button,input,select,[tabindex]")].filter(x => !x.disabled && x.offsetParent !== null); if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
function drawCard() {
  $(".modal-bg")?.remove(); if (!CARD) return;
  const C = CARD, ex = C.ex;
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="cardTitle">
    ${C.isNew && !ex ? `<div class="note warn" id="cardTitle">המוצר לא נמצא בקטלוג הקופה. הקלד את השם שלו.</div><label class="fld">שם המוצר<input id="cardName" class="in" maxlength="120" value="${esc(C.name)}" autocomplete="off"></label>`
      : `<div class="pname" id="cardTitle">${esc(C.name || "(בלי שם)")}</div>`}
    <div class="fs17 muted">מק"ט <span class="fs17 code">${esc(C.code)}</span></div>
    ${ex ? `<div class="note">כבר נספרו <b>${fmtQty(ex.qty)}</b></div>
      <div class="row"><button class="f1 btn ${C.mode === "add" ? "on" : ""}" data-m="add" aria-pressed="${C.mode === "add"}">הוסף לכמות</button><button class="f1 btn ${C.mode === "set" ? "on" : ""}" data-m="set" aria-pressed="${C.mode === "set"}">החלף את הכמות</button></div>` : ""}
    <label class="fs18 fld">${ex ? (C.mode === "add" ? "כמה עוד מצאת?" : "כמה יש בסך הכול?") : "כמה יש?"}<input id="qty" class="in qty" inputmode="decimal" enterkeyhint="done" autocomplete="off" maxlength="12"></label>
    <p id="cardErr" class="errline small" role="alert"></p>
    <div class="row"><button class="f2 btn primary big" data-c="save">שמור</button><button class="f1 btn big" data-c="cancel">ביטול</button></div>
  </div>`;
  document.body.append(bg); trapFocus(bg);
  const qty = bg.querySelector("#qty");
  bg.addEventListener("click", e => {
    if (e.target === bg || e.target.closest("[data-c=cancel]")) return closeCard();
    const m = e.target.closest("[data-m]"); if (m) { const v = qty.value; C.name = bg.querySelector("#cardName")?.value ?? C.name; C.mode = m.dataset.m; drawCard(); $("#qty").value = v; $("#qty").focus(); return; }
    if (e.target.closest("[data-c=save]")) saveCard();
  });
  bg.addEventListener("keydown", e => { if (e.key === "Enter" && (e.target.id === "qty" || e.target.id === "cardName")) { e.preventDefault(); if (e.target.id === "cardName") qty.focus(); else saveCard(); } if (e.key === "Escape") closeCard(); });
  // the first field gets the cursor, unless the person already started typing in the card (fast typing would lose its Enter)
  setTimeout(() => { if (bg.contains(document.activeElement)) return; (bg.querySelector("#cardName") && !C.name ? bg.querySelector("#cardName") : qty).focus(); }, 30);
}
/* the search that opened the card is finished (used or cancelled): it is not typing that a redraw would erase */
function clearSearchBox() { const q = $("#q"); if (q) { q.value = ""; q.defaultValue = ""; } SC.q = ""; }
function closeCard() { CARD = null; $(".modal-bg")?.remove(); clearSearchBox(); render(); }
function saveCard() {
  const C = CARD; if (!C) return; const c = openCount(); if (!c) return closeCard();
  const err = m => { const e = $("#cardErr"); if (e) e.textContent = m; };
  const raw = $("#qty")?.value || "";
  const q = parseQty(raw);
  if (q == null) return err(/^\d{1,3}(,\d{3})+$/.test(raw.trim()) ? "בלי פסיק של אלפים. לשבר עשרוני כתוב נקודה, למשל 1.5" : "הקלד כמות: מספר, 0 ומעלה.");
  if (C.isNew && !C.ex) { C.name = ($("#cardName")?.value || "").trim().slice(0, 120); if (!C.name) return err("הקלד את שם המוצר."); }
  const now = Date.now();
  const cur = DB.lines[C.key] || C.ex; // the stored line, in case it changed while the card was open
  const base = cur || { id: C.key, countId: c.id, code: C.code, name: C.name, isNew: !!C.isNew, first: now, by: DB.settings.counter || "" };
  const line = applyQty(base, q, cur ? C.mode : "set", now);
  if (!(line.qty < MAX_QTY)) return err("הכמות גדולה מדי.");
  // a product that is counted is no longer "not counted": its reason is dropped (no error when there was none)
  if (!commit(() => {
    DB.lines[C.key] = line;
    if (c.missing) { // also the catalog's own spelling of this code (12 digits, leading zeros...): the same lookup the scan uses
      setMissing(c, C.code, MISSING_DEFAULT);
      if (CAT) { const r = lookup(IDX, C.code); if (r.i >= 0 && CAT.rows[r.i]) setMissing(c, CAT.rows[r.i].code, MISSING_DEFAULT); }
    }
  })) return err(brokenRaw ? "לא נשמר: קודם הורד את המידע הפגום (בראש המסך)." : "לא נשמר: " + FULL_MSG);
  toast(`נשמר: ${line.name || line.code} – ${fmtQty(line.qty)}`);
  try { navigator.vibrate?.(40); } catch (e) {}
  const again = fromCamera && DB.settings.continuous && !C.edit;
  CARD = null; $(".modal-bg")?.remove(); fromCamera = false; clearSearchBox(); render();
  if (again) setTimeout(scCam, 250);
}

/* camera: BarcodeDetector where the browser has it, otherwise the ZXing library (kept next to the app, works offline) */
let scanStop = null;
async function scCam() {
  if (staleVersion) { if (busy()) markStale(); else location.reload(); return; } // the camera library would come from the new version
  if (scanStop || !openCount()) return;
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="camTitle"><div class="row between"><h2 id="camTitle">סרוק ברקוד</h2><button class="btn" data-x>סגור</button></div><video class="scvideo" playsinline muted autoplay></video><p class="small muted" id="scHint" role="status">כוון את המצלמה אל הברקוד</p></div>`;
  document.body.append(bg); trapFocus(bg); const video = bg.querySelector("video"); let stopped = false, stream = null, reader = null;
  const stop = () => { stopped = true; try { stream?.getTracks().forEach(t => t.stop()); } catch (e) {} try { reader?.reset(); } catch (e) {} bg.remove(); scanStop = null; };
  scanStop = stop;
  const closeCam = () => { stop(); if (staleVersion) render(); else $("#q")?.focus(); }; // closed by the person: if another window updated meanwhile, reload now
  bg.addEventListener("click", e => { if (e.target === bg || e.target.closest("[data-x]")) closeCam(); });
  bg.addEventListener("keydown", e => { if (e.key === "Escape") closeCam(); });
  const found = code => { if (stopped || !code) return; try { navigator.vibrate?.(60); } catch (e) {} stop(); fromCamera = true; handleInput(code); };
  const fail = m => { const h = bg.querySelector("#scHint"); if (h) h.textContent = m; };
  try {
    if ("BarcodeDetector" in window) {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (stopped) { stream.getTracks().forEach(t => t.stop()); return; } // closed while the camera was starting
      video.srcObject = stream; await video.play().catch(() => {});
      const det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"] });
      const tick = async () => { if (stopped) return; try { const r = await det.detect(video); if (r && r[0]) return found(r[0].rawValue); } catch (e) {} setTimeout(tick, 200); };
      tick();
    } else {
      if (!window.ZXing) await new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "lib/zxing.min.js"; sc.onload = ok; sc.onerror = () => no(new Error("zxing")); document.head.append(sc); });
      if (stopped) return;
      reader = new ZXing.BrowserMultiFormatReader();
      await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, video, res => { if (res) found(res.getText()); });
      if (stopped) try { reader.reset(); } catch (e) {}
    }
  } catch (e) { fail(e && e.name === "NotAllowedError" ? "אין הרשאה למצלמה. אפשר להקליד את הברקוד בשדה, או להשתמש בסורק." : "לא הצלחתי לפתוח מצלמה. אפשר להקליד את הברקוד בשדה, או להשתמש בסורק."); }
}

/* ---------- LIST ---------- */
const LS = { q: "", sort: "scan", onlyNew: false };
function vList() {
  const c = openCount();
  if (!c) return `<div class="panel"><h2>מה נספר</h2><p class="muted">אין ספירה פתוחה. מתחילים ספירה בלשונית <a href="#count">ספירה</a>.</p></div>`;
  let L = sortLines(linesOf(c.id), LS.sort);
  if (LS.sort === "scan") L.reverse();
  if (LS.onlyNew) L = L.filter(l => l.isNew);
  if (LS.q.trim()) L = L.filter(l => matchTokens(l.name + " " + l.code, LS.q));
  return `<div class="panel"><h2>מה נספר: ${esc(c.name)}</h2>
    <input id="lq" class="in" placeholder="חיפוש לפי שם או מק&quot;ט" aria-label="חיפוש לפי שם או מק&quot;ט" maxlength="80" value="${esc(LS.q)}" autocomplete="off">
    <div class="row"><select id="lsort" class="f1 in" aria-label="סדר"><option value="scan" ${LS.sort === "scan" ? "selected" : ""}>לפי סדר הסריקה (אחרון למעלה)</option><option value="name" ${LS.sort === "name" ? "selected" : ""}>לפי שם המוצר</option></select>
    <label class="switch"><input type="checkbox" id="lnew" ${LS.onlyNew ? "checked" : ""}> רק מוצרים שלא בקטלוג</label></div>
    <div class="small muted">${L.length.toLocaleString("he-IL")} שורות</div>
    ${L.length ? linesList(L) : `<p class="muted">אין שורות להצגה.</p>`}</div>`;
}
after.list = () => {
  const q = $("#lq"); if (q) q.oninput = () => { LS.q = q.value; const pos = q.selectionStart; render(); const n = $("#lq"); n.focus(); n.setSelectionRange(pos, pos); };
  const s = $("#lsort"); if (s) s.onchange = () => { LS.sort = s.value; render(); };
  const o = $("#lnew"); if (o) o.onchange = () => { LS.onlyNew = o.checked; render(); };
};

/* ---------- SUMMARY ---------- */
let viewCountId = null;
const MISSING_SCREEN = 200; // rows shown on the screen; the rest is in the file
/* sets the reason of one product in a count (the count keeps no field at all when no reason differs from the default) */
function setMissing(c, code, reason, note) { const m = putMissing(c.missing, code, reason, note); if (Object.keys(m).length) c.missing = m; else delete c.missing; }
/* catalog products that were not counted, with a reason each. Only while the count is open can a reason be changed. */
function missingPanel(c, L, closed) {
  const st = missingState(c, CAT);
  if (st === "hidden") return `<div class="panel" id="missing-hidden"><h3>לא נספרו</h3><div class="note warn">${esc(MISSING_HIDDEN_MSG)}.</div></div>`;
  if (st !== "show") return "";
  const M = missingList(CAT.rows, L, c.missing, IDX);
  if (!M.length) return "";
  const row = r => {
    const nm = r.name || r.code;
    return `<div class="li"><div class="nm"><b>${esc(r.name || "(בלי שם)")}</b><span class="code">${esc(r.code)}</span></div>` + (closed ? `<div class="why">${esc(r.label)}</div>`
      : `<div class="why"><select class="in" data-rs="${esc(r.code)}" data-c="${esc(c.id)}" aria-label="${esc("סיבה: " + nm)}">${MISSING_REASONS.map(x => `<option value="${esc(x)}" ${x === r.reason ? "selected" : ""}>${esc(x)}</option>`).join("")}</select><input class="in" data-rn="${esc(r.code)}" maxlength="${MISSING_NOTE_MAX}" placeholder="פרט (עד ${MISSING_NOTE_MAX} תווים)" aria-label="${esc("פירוט הסיבה: " + nm)}" value="${esc(r.note)}" ${r.reason === MISSING_OTHER ? "" : "hidden"}></div>`) + `</div>`;
  };
  return `<div class="panel" id="missing"><h3>לא נספרו (${M.length.toLocaleString("he-IL")})</h3>
    <p class="m0 small muted">${closed ? "הסיבות נשמרו עם הספירה ואי אפשר לשנות אותן." : `מוצרים מהקטלוג שעוד לא נספרו. אם לא נספרו, הסיבה היא "${MISSING_DEFAULT}", אפשר לשנות אותה עד סגירת הספירה.`}</p>
    <div class="list">${M.slice(0, MISSING_SCREEN).map(row).join("")}</div>
    ${M.length > MISSING_SCREEN ? `<p class="m0 small muted">ועוד ${(M.length - MISSING_SCREEN).toLocaleString("he-IL")}, הכל בקובץ</p>` : ""}</div>`;
}
/* the person changed a reason (or its note): saved at once, on an open count only */
function saveReason(t) {
  const li = t.closest(".li"), sel = li && li.querySelector("[data-rs]"), note = li && li.querySelector("[data-rn]"); if (!sel || !note) return;
  const c = DB.counts[sel.dataset.c];
  note.hidden = sel.value !== MISSING_OTHER;
  if (!c || c.status !== "open" || !MISSING_REASONS.includes(sel.value)) return render();
  if (!commit(() => { setMissing(DB.counts[c.id], sel.dataset.rs, sel.value, note.value); })) return render();
  note.defaultValue = note.value; // saved: it no longer counts as typed-and-not-saved
  if (staleVersion) render(); // another window updated meanwhile: now that the note is saved, switch to the new version
}
function vSummary() {
  const c = (viewCountId && DB.counts[viewCountId]) || openCount() || Object.values(DB.counts).filter(x => x.status === "closed").sort((a, b) => b.closedAt - a.closedAt)[0];
  if (!c) return `<div class="panel"><h2>סיכום</h2><p class="muted">עוד אין ספירות.</p></div>`;
  const L = linesOf(c.id), T = totals(L), closed = c.status === "closed";
  const others = Object.values(DB.counts).sort((a, b) => b.startedAt - a.startedAt);
  return `<div class="panel"><h2>סיכום: ${esc(c.name)}</h2>
    ${others.length > 1 ? `<label class="fld">ספירה<select id="sPick" class="in">${others.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? "selected" : ""}>${esc(x.name)}${x.status === "open" ? " (פתוחה)" : ""}</option>`).join("")}</select></label>` : ""}
    <div class="small muted">התחילה ${esc(fmtDate(c.startedAt))}${closed ? ` · נסגרה ${esc(fmtDate(c.closedAt))}` : " · פתוחה"}${c.branch ? ` · סניף ${esc(c.branch)}` : ""}</div>
    <div class="stats"><div class="stat"><span class="small muted">מוצרים</span><b>${T.items.toLocaleString("he-IL")}</b></div><div class="stat"><span class="small muted">סך הכמויות</span><b>${fmtQty(T.units)}</b></div><div class="stat"><span class="small muted">לא בקטלוג</span><b>${T.isNew}</b></div></div>
    <p class="m0 small muted">"סך הכמויות" מחבר יחידות וגם משקל (למשל 1.5 ק"ג), ולכן הוא רק לעזרה.</p>
    <label class="fld">סדר השורות בקובץ<select id="pSort" class="in"><option value="name" ${DB.settings.pdfSort === "name" ? "selected" : ""}>לפי שם המוצר</option><option value="scan" ${DB.settings.pdfSort === "scan" ? "selected" : ""}>לפי סדר הסריקה</option></select></label>
    <button class="btn primary big" data-a="pdf" data-c="${esc(c.id)}">הורד PDF</button>
    ${canShareFiles() ? `<button class="btn big" data-a="sharepdf" data-c="${esc(c.id)}">שתף PDF (וואטסאפ ועוד)</button>` : ""}
    <div class="row"><button class="f1 btn" data-a="xlsx" data-c="${esc(c.id)}">הורד אקסל</button>${missingState(c, CAT) === "show" ? `<button class="f1 btn" data-a="missing" data-c="${esc(c.id)}">אקסל של מה שלא נספר</button>` : ""}</div>
    ${closed ? `<div class="note">הספירה סגורה ואי אפשר לשנות אותה.</div><button class="btn danger" data-a="delcount" data-c="${esc(c.id)}">מחק את הספירה הזו</button>` : `<button class="btn danger" data-a="close" data-c="${esc(c.id)}">סגור ספירה</button><p class="m0 small muted">אחרי סגירה אי אפשר לשנות כמויות. הספירה נשמרת ואפשר להוריד אותה שוב.</p>`}
  </div>
  ${missingPanel(c, L, closed)}
  ${closed && L.length ? `<div class="panel"><h3>השורות</h3>${linesList(sortLines(L, "name"), true)}</div>` : ""}`;
}
after.summary = () => {
  const p = $("#sPick"); if (p) p.onchange = () => { viewCountId = p.value; render(); };
  const s = $("#pSort"); if (s) s.onchange = () => { commit(() => { DB.settings.pdfSort = s.value === "scan" ? "scan" : "name"; }); };
};
const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] })); } catch (e) { return false; } };
function download(blob, filename) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const safeName = s => String(s || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
/* sheets: [[name, rows], ...] */
function saveXlsx(filename, sheets) {
  const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] };
  for (const [name, rows] of sheets) { const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = (rows[0] || []).map((_, i) => ({ wch: i === 1 ? 40 : name === "לא נספרו" && i === 2 ? 36 : 18 })); XLSX.utils.book_append_sheet(wb, ws, name); }
  download(new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}
function countXlsx(c) {
  const L = sortLines(linesOf(c.id), DB.settings.pdfSort);
  const rows = [["מק\"ט", "שם המוצר", "כמות", "לא בקטלוג"]].concat(L.map(l => [l.code, l.name, l.qty, l.isNew ? "כן" : ""]));
  const T = totals(L); rows.push([], ["סך הכול", T.items + " מוצרים", T.units, ""]);
  // every change of a quantity and every deleted line, so a count can be checked afterwards
  const log = [["מק\"ט", "שם המוצר", "מתי", "פעולה", "כמות שהוקלדה"]];
  for (const l of sortLines(L, "scan")) for (const x of l.log || []) log.push([l.code, l.name, fmtDate(x.at), x.mode === "add" ? "הוספה" : "קביעה", x.qty]);
  const EV = { restore: "שחזור מגיבוי", catalog: "קטלוג חדש", "catalog-clear": "הסרת הקטלוג", "count-delete": "מחיקת ספירה", wipe: "מחיקת הכל", "broken-delete": "מחיקת עותק פגום", settings: "שינוי פרטים" };
  for (const e of DB.events || []) log.push(["", "", fmtDate(e.at), EV[e.type] || e.type, e.detail + (e.by ? " (" + e.by + ")" : "")]);
  const del = [["מק\"ט", "שם המוצר", "כמות לפני המחיקה", "נמחק ב", "על ידי"]];
  for (const x of (DB.deleted || []).filter(x => x.line.countId === c.id)) del.push([x.line.code, x.line.name, x.line.qty, fmtDate(x.at), x.by]);
  const sheets = [["ספירה", rows], ["שינויים", log], ["נמחקו", del]];
  const st = missingState(c, CAT), M = st === "show" ? missingList(CAT.rows, L, c.missing, IDX) : []; // no catalog or everything counted: no such sheet
  if (M.length) sheets.push(["לא נספרו", missingRows(M)]);
  else if (st === "hidden") sheets.push(["לא נספרו", [[MISSING_HIDDEN_MSG]]]); // a closed count whose catalog was replaced: the message, not a list
  saveXlsx(`ספירת-מלאי-${safeName(c.branch || c.name)}-${today()}.xlsx`, sheets);
}
const missingRows = M => [["מק\"ט", "שם המוצר", "סיבה"]].concat(M.map(r => [r.code, r.name, r.label]));
function missingXlsx(c) {
  if (!CAT || !CAT.rows.length) { toast("אין קטלוג טעון."); return render(); } // the catalog was removed after the screen was drawn
  if (missingState(c, CAT) !== "show") { toast(MISSING_HIDDEN_MSG + "."); return render(); }
  const M = missingList(CAT.rows, linesOf(c.id), c.missing, IDX);
  if (!M.length) return toast("כל המוצרים בקטלוג נספרו.");
  saveXlsx(`לא-נספרו-${safeName(c.branch || c.name)}-${today()}.xlsx`, [["לא נספרו", missingRows(M)]]);
}

/* ---------- PDF: every page is drawn on a canvas (the browser writes Hebrew right to left correctly), then placed in the PDF as an image ---------- */
const PDF = { W: 1240, H: 1754, M: 70, per: 40, rowH: 30, top: 300, scale: 0.8, maxMissing: 3000 }; // drawn at 1240 wide, stored at 0.8 of that (about 120 dots per inch) to keep the file small
const TESTING = /[?&]test=1\b/.test(location.search);
async function countPdf(c) {
  if (!window.jspdf) throw new Error("jspdf");
  try { await Promise.all([document.fonts.load('700 24px "Heebo"', "אבג"), document.fonts.load('400 22px "Heebo"', "אבג 123")]); await document.fonts.ready; } catch (e) {}
  const L = sortLines(linesOf(c.id), DB.settings.pdfSort), T = totals(L), pages = paginate(L, PDF.per);
  // after the main table: the catalog products that were not counted (never without a catalog, never when everything was counted), at most 3000 rows
  const mst = missingState(c, CAT), M = mst === "show" ? missingList(CAT.rows, L, c.missing, IDX) : [], shown = M.slice(0, PDF.maxMissing);
  const missPages = shown.length ? paginate(shown, PDF.per) : [], total = pages.length + missPages.length;
  const specs = pages.map((rows, i) => ({ miss: false, rows, last: i === pages.length - 1 })).concat(missPages.map((rows, i) => ({ miss: true, rows, last: i === missPages.length - 1 })));
  const rec = TESTING ? (countPdf.texts = []) : null; // kept only for the browser test: every text drawn, with its page number
  const doc = new jspdf.jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const cv = document.createElement("canvas"); cv.width = Math.round(PDF.W * PDF.scale); cv.height = Math.round(PDF.H * PDF.scale); const x = cv.getContext("2d");
  const F = (w, s) => `${w} ${s}px "Heebo", Arial, sans-serif`;
  const R = PDF.W - PDF.M, Lx = PDF.M;
  // columns from the right: # | code | name | qty
  const colNo = R, colCode = R - 90, colName = R - 380, colQty = Lx + 150, nameMax = colName - colQty - 30;
  const s = DB.settings, printed = fmtDate(Date.now());
  const colReason = Lx + 270, reasonMax = 260, missNameMax = colName - colReason - 30; // the "not counted" table: # | code | name | reason
  let rowNo = 0, missNo = 0;
  for (let pi = 0; pi < specs.length; pi++) {
    const sp = specs[pi], page = sp.rows, miss = sp.miss;
    const ft = (t, px, py) => { if (rec) rec.push({ page: pi, text: String(t) }); x.fillText(t, px, py); };
    x.setTransform(PDF.scale, 0, 0, PDF.scale, 0, 0); x.fillStyle = "#fff"; x.fillRect(0, 0, PDF.W, PDF.H);
    x.fillStyle = "#111"; x.direction = "rtl"; x.textAlign = "right"; x.textBaseline = "alphabetic";
    x.font = F(700, 46); ft(miss ? "לא נספרו" : "ספירת מלאי", R, 120);
    x.font = F(400, 24);
    ft(fitText([s.business, c.branch ? "סניף " + c.branch : ""].filter(Boolean).join(" · ") || " ", R - Lx, t => x.measureText(t).width), R, 165);
    ft(fitText(`${c.name} · התחילה ${fmtDate(c.startedAt)}${c.status === "closed" ? " · נסגרה " + fmtDate(c.closedAt) : ""}`, R - Lx, t => x.measureText(t).width), R, 200);
    ft(fitText(`${c.counter ? "סופר: " + c.counter + " · " : ""}הודפס ${printed}`, R - Lx, t => x.measureText(t).width), R, 235);
    const hy = PDF.top; x.fillStyle = "#e8ece7"; x.fillRect(Lx, hy - 30, R - Lx, 40); x.fillStyle = "#111"; x.font = F(700, 22);
    ft("#", colNo - 10, hy); ft("מק\"ט", colCode, hy); ft("שם המוצר", colName, hy);
    if (miss) ft("סיבה", colReason, hy); else { x.textAlign = "left"; ft("כמות", Lx + 10, hy); x.textAlign = "right"; }
    x.font = F(400, 22); let hasNew = false;
    if (!page.length) { ft("לא נספרו מוצרים בספירה הזו.", R, hy + 60); }
    page.forEach((l, i) => {
      const y = hy + 10 + (i + 1) * PDF.rowH + 8; const no = miss ? ++missNo : ++rowNo;
      if (i % 2) { x.fillStyle = "#f4f6f3"; x.fillRect(Lx, y - PDF.rowH + 8, R - Lx, PDF.rowH); x.fillStyle = "#111"; }
      x.direction = "ltr"; x.textAlign = "right"; ft(String(no), colNo - 10, y); ft(fitText(l.code, 270, t => x.measureText(t).width), colCode, y);
      x.direction = "rtl";
      if (miss) { ft(fitText(l.name || "(בלי שם)", missNameMax, t => x.measureText(t).width), colName, y); ft(fitText(l.label, reasonMax, t => x.measureText(t).width), colReason, y); return; }
      ft(fitText((l.isNew ? "* " : "") + (l.name || "(בלי שם)"), nameMax, t => x.measureText(t).width), colName, y);
      x.direction = "ltr"; x.textAlign = "left"; x.font = F(700, 22); ft(fmtQty(l.qty), Lx + 10, y); x.font = F(400, 22); x.textAlign = "right"; x.direction = "rtl";
      if (l.isNew) hasNew = true;
    });
    x.strokeStyle = "#999"; x.lineWidth = 1; x.beginPath(); x.moveTo(Lx, hy + 10 + PDF.per * PDF.rowH + 14); x.lineTo(R, hy + 10 + PDF.per * PDF.rowH + 14); x.stroke();
    if (sp.last && !miss) { x.font = F(700, 26); ft(`סך הכול: ${T.items.toLocaleString("he-IL")} מוצרים, סך הכמויות ${fmtQty(T.units)}`, R, 1610); x.font = F(400, 22); }
    if (sp.last && miss && M.length > shown.length) { x.font = F(700, 26); ft(`ועוד ${M.length - shown.length} מוצרים, הרשימה המלאה באקסל`, R, 1610); x.font = F(400, 22); }
    if (hasNew) ft("* מוצר שלא נמצא בקטלוג הקופה", R, 1650);
    if (sp.last && !miss && mst === "hidden") ft(fitText(MISSING_HIDDEN_MSG, R - Lx, t => x.measureText(t).width), R, 1678); // the count is a closed report: no list from a different catalog
    x.textAlign = "center"; ft(`עמוד ${pi + 1} מתוך ${total}`, PDF.W / 2, 1705); x.textAlign = "right";
    if (pi) doc.addPage("a4", "portrait");
    const img = cv.toDataURL("image/jpeg", 0.6); if (!pi && TESTING) countPdf.firstPage = img; // kept only for the browser test
    doc.addImage(img, "JPEG", 0, 0, 210, 297, undefined, "FAST");
    if (pi % 10 === 9) await new Promise(r => setTimeout(r, 0)); // a big count: let the phone breathe between pages
  }
  return { blob: doc.output("blob"), filename: `ספירת-מלאי-${safeName(c.branch || c.name)}-${today()}.pdf`, pages: total };
}

/* ---------- SETUP ---------- */
let catMap = null;
function vSetup() {
  const s = DB.settings;
  const catPanel = catMap ? catMapPanel() : `<div class="panel"><h2>קטלוג הקופה</h2>
    ${CAT && CAT.rows.length ? `<div class="note">טעון: <b>${CAT.rows.length.toLocaleString("he-IL")}</b> מוצרים, מהקובץ ${esc(CAT.fname)} (${esc(fmtDate(CAT.at))}).</div>` : `<div class="note warn">עוד לא נטען קטלוג.</div>`}
    <p class="m0 small muted">קובץ אקסל או CSV שיוצא מהקופה, עם עמודת קוד פריט (ברקוד) ועמודת תיאור. טעינה חדשה מחליפה את הקטלוג. הספירות לא נמחקות.</p>
    <button class="btn primary" data-a="loadcat">${CAT ? "טען קטלוג חדש" : "טען קטלוג"}</button>
    ${CAT ? `<button class="btn danger" data-a="clearcat">הסר את הקטלוג</button>` : ""}</div>`;
  return `<div class="panel"><h2>פרטים</h2>
    <label class="fld">שם העסק<input id="sBus" class="in" maxlength="120" value="${esc(s.business)}"></label>
    <label class="fld">שם הסניף<input id="sBr" class="in" maxlength="120" value="${esc(s.branch)}"></label>
    <label class="fld">שם הסופר<input id="sCnt" class="in" maxlength="120" value="${esc(s.counter)}"></label>
    <button class="btn primary" data-a="savesettings">שמור פרטים</button></div>
  ${catPanel}
  <div class="panel"><h2>גיבוי</h2>
    <p class="m0 small muted">כל המידע נשמר רק בטלפון הזה. כדאי להוריד גיבוי מדי פעם.${s.lastBackupAt ? ` הגיבוי האחרון: ${esc(fmtDate(s.lastBackupAt))}.` : ""} המידע תופס בערך ${usedPct()}% מהמקום בדפדפן.</p>
    ${hasBroken() ? `<div class="note warn">יש עותק של מידע פגום שנשמר בצד.<div class="mt8 row"><button class="btn mini" data-a="dlbroken">הורד עותק פגום</button><button class="btn mini danger" data-a="delbroken">מחק עותק פגום</button></div></div>` : ""}
    <div class="row"><button class="f1 btn" data-a="backup">הורד גיבוי</button><button class="f1 btn" data-a="restore">שחזר מגיבוי</button></div>
    <button class="btn danger" data-a="wipe">מחק את כל המידע</button></div>`;
}
const hasBroken = () => { try { return !!localStorage.getItem(BROKENKEY); } catch (e) { return false; } };
function catMapPanel() {
  const st = catMap, head = st.rows[st.headerRow] || [];
  const opts = sel => `<option value="-1">— אין —</option>` + head.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>עמודה ${i + 1}: ${esc(String(h).slice(0, 24))}</option>`).join("");
  const prev = st.rows.slice(st.headerRow + 1, st.headerRow + 6);
  const n = st.cols.code >= 0 ? catalogRows(st.rows, st.headerRow, st.cols).length : 0;
  return `<div class="panel"><h2>טעינת קטלוג: ${esc(st.fname)}</h2>
    <p class="m0 small muted">בדוק שהעמודות נכונות. חובה לבחור את עמודת קוד הפריט.</p>
    <label class="fld">שורת הכותרות<input id="mHead" class="in" type="number" min="1" value="${st.headerRow + 1}"></label>
    <label class="fld">קוד פריט (ברקוד)<select class="in" data-mf="code">${opts(st.cols.code)}</select></label>
    <label class="fld">תיאור (שם המוצר)<select class="in" data-mf="name">${opts(st.cols.name)}</select></label>
    <div class="tbl"><table><thead><tr><th>קוד פריט</th><th>תיאור</th></tr></thead><tbody>${prev.map(r => `<tr><td dir="ltr">${esc(st.cols.code >= 0 ? r[st.cols.code] : "")}</td><td>${esc(st.cols.name >= 0 ? r[st.cols.name] : "")}</td></tr>`).join("")}</tbody></table></div>
    <div class="note">ייטענו ${n.toLocaleString("he-IL")} מוצרים.</div>
    <div class="row"><button class="f2 btn primary" data-a="catapply" ${st.cols.code < 0 || !n ? "disabled" : ""}>שמור קטלוג</button><button class="f1 btn" data-a="catcancel">ביטול</button></div></div>`;
}
after.setup = () => {
  const h = $("#mHead"); if (h) h.onchange = () => { catMap.headerRow = Math.max(0, Math.min(catMap.rows.length - 1, (parseInt(h.value, 10) || 1) - 1)); catMap.cols = guessCols(catMap.rows[catMap.headerRow] || [], CAT_FIELDS); render(); };
  document.querySelectorAll("[data-mf]").forEach(s => s.onchange = () => { catMap.cols[s.dataset.mf] = +s.value; render(); });
};
async function readCatFile(file) {
  if (file.size > MAX_CAT_BYTES) return toast("הקובץ גדול מדי (יותר מ-20MB). ייצא מהקופה רק את עמודות הקוד והתיאור.");
  try {
    const buf = await file.arrayBuffer();
    let rows;
    if (/\.(csv|txt)$/i.test(file.name)) { // CSV from a register: UTF-8, or Windows Hebrew (1255). Every cell stays text (00123 keeps its zeros).
      let text; try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder("windows-1255").decode(buf); }
      // a file with millions of rows, columns or commas would freeze the phone: one quick pass that stops at the first problem.
      // At most 200,002 rows, 200 columns in a row, 4,000 characters in a row and 2 million cells in all (a real catalog has a handful of columns)
      let rowsN = 1, cells = 1, inRow = 0, rowStart = 0, tooBig = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        // a row ends with \n, \r\n, or only \r (Excel for Mac, old cash registers)
        if (ch === 10 || (ch === 13 && text.charCodeAt(i + 1) !== 10)) { if (++rowsN > 200002 || i - rowStart > 4000) { tooBig = true; break; } rowStart = i; inRow = 0; cells++; }
        else if (ch === 44 || ch === 59 || ch === 9) { cells++; if (++inRow > 200 || cells > 2000000) { tooBig = true; break; } }
      }
      if (tooBig || text.length - rowStart > 4000) return toast("הקובץ גדול מדי או לא תקין (יותר מ-200,000 שורות, יותר מ-200 עמודות, או שורה ארוכה מאוד).");
      const wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string", raw: true, sheetRows: 200002 });
      const sh = wb.Sheets[wb.SheetNames[0]]; if (!sh || !sh["!ref"]) return toast("הקובץ ריק.");
      const r = XLSX.utils.decode_range(sh["!ref"]); r.e.c = Math.min(r.e.c, r.s.c + 49); r.e.r = Math.min(r.e.r, r.s.r + 200001); sh["!ref"] = XLSX.utils.encode_range(r); // at most 50 columns, like Excel files
      rows = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: "" });
    } else {
      const b = new Uint8Array(buf.slice(0, 4));
      const zip = b[0] === 0x50 && b[1] === 0x4b, ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
      if (!zip && !ole) return toast("זה לא קובץ אקסל. ייצא מהקופה קובץ xlsx או CSV.");
      const wb = XLSX.read(buf, { type: "array", dense: true, sheetRows: 200002 }), sh = wb.Sheets[wb.SheetNames[0]];
      if (!sh || !sh["!ref"]) return toast("הקובץ ריק.");
      // a file can declare a huge area (A1:XFD1048576) with almost nothing in it: read only the cells that are really there
      const data = sh["!data"] || [], r = XLSX.utils.decode_range(sh["!ref"]);
      r.e.r = Math.min(r.e.r, data.length - 1, 200001); r.e.c = Math.min(r.e.c, data.reduce((m, row) => Math.max(m, row ? row.length - 1 : 0), 0), 49);
      sh["!ref"] = XLSX.utils.encode_range(r);
      const raw = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: "" }), fmt = XLSX.utils.sheet_to_json(sh, { header: 1, raw: false, defval: "" });
      rows = raw.map((r, i) => r.map((v, j) => pickCell(v, fmt[i]?.[j]))); // a number shown as 00123 keeps its zeros
    }
    rows = rows.map(r => r.map(v => typeof v === "string" ? v.trim() : v));
    while (rows.length && rows[rows.length - 1].every(c => String(c).trim() === "")) rows.pop();
    if (!rows.length) return toast("הקובץ ריק.");
    const g = guessHeader(rows); catMap = { rows, headerRow: g.headerRow, cols: g.cols, fname: String(file.name).slice(0, 120) };
    go("setup"); render();
  } catch (e) { console.error(e); toast("לא הצלחתי לקרוא את הקובץ. ודא שזה אקסל או CSV."); }
}
function applyCatalog() {
  const rows = catalogRows(catMap.rows, catMap.headerRow, catMap.cols);
  if (!rows.length) return toast("לא נמצאו מוצרים בעמודה שנבחרה.");
  const evBefore = (DB.events || []).slice(); // to go back exactly, also when the record pushed out the oldest one
  if (!commit(() => logEvent("catalog", `${catMap.fname}: ${rows.length} מוצרים`))) return; // the record comes first: no change without it
  const old = CAT; CAT = { fname: catMap.fname, at: Date.now(), rows };
  if (!saveCat()) { CAT = old; commit(() => { DB.events = evBefore; }); return; } // the change did not happen: neither does its record
  IDX = buildIndex(CAT.rows); catMap = null; toast(`הקטלוג נשמר: ${rows.length.toLocaleString("he-IL")} מוצרים`); render();
}
/* returns true only when the person says the file was saved (a download can fail or be cancelled, mostly on iPhone) */
function backup(name) {
  const data = JSON.stringify({ app: "neeman-inventory", v: 1, at: Date.now(), db: DB, cat: CAT });
  download(new Blob([data], { type: "application/json" }), name || `גיבוי-ספירת-מלאי-${today()}.json`);
  if (!confirm("קובץ הגיבוי ירד ונשמר בטלפון?")) return false;
  if (!brokenRaw) commit(() => { DB.settings.lastBackupAt = Date.now(); });
  return true;
}
async function restore(file) {
  if (brokenRaw) return toast("קודם הורד את המידע הפגום (הכפתור בראש המסך).");
  if (file.size > MAX_BAK_BYTES) return toast("הקובץ גדול מדי לגיבוי של ספירת מלאי.");
  let v = null; try { v = validateBackup(JSON.parse(await file.text())); } catch (e) {}
  if (!v) return toast("זה לא קובץ גיבוי תקין של ספירת מלאי. שום דבר לא השתנה.");
  const lost = dropped(v.stats); // pieces of the file that did not pass the check: said before, and after
  if (!confirm("השחזור מחליף את כל המידע שבטלפון הזה במידע מהגיבוי. לפני כן יורד גיבוי של המצב הנוכחי." + (lost ? ` ${lost} פריטים פגומים בקובץ לא ישוחזרו.` : "") + " להמשיך?")) return;
  if ((Object.keys(DB.lines).length || CAT) && !backup(`גיבוי-לפני-שחזור-${today()}.json`)) return toast("השחזור בוטל, כי הגיבוי של המצב הנוכחי לא נשמר.");
  const oldDB = DB, oldCAT = CAT;
  const keepEvents = oldDB.events || []; // what happened on this phone stays on record, also after a restore
  DB = { ...EMPTY(), ...v.db, settings: { ...EMPTY().settings, ...v.db.settings } }; CAT = v.cat;
  const seen = new Set(); DB.events = (DB.events || []).concat(keepEvents).filter(e => { const k = e.type + e.at + e.detail; if (seen.has(k)) return false; seen.add(k); return true; }).sort((p, q) => p.at - q.at).slice(-499);
  logEvent("restore", `${file.name}: ${Object.keys(DB.counts).length} ספירות, ${Object.keys(DB.lines).length} שורות`);
  if (!save() || !saveCat()) { DB = oldDB; CAT = oldCAT; save(); saveCat(); return toast("השחזור לא הצליח (אין מקום בזיכרון). המידע הקודם נשאר."); }
  IDX = CAT ? buildIndex(CAT.rows) : new Map(); loadProblem = ""; toast(lost ? `השחזור הושלם. ${lost} פריטים פגומים בקובץ לא שוחזרו.` : "השחזור הושלם"); go("count");
}

/* ---------- actions ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-a]"); if (!b || b.closest(".modal-bg")) return;
  const a = b.dataset.a;
  if (a === "start") startCount();
  else if (a === "cam") scCam();
  else if (a === "go") handleInput($("#q")?.value);
  else if (a === "pick") { const r = CAT.rows[+b.dataset.i]; if (!r) return; clearMsg(); openCard({ code: r.code, name: r.name }); }
  else if (a === "forcenew") { const code = SC.pendingCode; clearMsg(); openCard({ code, name: "", isNew: true }); }
  else if (a === "edit") { const l = DB.lines[b.dataset.k]; if (l) openCard({ code: l.code, name: l.name }, l.id); }
  else if (a === "del") {
    const l = DB.lines[b.dataset.k];
    if (l && confirm(`למחוק את "${l.name || l.code}" מהספירה?`) && commit(() => { (DB.deleted ||= []).push({ line: l, at: Date.now(), by: DB.settings.counter || "" }); DB.deleted = DB.deleted.slice(-2000); delete DB.lines[l.id]; })) { toast("נמחק"); render(); }
  }
  else if (a === "reload") switchVersion();
  else if (a === "viewcount") { viewCountId = b.dataset.c; go("summary"); }
  else if (a === "delcount") {
    const c = DB.counts[b.dataset.c]; if (!c || c.status !== "closed") return;
    if (!confirm(`למחוק את הספירה "${c.name}" ואת כל השורות שלה? לפני כן יורד גיבוי.`)) return;
    if (!backup(`גיבוי-לפני-מחיקת-ספירה-${today()}.json`)) return toast("המחיקה בוטלה, כי הגיבוי לא נשמר.");
    const n = linesOf(c.id).length;
    if (commit(() => { for (const l of linesOf(c.id)) delete DB.lines[l.id]; DB.deleted = (DB.deleted || []).filter(x => x.line.countId !== c.id); delete DB.counts[c.id]; logEvent("count-delete", `${c.name}: ${n} שורות`); })) { if (viewCountId === c.id) viewCountId = null; toast("הספירה נמחקה"); go("count"); render(); }
  }
  else if (a === "dlbroken") {
    let raw = brokenRaw; if (!raw) try { raw = localStorage.getItem(BROKENKEY); } catch (err) {}
    if (!raw) return;
    download(new Blob([raw], { type: "application/json" }), `מידע-פגום-ספירת-מלאי-${today()}.json`);
    if (brokenRaw && confirm("הקובץ ירד ונשמר בטלפון?")) { brokenRaw = null; loadProblem = "המידע הפגום ירד. התוכנה ממשיכה עם מה שהיה תקין."; save(); saveCat(); render(); }
  }
  else if (a === "delbroken") { if (confirm("למחוק את העותק של המידע הפגום? אי אפשר לשחזר אותו אחר כך.") && commit(() => logEvent("broken-delete", ""))) { try { localStorage.removeItem(BROKENKEY); } catch (err) {} render(); } }
  else if (a === "pdf" || a === "sharepdf") {
    const c = DB.counts[b.dataset.c]; if (!c) return; b.disabled = true; const t = b.textContent; b.textContent = "מכין את הקובץ…";
    try {
      const r = await countPdf(c);
      if (a === "sharepdf") { try { await navigator.share({ files: [new File([r.blob], r.filename, { type: "application/pdf" })], title: r.filename }); } catch (err) { if (err && err.name !== "AbortError") download(r.blob, r.filename); } }
      else download(r.blob, r.filename);
    } catch (err) { console.error(err); toast("לא הצלחתי ליצור PDF."); }
    b.disabled = false; b.textContent = t;
  }
  else if (a === "xlsx" || a === "missing") {
    // building a big file takes a moment: the button is off until it is done, so a second tap cannot download a second file
    const c = DB.counts[b.dataset.c]; if (!c || b.disabled) return; b.disabled = true; const t = b.textContent; b.textContent = "מכין את הקובץ…";
    await new Promise(r => setTimeout(r, 30)); // let the phone draw the button first
    try { if (a === "xlsx") countXlsx(c); else missingXlsx(c); } catch (err) { console.error(err); toast("לא הצלחתי ליצור את הקובץ."); }
    b.disabled = false; b.textContent = t;
  }
  else if (a === "close") {
    const c = DB.counts[b.dataset.c];
    if (!c || !confirm(`לסגור את "${c.name}"? אחרי סגירה אי אפשר לשנות כמויות.`)) return;
    if (commit(() => { c.status = "closed"; c.closedAt = Date.now(); c.catAt = CAT ? CAT.at : 0; })) { // catAt: which catalog the "not counted" list belongs to
      viewCountId = c.id; toast("הספירה נסגרה"); render();
      if (confirm("להוריד עכשיו גיבוי? כל המידע נמצא רק בטלפון הזה.")) backup();
    } else render();
  }
  else if (a === "savesettings") { if (commit(() => { const before = DB.settings.counter || "", after = $("#sCnt").value.trim().slice(0, 120); if (before !== after) logEvent("settings", `שם הסופר: "${before}" ← "${after}"`); DB.settings.business = $("#sBus").value.trim().slice(0, 120); DB.settings.branch = $("#sBr").value.trim().slice(0, 120); DB.settings.counter = $("#sCnt").value.trim().slice(0, 120); })) { ["#sBus", "#sBr", "#sCnt"].forEach(id => { const e = $(id); if (e) e.defaultValue = e.value; }); /* saved: no longer typed-and-not-saved */ toast("נשמר"); render(); } }
  else if (a === "loadcat") $("#fCat").click();
  else if (a === "catapply") applyCatalog();
  else if (a === "catcancel") { catMap = null; render(); }
  else if (a === "clearcat") { const evBefore = (DB.events || []).slice(); if (confirm("להסיר את קטלוג הקופה? הספירות נשארות.") && commit(() => logEvent("catalog-clear", CAT ? `${CAT.fname}: ${CAT.rows.length} מוצרים` : ""))) { const old = CAT; CAT = null; if (saveCat()) { IDX = new Map(); render(); } else { CAT = old; commit(() => { DB.events = evBefore; }); } } }
  else if (a === "backup") { if (backup()) toast("הגיבוי נשמר"); render(); }
  else if (a === "restore") $("#fBak").click();
  else if (a === "wipe") {
    if (brokenRaw || hasBroken()) return toast("קודם הורד את המידע הפגום ומחק את העותק שלו (במסך ההגדרות), ורק אז מוחקים הכל."); // damaged data is never thrown away quietly
    const w = prompt('כדי למחוק את כל הספירות, הקטלוג וההגדרות, הקלד את המילה "מחק":'); if (!w || w.trim() !== "מחק") return;
    if ((Object.keys(DB.lines).length || CAT) && !backup(`גיבוי-לפני-מחיקה-${today()}.json`)) return toast("המחיקה בוטלה, כי הגיבוי לא נשמר.");
    const n = Object.keys(DB.lines).length, by = DB.settings.counter || "";
    DB = EMPTY(); CAT = null; IDX = new Map(); brokenRaw = null; loadProblem = ""; catChars = 0;
    try { for (const k of Object.keys(localStorage)) if (k.startsWith("neeman-inventory-")) localStorage.removeItem(k); } catch (err) {}
    DB.events.push({ type: "wipe", at: Date.now(), by, detail: `${n} שורות נמחקו` }); save(); // the only thing left: that everything was deleted
    toast("כל המידע נמחק"); go("count");
  }
});
document.addEventListener("keydown", e => { if (e.target.id === "q" && e.key === "Enter") { e.preventDefault(); handleInput(e.target.value); } });
document.addEventListener("input", e => { if (e.target.id === "q") SC.q = e.target.value; });
document.addEventListener("change", e => {
  if (e.target.id === "cont") { const v = e.target.checked; if (!commit(() => { DB.settings.continuous = v; })) e.target.checked = !v; }
  else if (e.target.matches("[data-rs],[data-rn]")) saveReason(e.target);
});
$("#fCat").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) readCatFile(f); });
$("#fBak").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) restore(f); });
/* another window saved: reload, and keep an open card pointing at the stored line */
addEventListener("storage", e => { if (e.key === DBKEY || e.key === CATKEY) { load(); if (CARD) CARD.ex = DB.lines[CARD.key] || null; else renderSoon(); } });

try { load(); route(); try { sessionStorage.removeItem("neeman-inventory-reloaded"); } catch (e) {} }
catch (e) { console.error(e); fatal("התוכנה לא נפתחה."); }
/* a new version was saved on the phone: offer to switch to it (never in the middle of typing a quantity on its own) */
/* offline: the files are kept on the phone (sw.js). A new version waits until the person taps "רענן עכשיו" */
let swReg = null, switching = false;
function watchUpdate(reg) {
  swReg = reg;
  const ready = () => { if (reg.waiting && navigator.serviceWorker.controller) { updateReady = true; if (busy()) { pendingRender = true; if (!staleVersion && !$("#upd") && !$("#stale")) $("#view")?.insertAdjacentHTML("afterbegin", updNote()); } else render(); } };
  ready();
  reg.addEventListener("updatefound", () => { const w = reg.installing; if (w) w.addEventListener("statechange", () => { if (w.state === "installed") ready(); }); });
}
function switchVersion() {
  if (swReg && swReg.waiting) { switching = true; swReg.waiting.postMessage("skipWaiting"); setTimeout(() => location.reload(), 3000); }
  else location.reload();
}
if ("serviceWorker" in navigator && window.isSecureContext && location.protocol !== "file:") {
  // a new version came in from another window: this one reloads as soon as nothing is open (a card, the catalog mapping, the camera, unsaved details), so it never mixes files
  // (the very first install also takes control of the page, but there is no other version then: nothing to do)
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (switching) location.reload(); else if (hadController) { if (busy()) markStale(); else location.reload(); } });
  navigator.serviceWorker.register("sw.js").then(watchUpdate).catch(() => {});
}
