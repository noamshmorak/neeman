/* הלוגיקה של נאמן ספירת מלאי: בלי DOM, נבדקת עם node (test/logic.test.js) */
var LOGIC = (function () {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s || "").replace(/["'״׳\-\.\,\(\)]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const digits = s => String(s ?? "").replace(/\D/g, "");

  /* barcodes: the same code can arrive with or without the EAN-13 check digit (the register exports 12 digits),
     as GTIN-14, or with leading zeros. Only fixed, checkable conversions. Nothing is guessed. */
  const ean13ck = s12 => { let t = 0; for (let i = 0; i < 12; i++) t += (+s12[i]) * (i % 2 ? 3 : 1); return (10 - t % 10) % 10; };
  const eanValid = d => d.length === 13 && ean13ck(d.slice(0, 12)) === +d[12];
  const gtin14Valid = d => { if (d.length !== 14) return false; let t = 0; for (let i = 0; i < 13; i++) t += (+d[i]) * (i % 2 ? 1 : 3); return (10 - t % 10) % 10 === +d[13]; };
  function barcodeForms(raw) {
    const d = digits(raw); const f = []; const add = x => { if (x && x.length >= 5 && !f.includes(x)) f.push(x); };
    let invalid = false; add(d); const nz = d.replace(/^0+/, ""); if (nz.length >= 7) add(nz);
    if (d.length === 13) { if (eanValid(d)) add(d.slice(0, 12)); else invalid = true; }
    else if (d.length === 14) { if (gtin14Valid(d)) { const b12 = d.slice(1, 13); add(b12); add(b12 + ean13ck(b12)); } else invalid = true; }
    else if (d.length === 12) add(d + ean13ck(d));
    return { forms: f, invalid };
  }
  /* catalog rows: [{code, name}] -> index of every spelling (and the exact code as typed, for short codes like 1001) */
  function buildIndex(rows) {
    const idx = new Map(); const push = (k, i) => { const a = idx.get(k); if (a) { if (!a.includes(i)) a.push(i); } else idx.set(k, [i]); };
    rows.forEach((r, i) => { const c = String(r.code ?? "").trim(); if (!c) return; push("=" + c, i); for (const f of barcodeForms(c).forms) push(f, i); });
    return idx;
  }
  /* -> { i: row index or -1, ambiguous: [indexes] | null, invalid } */
  function lookup(idx, code) {
    const raw = String(code ?? "").trim(); const ids = new Set();
    for (const i of idx.get("=" + raw) || []) ids.add(i);
    const { forms, invalid } = barcodeForms(raw);
    if (!ids.size) for (const f of forms) for (const i of idx.get(f) || []) ids.add(i);
    const arr = [...ids];
    return { i: arr.length === 1 ? arr[0] : -1, ambiguous: arr.length > 1 ? arr : null, invalid: invalid && !arr.length };
  }
  /* every word of q appears in text (same norm on both sides, so ABC123 matches abc123) */
  function matchTokens(text, q) { const toks = norm(q).split(" ").filter(Boolean); if (!toks.length) return false; const t = norm(text); return toks.every(x => t.includes(x)); }
  function searchNames(rows, q, max = 8) {
    if (!norm(q)) return [];
    const out = []; for (let i = 0; i < rows.length && out.length < max; i++) if (matchTokens(rows[i].name + " " + rows[i].code, q)) out.push(i);
    return out;
  }
  /* input that looks like a product code (no spaces, letters and digits, up to 30) */
  const looksLikeCode = q => /^[A-Za-z0-9][A-Za-z0-9\-./]{0,29}$/.test(String(q ?? "").trim());
  /* key of a count line: encodeURIComponent never makes two different codes collide */
  const lineKey = (cid, code) => cid + "__" + encodeURIComponent(String(code));
  /* quantity typed by the worker: a number >= 0 (decimals allowed for weighed goods), else null */
  function parseQty(v) {
    let s = String(v ?? "").trim();
    if (/^\d{1,3}(,\d{3})+$/.test(s)) return null; // 1,000: a thousands separator, not a decimal comma
    s = s.replace(",", "."); if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const x = parseFloat(s); return isFinite(x) && x >= 0 && x < 1e7 ? Math.round(x * 1000) / 1000 : null;
  }
  /* mode "add": add to what was counted, "set": replace. Keeps the last 20 entries. */
  function applyQty(line, qty, mode, at) {
    const prev = line && typeof line.qty === "number" ? line.qty : 0;
    const q = mode === "add" ? Math.round((prev + qty) * 1000) / 1000 : qty;
    const log = ((line && line.log) || []).concat([{ qty, mode, at }]).slice(-20);
    return { ...(line || {}), qty: q, log, at };
  }
  const fmtQty = q => (Math.round((+q || 0) * 1000) / 1000).toLocaleString("he-IL", { maximumFractionDigits: 3 });
  function paginate(rows, per) { const pages = []; for (let i = 0; i < rows.length; i += per) pages.push(rows.slice(i, i + per)); return pages.length ? pages : [[]]; }
  /* shorten text with an ellipsis so measure(text) <= max */
  function fitText(text, max, measure) {
    const t = String(text ?? ""); if (measure(t) <= max) return t;
    let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (measure(t.slice(0, m) + "…") <= max) lo = m; else hi = m - 1; }
    return t.slice(0, lo).trimEnd() + "…";
  }
  function sortLines(lines, by) {
    const a = lines.slice();
    if (by === "name") a.sort((x, y) => String(x.name || "").localeCompare(String(y.name || ""), "he") || String(x.code).localeCompare(String(y.code)));
    else a.sort((x, y) => (x.first || x.at || 0) - (y.first || y.at || 0));
    return a;
  }
  function totals(lines) { let units = 0, isNew = 0; for (const l of lines) { units += +l.qty || 0; if (l.isNew) isNew++; } return { items: lines.length, units: Math.round(units * 1000) / 1000, isNew }; }
  /* catalog rows the count did not reach */
  function notCounted(rows, lines) { const done = new Set(lines.map(l => String(l.code))); return rows.filter(r => !done.has(String(r.code))); }
  /* the register's catalog file: header row + columns, rows -> [{code, name}] */
  const CAT_FIELDS = { code: ["קוד פריט", "ברקוד", "barcode", "item code", "מק\"ט", "מקט", "קוד"], name: ["תיאור", "תאור", "description", "שם", "פריט"] };
  function guessCols(head, F) {
    const cols = {}; const used = new Set();
    for (const [f, keys] of Object.entries(F)) {
      let found = -1;
      for (const k of keys) { found = head.findIndex((h, i) => !used.has(i) && norm(h).includes(norm(k))); if (found >= 0) break; }
      if (found >= 0) { cols[f] = found; used.add(found); } else cols[f] = -1;
    }
    return cols;
  }
  function guessHeader(rows) {
    let headerRow = 0, best = -1; const keys = Object.values(CAT_FIELDS).flat();
    rows.slice(0, 15).forEach((r, i) => { const sc = r.filter(c => keys.some(k => norm(c) && norm(c).includes(norm(k)))).length; if (sc > best) { best = sc; headerRow = i; } });
    const cols = guessCols(rows[headerRow] || [], CAT_FIELDS);
    if (cols.code < 0) { // no recognisable header: the column that looks most like barcodes
      const used = new Set(Object.values(cols)); const body = rows.slice(headerRow + 1, headerRow + 301); let bc = -1, bs = 0;
      for (let c = 0; c < (rows[headerRow] || []).length; c++) { if (used.has(c)) continue; const sc = body.filter(r => /^\d{5,14}$/.test(String(r[c] ?? "").trim())).length; if (sc > bs) { bs = sc; bc = c; } }
      if (bc >= 0 && bs >= body.length * 0.3) cols.code = bc;
    }
    return { headerRow, cols };
  }
  function catalogRows(rows, headerRow, cols) {
    const out = []; const seen = new Set();
    for (const r of rows.slice(headerRow + 1)) {
      const code = String(r[cols.code] ?? "").trim(); if (!code || seen.has(code)) continue; seen.add(code);
      if (code.length > 40) continue;
      out.push({ code, name: cols.name >= 0 ? String(r[cols.name] ?? "").trim().slice(0, 200) : "" });
    }
    return out;
  }
  /* a cell read twice (raw value, formatted text): a number whose text is only digits keeps its text (leading zeros of 00123) */
  function pickCell(raw, fmt) { return typeof raw === "number" && /^\d+$/.test(String(fmt ?? "")) ? String(fmt) : raw; }

  /* backup file from outside: rebuilt field by field. Anything that does not fit is dropped; null when it is not a backup at all. */
  const isObj = x => !!x && typeof x === "object" && !Array.isArray(x);
  const str = (x, max) => typeof x === "string" ? x.slice(0, max) : "";
  const num = x => typeof x === "number" && isFinite(x) ? x : null;
  const SAFE_ID = /^[\w\-.%~]{1,200}$/;
  const BAD_KEY = new Set(["__proto__", "constructor", "prototype"]);
  function validateBackup(d) {
    if (!isObj(d) || d.app !== "neeman-inventory" || !isObj(d.db) || !isObj(d.db.counts) || !isObj(d.db.lines)) return null;
    const out = { settings: {}, counts: Object.create(null), lines: Object.create(null), deleted: [] };
    const st = isObj(d.db.settings) ? d.db.settings : {};
    out.settings = { business: str(st.business, 120), branch: str(st.branch, 120), counter: str(st.counter, 120), continuous: st.continuous === true, pdfSort: st.pdfSort === "scan" ? "scan" : "name", lastBackupAt: num(st.lastBackupAt) || 0 };
    let open = 0;
    for (const [k, c] of Object.entries(d.db.counts)) {
      if (!isObj(c) || BAD_KEY.has(k) || !SAFE_ID.test(k) || c.id !== k || typeof c.name !== "string" || !["open", "closed"].includes(c.status) || num(c.startedAt) == null) continue;
      if (c.status === "open" && open++) continue; // one open count at most
      out.counts[k] = { id: k, name: str(c.name, 200), branch: str(c.branch, 120), counter: str(c.counter, 120), startedAt: c.startedAt, status: c.status, ...(c.status === "closed" ? { closedAt: num(c.closedAt) || c.startedAt } : {}) };
    }
    const okLine = (l, k) => isObj(l) && (k == null || l.id === k) && typeof l.id === "string" && !BAD_KEY.has(l.id) && l.id.length <= 300 && typeof l.countId === "string" && out.counts[l.countId] && typeof l.code === "string" && l.code.length <= 40 && num(l.qty) != null && l.qty >= 0 && l.qty < 1e7;
    const cleanLine = l => ({ id: l.id, countId: l.countId, code: l.code, name: str(l.name, 200), isNew: l.isNew === true, qty: l.qty, first: num(l.first) || 0, at: num(l.at) || 0, by: str(l.by, 120),
      log: (Array.isArray(l.log) ? l.log : []).filter(x => isObj(x) && num(x.qty) != null).slice(-20).map(x => ({ qty: x.qty, mode: x.mode === "add" ? "add" : "set", at: num(x.at) || 0 })) });
    for (const [k, l] of Object.entries(d.db.lines)) if (okLine(l, k)) out.lines[k] = cleanLine(l);
    for (const x of Array.isArray(d.db.deleted) ? d.db.deleted.slice(-2000) : []) if (isObj(x) && okLine(x.line, null)) out.deleted.push({ line: cleanLine(x.line), at: num(x.at) || 0, by: str(x.by, 120) });
    let cat = null;
    if (isObj(d.cat) && Array.isArray(d.cat.rows) && d.cat.rows.length <= 200000) {
      const rows = d.cat.rows.filter(r => isObj(r) && typeof r.code === "string" && r.code && r.code.length <= 40).map(r => ({ code: r.code, name: str(r.name, 200) }));
      if (rows.length) cat = { fname: str(d.cat.fname, 200), at: num(d.cat.at) || 0, rows };
    }
    return { db: { settings: out.settings, counts: Object.assign({}, out.counts), lines: Object.assign({}, out.lines), deleted: out.deleted }, cat };
  }

  return { matchTokens, looksLikeCode, lineKey, pickCell, validateBackup, esc, norm, digits, barcodeForms, buildIndex, lookup, searchNames, parseQty, applyQty, fmtQty, paginate, fitText, sortLines, totals, notCounted, CAT_FIELDS, guessCols, guessHeader, catalogRows };
})();
if (typeof module !== "undefined") module.exports = LOGIC;
