/*__LAYOUT__*/
(function(){
'use strict';
// Shop Cuts: reads the finished (Excel-calculated) cut sheets from the Ready to Fab folder and lets the shop tick off cuts.
var API_URL = '__WEBAPP__';
var PIN_KEY = 'ridgeway-crew-pin', PROG = 'shop-prog:', SUM = 'shop-sum:';
// One source, two apps: Shop Cuts (saw + assembly tablets) and Shop Welds (the welder's tablet, built with WELD = true).
// Welding is the last stage: Welding complete, signed off in Shop Welds, is what completes a job.
var WELD = /*__WELD__*/false;
// the welder signs off once per job; set this to true to bring back a Weld box on every rail tag
var WELD_BOXES = false;
// Weld progress is its own small record on the backend, 'prog:<file id>.w' (same format as the shop's; its 'fin' is the Welding complete
// sign-off and its 'tl' the weld tick times). Only Shop Welds writes it, and Shop Welds never writes the shop's record.
var WPROG = 'weld-prog:', WSUM = 'weld-sum:', UI = WELD ? 'weld-' : 'shop-';
// a tablet still on an old Shop Cuts completes a job at Assembly; from this day on Shop Welds still lists such a job until it's welded
var WELD_START = Date.UTC(2026, 10, 12, 8);
function isPreview(){ return false; }
function wId(id){ return id + '.w'; }
var el = function(id){ return document.getElementById(id); };
function esc(s){ return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// a short notice at the bottom of the screen
var VERSION = '__BUILD__', toastT = null;
function toast(t){ var b = el('toast'); b.textContent = t; b.hidden = false; b.classList.remove('out'); clearTimeout(toastT); toastT = setTimeout(function(){ b.classList.add('out'); setTimeout(function(){ b.hidden = true; }, 400); }, 3200); }
function msg(t, ok){ var m = el('msg'); m.hidden = !t; m.className = 'msg ' + (ok ? 'ok' : 'err'); m.textContent = t || ''; }
var lsMem = {};   // kept in memory when the tablet's storage is full (ticks also have a copy in the database: save.js)
function lsGet(k){ if (k in lsMem) return JSON.parse(lsMem[k]); try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
function lsSet(k, v){ var j = JSON.stringify(v);
  try { localStorage.setItem(k, j); delete lsMem[k]; return; } catch (e) {}
  // full: message pictures are the big thing in there and come back from the backend, so they make room
  try { if (k !== 'shop-msgs') localStorage.removeItem('shop-msgs'); localStorage.setItem(k, j); delete lsMem[k]; } catch (e) { lsMem[k] = j; } }

// ---------- tablet storage for job files (so jobs open with no signal) ----------
var dbp = null;
function db(){
  if (!dbp) dbp = new Promise(function(ok, bad){
    var r = indexedDB.open('ridgeway-shop', 1);
    r.onupgradeneeded = function(){ r.result.createObjectStore('files', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = function(){ ok(r.result); }; r.onerror = function(){ bad(r.error); };
  });
  return dbp;
}
function store(name, mode, fn){ return db().then(function(d){ return new Promise(function(ok, bad){ var tx = d.transaction(name, mode), q = fn(tx.objectStore(name)); tx.oncomplete = function(){ ok(q && q.result); }; tx.onerror = function(){ bad(tx.error); }; }); }); }
function fileGet(id){ return store('files', 'readonly', function(s){ return s.get(id); }).catch(function(){ return null; }); }
function filePut(f){ return store('files', 'readwrite', function(s){ return s.put(f); }).catch(function(){}); }
function fileDel(id){ return store('files', 'readwrite', function(s){ return s.delete(id); }).catch(function(){}); }
function fileKeys(){ return store('files', 'readonly', function(s){ return s.getAllKeys(); }).catch(function(){ return []; }); }
function kvGet(k){ return store('kv', 'readonly', function(s){ return s.get(k); }).catch(function(){ return null; }); }
function kvSet(k, v){ return store('kv', 'readwrite', function(s){ return s.put(v, k); }).catch(function(){}); }

// ---------- talking to the Google script ----------
function getPin(){ try { return localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; } }
function setPin(p){ try { if (p) localStorage.setItem(PIN_KEY, p); else localStorage.removeItem(PIN_KEY); } catch (e) {} if (p){ pinChanged = false; window.dispatchEvent(new Event('crewpin')); } }
// ---------- crew PIN sign-in (this block is the same in Rail Measure, Shop Cuts / Shop Welds and Handrail Wizard) ----------
// When the crew PIN is changed, a device that has the old PIN and the Crew Board's crew code saved gets the new PIN by itself.
// Anything else is asked for the new PIN once. 'ridgeway-dev' is the pass the script gives a device that has been in.
var pinChanged = false, pinSwap = null, PIN_CHANGED = 'The crew PIN has changed. Enter the new one once on this device. Ask Matt if you don’t have it.';
function pinLs(k, v){ try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) {} return ''; }
function crewFetch(body){
  var dev = pinLs('ridgeway-dev'); if (dev) body.dev = dev;
  return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
    .then(function(r){ return r.json(); }, function(){ throw { code: 'offline', message: 'no signal' }; })
    .then(function(res){ if (res && res.dev) pinLs('ridgeway-dev', res.dev); return res; });
}
function crewSend(body){
  return crewFetch(body).then(function(res){
    if (!res || !(res.swap || res.error === 'bad pin')) return res;
    var now = getPin();
    if (now && now !== body.pin){ body.pin = now; return crewFetch(body); }   // another request or app already has the new PIN
    if (!res.swap) return res;
    var code = pinLs('cjb-code'), done = function(){ pinSwap = null; };
    if (!pinSwap){ pinSwap = code ? crewFetch({ action: 'swappin', pin: body.pin, code: code }) : Promise.resolve(null); pinSwap.then(done, done); }
    return pinSwap.then(function(r){
      if (r && r.ok && r.pin){ if (getPin() !== r.pin) setPin(r.pin); body.pin = r.pin; return crewFetch(body); }
      if (r && r.error !== 'bad pin') return r;   // locked or the script is busy: keep the PIN and try again later
      pinChanged = true; return { ok: false, error: 'bad pin' };
    });
  });
}
function askPin(why, then){
  var m = el('modal'), inp = el('modalInput');
  el('modalText').textContent = pinChanged ? PIN_CHANGED : why || 'Enter the crew PIN once on this tablet.';
  inp.hidden = false; inp.value = ''; m.hidden = false; setTimeout(function(){ inp.focus(); }, 150);
  el('modalNo').onclick = function(){ m.hidden = true; inp.hidden = true; };
  el('modalYes').onclick = function(){ var v = inp.value.trim(); if (!v) return inp.focus(); setPin(v); m.hidden = true; inp.hidden = true; if (then) then(); };
  inp.onkeydown = function(e){ if (e.key === 'Enter') el('modalYes').click(); };
}
function api(action, extra){
  var pin = getPin();
  if (!pin) return Promise.reject({ code: 'pin' });
  var body = { action: action, pin: pin }; for (var k in extra) body[k] = extra[k];
  return crewSend(body).then(function(res){
      if (res && res.ok) return res;
      if (res && res.error === 'bad pin'){ setPin(''); throw { code: 'pin', message: 'wrong PIN' }; }
      throw { code: 'script', message: res && res.error ? res.error : 'no reply' };
    });
}

// ---------- job list ----------
var jobs = [], doneJobs = null, DONE_DAYS = 50, holdJobs = lsGet('shop-hold') || [], pdfJobs = lsGet('shop-pdfs') || [], jobNotes = lsGet('shop-notes') || {};
// the manager's note on a job: shown on its card and at the top of the job on every tab
function noteOf(id){ var n = jobNotes[id]; return n && n.t ? n.t : ''; }
function noteLine(id){ var t = noteOf(id); return t ? '<span class="jnote"><b>Special instructions</b>' + esc(t) + '</span>' : ''; }
function noteBanner(id){ var t = noteOf(id); return t ? '<div class="jobnote"><b>Special instructions</b><span>' + esc(t) + '</span></div>' : ''; }
// priority order set from the manager screen (file ids, most urgent first); other jobs follow, newest first
var prio = lsGet('shop-prio') || [];
// the office's own order for the other jobs (manager screen); used inside In progress and Not started, ahead of the automatic order
var jorder = lsGet('shop-order') || [];
// remakes sent from the manager screen: one or more rails of a job, shown on their own with their own ticks
// { id, file, name, tags: ['404.1', …], note, at }. Ticks are saved under 'rm' + id, so the original job's ticks are never touched.
var remakes = lsGet('shop-remakes') || [];
function remakeJob(rm){
  var src = jobs.concat(doneJobs || []).filter(function(f){ return f.id === rm.file; })[0];
  return { id: 'rm' + rm.id, src: rm.file, name: rm.name, updated: src ? src.updated : 0, remake: rm };
}
function orderRank(id){ var i = jorder.indexOf(id); return i < 0 ? Infinity : i; }
function byOrder(fallback){ return function(a, b){ var ra = orderRank(jobs[a].id), rb = orderRank(jobs[b].id); return ra !== rb ? (ra < rb ? -1 : 1) : fallback(a, b); }; }
function jobPct(k){ var s = lsGet(SUM + jobs[k].id), p = s && s.total ? s.done / s.total : 0; return s && (s.done > 0 || s.fin) ? p : -1; }
// the job list's groups, same on the tablet and in the manager screen
function listGroups(){
  var ks = jobs.map(function(f, k){ return k; }), pct = ks.map(jobPct);
  var atw = ks.filter(function(k){ var s = lsGet(SUM + jobs[k].id); return !!(s && s.asm); });
  var pri = ks.filter(function(k){ return atw.indexOf(k) < 0 && prioRank(jobs[k].id) < Infinity; });
  var prog = ks.filter(function(k){ return atw.indexOf(k) < 0 && pri.indexOf(k) < 0 && pct[k] >= 0; }).sort(byOrder(function(a, b){ return pct[b] - pct[a] || a - b; }));
  var rest = ks.filter(function(k){ return atw.indexOf(k) < 0 && pri.indexOf(k) < 0 && prog.indexOf(k) < 0; }).sort(byOrder(function(a, b){ return a - b; }));
  return { pri: pri, prog: prog, rest: rest, atw: atw };
}
// the job order's two groups with the stair-sheet PDF jobs mixed in: [{ id, k } for a cut sheet, { id, q, f } for a PDF job], your order first
function ordItems(G){
  var it = function(k){ return { id: jobs[k].id, k: k }; };
  var pd = function(started){ var a = []; pdfJobs.forEach(function(f, q){ var s = lsGet('pdfsum:' + f.id); if (!pdfIsJob(f) || prioRank(f.id) < Infinity || !!(s && s.done) !== started) return; a.push({ id: f.id, q: q, f: f }); }); return a; };
  var srt = function(a){ a.forEach(function(x, i){ x.i = i; }); return a.sort(function(x, y){ var rx = orderRank(x.id), ry = orderRank(y.id); return rx !== ry ? (rx < ry ? -1 : 1) : x.i - y.i; }); };
  return { prog: srt(G.prog.map(it).concat(pd(true))), rest: srt(pd(false).concat(G.rest.map(it))) };
}
function prioRank(id){ var i = prio.indexOf(id); return i < 0 ? Infinity : i; }
// the #number on a card: its place among the priority jobs still on the card (completed, assembled or removed jobs don't hold a number)
var prioLive = [];
function prioNum(id){ var i = prioLive.indexOf(id); return i < 0 ? Infinity : i; }
function applyPrio(){ jobs.sort(function(a, b){ var ra = prioRank(a.id), rb = prioRank(b.id); return ra !== rb ? (ra < rb ? -1 : 1) : b.updated - a.updated; }); }
// newer backend actions first; if Apps Script hasn't been redeployed yet, fall back to the old ones
function apiNew(a2, a1, extra){ return pApi(a2, extra, 45000).catch(function(e){ if (e && /unknown request|not available/i.test(e.message || '')) return pApi(a1, extra, 45000); throw e; }); }
function ring(p){
  var r = 26, c = 2 * Math.PI * r, d = Math.max(0, Math.min(1, p)) * c;
  return '<svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="#E4EBF2" stroke-width="8"/>' +
    '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="' + (p >= 1 ? '#2E6B2A' : 'var(--accent)') + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + d + ' ' + c + '" transform="rotate(-90 32 32)"/>' +
    '<text x="32" y="37" text-anchor="middle">' + Math.round(p * 100) + '%</text></svg>';
}
// completed in the last 50 days: from the backend's Completed folder, plus any this tablet signed off (in case the backend is older or offline)
function completedList(){
  var cut = Date.now() - DONE_DAYS * 864e5, out = [], ids = {};
  jobs.forEach(function(f){ ids[f.id] = 1; });
  var late = {}; lateCand().forEach(function(d){ late[d.id] = 1; });
  (doneJobs || []).forEach(function(d){ if (d.doneAt >= cut && !ids[d.id] && !late[d.id]){ ids[d.id] = 1; out.push(d); } });
  try { for (var i = 0; i < localStorage.length; i++){ var k = localStorage.key(i); if (k.indexOf(WPROG) !== 0) continue; var id = k.slice(WPROG.length);
    if (ids[id] || late[id]) continue; var pp = lsGet(k); if (pp && pp.name && pp.fin && pp.fin.at >= cut){ ids[id] = 1; out.push({ id: id, name: pp.name, updated: 0, doneAt: pp.fin.at, by: pp.fin.by }); } } } catch (e) {}
  return out.sort(function(a, b){ return b.doneAt - a.doneAt; });
}
// Shop Welds only: jobs an old Shop Cuts tablet moved to Completed at Assembly, before they were welded.
// lateCand = might be one (not known as welded on this tablet); lateJobs = checked against the backend this session, so they're listed.
var wChecked = {};
function lateCand(){ if (!WELD) return []; return (doneJobs || []).filter(function(d){ return (isPreview() || d.doneAt >= WELD_START) && !wLoad(d.id).fin; }).map(function(d){ return { id: d.id, name: d.name, updated: d.updated, late: 1, by: d.by, doneAt: d.doneAt }; }); }
function lateJobs(){ return lateCand().filter(function(d){ return wChecked[d.id]; }); }
var shownDone = [], doneQuery = '';
// search inside Completed: hides rows that don't match, without redrawing (so the keyboard stays up)
function filterDone(){
  var q = doneQuery.trim().toLowerCase(), words = q ? q.split(/\s+/) : [], n = 0, rows = document.querySelectorAll('#jobs .job[data-d]');
  Array.prototype.forEach.call(rows, function(r){ var nm = r.getAttribute('data-name') || '', hit = words.every(function(w){ return nm.indexOf(w) >= 0; }); r.hidden = !hit; if (hit) n++; });
  var c = el('doneN'), none = el('doneNone'); if (c) c.textContent = q ? n + ' of ' + rows.length : ''; if (none) none.hidden = !(q && !n);
}
document.addEventListener('input', function(e){ if (e.target && e.target.id === 'doneQ'){ doneQuery = e.target.value; filterDone(); } });
// the status line under a job on the list
function jobStatus(s){
  var day = function(t){ return esc(new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })); };
  if (s && s.asm){
    var ws = lsGet(WSUM + s.id) || {};
    if (ws.fin) return '<span class="fin-tag">✓ Welded · ' + esc(ws.fin.by) + ' · ' + day(ws.fin.at) + '</span>';
    return '<span class="fin-tag">✓ Assembled · ' + esc(s.asm.by) + ' · ' + day(s.asm.at) + '</span> · <span class="atweld">' + (ws.d ? ws.d + ' of ' + ws.n + ' welded' : 'waiting on welding') + '</span>';
  }
  if (s && s.total && s.done >= s.total) return '<span class="signoff">All ticked · sign off Assembly complete</span>' + (s.fin ? ' · <span class="fin-tag">✓ Cut · ' + esc(s.fin.by) + '</span>' : '');
  if (s && s.fin) return '<span class="fin-tag">✓ Cut · ' + esc(s.fin.by) + ' · ' + day(s.fin.at) + '</span>';
  return s && s.total ? s.done + ' of ' + s.total + ' ticked' : 'Not started';
}
// Cut lists: PDFs the office drops in Ready To Fab (rolling lists, one-off cut lists). They open full screen, page by page.
function pdfBtn(f, k, have, pr){
  var on = have.indexOf(f.id) >= 0, q = lsGet('pdfsum:' + f.id), p = q && q.total ? q.done / q.total : 0;
  return '<button type="button" class="job pdfjob' + (q && q.total && q.done >= q.total ? ' done' : '') + '" data-pdf="' + k + '">' + ring(p) + '<span class="t"><b>' + (pr != null && pr < Infinity ? '<span class="pri">#' + (pr + 1) + '</span>' : '') + esc(f.name.replace(/\.pdf$/i, '')) + '</b>' +
    '<span class="s">' + unsentTag(f.id) + (q && q.total ? (q.done || !q.job ? q.done + ' of ' + q.total + ' ticked' : 'Not started') : pdfIsJob(f) ? 'Not started' : 'Cut list') + ' · saved ' + esc(new Date(f.updated).toLocaleDateString([], { month: 'short', day: 'numeric' })) + (on ? ' · <span class="offline">✓ on tablet</span>' : '') + '</span>' + noteLine(f.id) + '</span>' + (q && q.tag ? cntHtml(q.tag) : '') + '</button>';
}
// stair sheets sit in the job list like any job (In progress or Not started); other PDF cut lists keep their own card
function pdfIsJob(f){ var q = lsGet('pdfsum:' + f.id); return !!(q && q.job) || /\bstairs?\b/i.test(f.name); }
function pdfJobCards(have, started){ return pdfJobs.map(function(f, k){ var q = lsGet('pdfsum:' + f.id);
  if (!pdfIsJob(f) || prioRank(f.id) < Infinity || !!(q && q.done) !== started) return ''; return pdfBtn(f, k, have); }).join(''); }
function pdfCard(have){
  if (WELD) return '';
  var list = pdfJobs.map(function(f, k){ return prioRank(f.id) < Infinity || pdfIsJob(f) ? '' : pdfBtn(f, k, have); }).join('');
  if (!list) return '';
  return '<div class="prcard pdfcard"><div class="prhead"><span class="prflame" aria-hidden="true">' + PDF_ICON + '</span>Cut lists</div>' + list + '</div>';
}
var PDF_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" style="vertical-align:-4px"><path d="M6 2h8l5 5v15H6z" fill="currentColor"/><path d="M14 2v5h5" fill="none" stroke="#fff" stroke-width="1.6"/></svg>';
var PDFJS = '';   // the PDF viewer (pdf.js 3.11.174) sits beside the app, so PDFs open with no signal from day one
function pdfLib(){
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise(function(ok, no){ var sc = document.createElement('script'); sc.src = PDFJS + 'pdf.min.js';
    sc.onload = function(){ try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); } catch (e) { no(e); } };
    sc.onerror = function(){ no(new Error('the PDF viewer didn’t load, tap Refresh list with signal and try again')); }; document.head.appendChild(sc); });
}
function openPdf(f){
  if (!f) return;
  msg('Opening ' + f.name.replace(/\.pdf$/i, '') + '…', true);
  fileGet(f.id).then(function(local){
    if (local && local.updated >= f.updated) return showPdf(f, local.b64);
    return apiNew('fabopen2', 'fabopen', { id: f.id }).then(function(r){ filePut({ id: f.id, name: f.name, updated: f.updated, b64: r.b64 }); return showPdf(f, r.b64); },
      function(e){ if (local) return showPdf(f, local.b64); if (e.code === 'pin') return askPin('Enter the crew PIN once on this tablet.', function(){ openPdf(f); }); msg('Couldn’t open it (' + (e.message || 'no signal') + ').'); });
  });
}
function showPdf(f, b64){
  var v = el('pdfv'); if (!v){ v = document.createElement('div'); v.id = 'pdfv'; document.body.appendChild(v); }
  v.innerHTML = '<div class="pdfbar"><button type="button" class="pdfback" aria-label="Back">‹</button><div class="pdft"><div class="eyebrow" id="pdfSub">Cut list</div><h2>' + esc(f.name.replace(/\.pdf$/i, '')) + '</h2></div>' +
    '<button type="button" class="btn pdftog">Original PDF</button></div><div class="pdflist"><div class="empty">Loading…</div></div><div class="pdfpages" hidden></div>';
  v.hidden = false; document.body.classList.add('pdfopen'); v.scrollTop = 0;
  v.querySelector('.pdfback').onclick = function(){ v.hidden = true; v.innerHTML = ''; document.body.classList.remove('pdfopen'); pdfCur = null; renderList(false); };
  var bin = atob(b64), bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return pdfLib().then(function(lib){ return lib.getDocument({ data: bytes }).promise; }).then(function(doc){
    msg('');
    var pages = v.querySelector('.pdfpages'), drawn = false;
    v.querySelector('.pdftog').onclick = function(){
      var show = pages.hidden; pages.hidden = !show; v.querySelector('.pdflist').hidden = show; this.textContent = show ? 'Tick list' : 'Original PDF';
      if (show && !drawn){ drawn = true; pdfDraw(doc, pages); }
    };
    return pdfLines(doc).then(function(lines){
      var mj = miterParse(lines);   // a post bottom miter sheet (rock posts): its own tabs
      if (mj){ pdfCur = { f: f, miter: mj, tab: 'saw', st: decodeProg(lsGet(progKey(f.id))) }; pdfRender(); pdfSync(); return; }
      var sj = stairParse(lines);   // stair sheets: a drawing and a cut list for each stair
      if (sj){ pdfCur = { f: f, stair: sj, doc: doc, tab: lsGet('pdftab:' + f.id) || '', st: decodeProg(lsGet(progKey(f.id))), wst: decodeProg(lsGet(progKey(wId(f.id)))) }; pdfRender(); pdfSync(); stairWSync(); return; }
      var blocks = pdfBlocks(lines);
      if (!blocks.some(function(b){ return b.rows; })){ v.querySelector('.pdftog').click(); v.querySelector('.pdftog').hidden = true; return; }   // nothing to tick: just the pages
      pdfCur = { f: f, blocks: blocks, st: decodeProg(lsGet(progKey(f.id))) };
      pdfRender(); pdfSync();
    });
  }).catch(function(e){ var box = v.querySelector('.pdflist'); if (box) box.innerHTML = '<div class="empty">Couldn’t show this PDF (' + esc(e && e.message ? e.message : String(e)) + ').</div>'; msg(''); });
}
function pdfDraw(doc, box){
  var W = Math.min(box.clientWidth || window.innerWidth, 1400) - 28, dpr = window.devicePixelRatio || 1, n = 0;
  var next = function(){ if (++n > doc.numPages) return; return doc.getPage(n).then(function(pg){
    var vp0 = pg.getViewport({ scale: 1 }), sc = W / vp0.width, vp = pg.getViewport({ scale: sc * dpr }), cv = document.createElement('canvas');
    cv.width = vp.width; cv.height = vp.height; cv.style.width = W + 'px'; cv.className = 'pdfpage'; box.appendChild(cv);
    var pn = n; cv.onclick = function(){ var big = document.createElement('canvas'), vb = pg.getViewport({ scale: Math.min(2600 / vp0.width, 3.2) }); big.width = vb.width; big.height = vb.height;
      pg.render({ canvasContext: big.getContext('2d'), viewport: vb }).promise.then(function(){ pdfZoom(big.toDataURL('image/png'), 'Page ' + pn + ' of ' + doc.numPages); }); };
    return pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(next); }); };
  next();
}
// the PDF's text, line by line (top to bottom, page by page), each line split into cells where there's a wide gap
function pdfLines(doc){
  var out = [], n = 0;
  var next = function(){ if (++n > doc.numPages) return out; return doc.getPage(n).then(function(pg){ return pg.getTextContent(); }).then(function(tc){
    var rows = {};
    tc.items.forEach(function(it){ if (!it.str || !it.str.trim()) return; var y = Math.round(it.transform[5] / 3); (rows[y] = rows[y] || []).push({ x: it.transform[4], w: it.width || 0, t: it.str, h: Math.abs(it.transform[0]) || 10 }); });
    Object.keys(rows).map(Number).sort(function(a, b){ return b - a; }).forEach(function(y){
      var its = rows[y].sort(function(a, b){ return a.x - b.x; }), cells = [];
      its.forEach(function(it){ var c = cells[cells.length - 1]; if (c && it.x - (c.x2) < Math.max(4, it.h * .6)) { c.t += (it.x - c.x2 > it.h * .15 ? ' ' : '') + it.t; c.x2 = it.x + it.w; } else cells.push({ x: it.x, x2: it.x + it.w, t: it.t }); });
      cells.forEach(function(c){ c.t = c.t.replace(/\s+/g, ' ').trim(); });
      out.push({ page: n, cells: cells.filter(function(c){ return c.t; }) });
    });
    return next(); }); };
  return next();
}
// headings and notes as text; a line of 3+ word-only cells starts a table, and the lines under it with 2+ cells are its rows
function pdfBlocks(lines){
  var blocks = [], tb = null, seen = {};
  var isHead = function(l){ return l.cells.length >= 3 && l.cells.every(function(c){ return !/\d/.test(c.t) && c.t.length < 40; }); };
  lines.forEach(function(l){
    if (isHead(l)){ tb = { head: l.cells, rows: [] }; blocks.push(tb); return; }
    if (tb && l.cells.length >= 2){
      var cols = tb.head.map(function(){ return []; });
      l.cells.forEach(function(c){ var k = 0; tb.head.forEach(function(h, hi){ if (h.x <= c.x + 6) k = hi; }); cols[k].push(c.t); });
      var tag = l.cells[0].t, key = 'R:' + tag; seen[key] = (seen[key] || 0) + 1; if (seen[key] > 1) key += '#' + seen[key];
      tb.rows.push({ key: key, cols: cols.map(function(a){ return a.join(' '); }) }); return;
    }
    tb = null;
    var txt = l.cells.map(function(c){ return c.t; }).join('  '), last = blocks[blocks.length - 1];
    var t0 = txt.replace(/\dx\d/g, '00'), title = /^[^a-z]{6,}$/.test(t0) && /[A-Z]{3}/.test(t0) || /^OPTION \d/.test(txt);
    if (!title && last && last.text && !last.title) last.text += ' ' + txt; else blocks.push({ text: txt, title: title });
  });
  return blocks;
}
var pdfCur = null, pdfTimer = null;
function pdfRender(){
  var v = el('pdfv'), box = v && v.querySelector('.pdflist'); if (!box || !pdfCur) return;
  if (pdfCur.miter) return miterRender(v, box);
  if (pdfCur.stair){ lsSet('pdftab:' + pdfCur.f.id, pdfCur.tab); return stairRender(v, box); }
  var st = pdfCur.st, all = 0, got = 0;
  var h = pdfCur.blocks.map(function(b){
    if (b.text) return b.title ? '<h3 class="pdfh">' + esc(b.text) + '</h3>' : '<p class="pdfnote">' + esc(b.text) + '</p>';
    var head = '<tr class="hdr">' + b.head.map(function(c, i){ return '<td class="c b">' + esc(c.t) + '</td>' + (i === 0 ? '<td class="c b vhd">✓</td>' : ''); }).join('') + '</tr>';
    return '<div class="pdftbl"><table class="sheet pdfsheet">' + head + b.rows.map(function(r, ri){ all++; var on = !!st.done[r.key]; if (on) got++;
      return '<tr class="data' + (on ? ' rowdone' : '') + '" data-pk="' + esc(r.key) + '"' + (ri % 2 ? ' style="background:#FFF2CC"' : '') + '>' + r.cols.map(function(t, i){
        return '<td class="c' + (i < 2 ? ' b big' : '') + (i >= 3 ? ' pdfwide' : '') + '">' + measure(t.replace(/(\d+)\s+(\d+\/\d+)/g, '$1\u00a0$2')) + '</td>' + (i === 0 ? '<td class="chk' + (on ? ' on' : '') + '"><span class="box" role="checkbox" aria-checked="' + on + '">✓</span></td>' : ''); }).join('') + '</tr>'; }).join('') + '</table></div>';
  }).join('');
  box.innerHTML = noteBanner(pdfCur.f.id) + h + '<div class="pdfhint">Tap a row when it’s done. Tap again to undo.</div>';
  var sub = el('pdfSub'); if (sub) sub.textContent = got + ' of ' + all + ' ticked';
  lsSet('pdfsum:' + pdfCur.f.id, { done: got, total: all });
  box.onclick = function(e){ var tr = e.target.closest('tr[data-pk]'); if (!tr || !pdfCur) return;
    pdfToggle(tr.getAttribute('data-pk')); };
}
// quiet: change the tick only (several in a row); pdfToggle(null) then saves, redraws and shares them
function pdfToggle(k, quiet){
  var v = el('pdfv'), t = nowSec(), st2 = pdfCur.st; st2.un = st2.un || {};
  if (k != null) t = after(st2, k);
  if (k != null){ if (st2.done[k]){ delete st2.done[k]; st2.un[k] = t; } else { st2.done[k] = t; delete st2.un[k]; } }
  if (quiet) return;
  st2.t = Date.now(); st2.name = pdfCur.f.name; lsSet(progKey(pdfCur.f.id), encodeProg(st2)); markUnsent(progKey(pdfCur.f.id), pdfCur.f.id, pdfCur.f.name); var y = v.scrollTop; pdfRender(); v.scrollTop = y;
  clearTimeout(pdfTimer); pdfTimer = setTimeout(pdfSync, 800);
}
// ---- Stair sheets: a PDF with, for each stair, a drawing page and a cut list page (TOP RAIL / POSTS / CHANNEL / PICKETS tables).
// Tabs: "Cut by size" (the same cut from every stair together, for the saw) and one tab per stair (its drawing and its pieces).
// Ticks: 'S<stair>:<section letter><row>' (one per piece row; a picket row is all the pickets for that opening).
var STAIR_SECS = [[/^TOP RAIL\b/, 't', 'Top rail'], [/^POSTS?\b/, 'p', 'Posts'], [/^CHANNELS?\b/, 'c', 'Channel'], [/^PICKETS?\b/, 'k', 'Pickets'], [/^(SLEEVES?|CAPS?|PLATES?|BRACKETS?)\b/, 'x', '']];
function stairParse(lines){
  var tx = function(l){ return l.cells.map(function(c){ return c.t; }).join(' '); };
  var pages = {}; lines.forEach(function(l){ (pages[l.page] = pages[l.page] || []).push(l); });
  var stairs = [], byTitle = {};
  Object.keys(pages).map(Number).sort(function(a, b){ return a - b; }).forEach(function(pn){
    var L = pages[pn], title = '', sub = '';
    L.forEach(function(l){ var t = tx(l);
      if (!title && l.cells.length === 1 && l.cells[0].x < 80 && /[A-Z]{2}/.test(t) && !/^(TOP RAIL|POSTS?|CHANNEL|PICKETS?|MOUNT|PLAN VIEW|CUT LIST)\b/.test(t) && !/CHECK AGAINST/i.test(t)) title = t;
      if (!sub && /\bpage \d+ of \d+\b/i.test(t)) sub = t; });
    if (!title) return;
    var s = byTitle[title]; if (!s){ s = byTitle[title] = { title: title, sub: '', spec: [], draw: null, secs: [], warn: '' }; stairs.push(s); }
    if (!s.sub && sub) s.sub = sub.replace(/\s*·\s*page \d+ of \d+/i, '');
    L.forEach(function(l){ if (/CHECK AGAINST/i.test(tx(l))) s.warn = tx(l); });
    if (!s.spec.length) L.forEach(function(l){ if (l.cells.length >= 4 && l.cells.length % 2 === 0 && /^(TOP RAIL|MOUNT)$/.test(l.cells[0].t)) for (var i = 0; i < l.cells.length; i += 2) s.spec.push([l.cells[i].t, l.cells[i + 1].t]); });
    var sec = null, found = false;
    L.forEach(function(l){ var t = tx(l), m = null;
      if (l.cells.length === 1){ STAIR_SECS.forEach(function(d){ if (!m && d[0].test(t) && / · |\(/.test(t)) m = d; }); }
      if (m){ var parts = t.split(/\s+·\s+/), head = parts[0];
        sec = { k: m[1], name: m[2] || head, mat: head.replace(m[0], '').replace(/\s*\(length = long side\)/i, '').trim(), notes: parts.slice(1).filter(function(n){ return !/channel marks/i.test(n); }), head: null, rows: [] }; s.secs.push(sec); found = true; return; }
      if (/^CUT LIST$/.test(t)){ sec = null; return; }
      if (!sec) return;
      if (!sec.head){ if (l.cells.length >= 2) sec.head = l.cells; return; }
      if (l.cells.length < 2){ sec = null; return; }
      var o = {}; l.cells.forEach(function(c){ var k = 0; sec.head.forEach(function(h, q){ if (h.x <= c.x + 6) k = q; }); o[k] = (o[k] ? o[k] + ' ' : '') + c.t; });
      sec.rows.push(sec.head.map(function(h, q){ return o[q] || ''; }));
    });
    if (!found && !s.draw) s.draw = pn;
  });
  stairs = stairs.filter(function(s){ return s.secs.some(function(c){ return c.rows.length; }); });
  if (!stairs.length || !stairs.some(function(s){ return s.secs.some(function(c){ return c.k === 'p'; }); })) return null;
  // the job: the words every stair title starts with ("KKAP SS5"); each stair's own name is the rest ("EAST RH")
  var w0 = stairs[0].title.split(/\s+/), n = w0.length;
  stairs.forEach(function(s){ var w = s.title.split(/\s+/), i = 0; while (i < n && i < w.length && w[i] === w0[i]) i++; n = i; });
  if (stairs.length === 1) n = Math.max(0, w0.length - 2);
  stairs.forEach(function(s, i){ s.i = i; s.name = s.title.split(/\s+/).slice(n).join(' ') || s.title;
    s.secs.forEach(function(c){ c.rows = c.rows.map(function(r, j){ return { key: 'S' + i + ':' + c.k + j, cells: r }; }); }); });
  return { job: w0.slice(0, n).join(' '), stairs: stairs };
}
// what each column of a stair table is: the piece, its length, a cut angle, a count, or something to read
function stairCols(c){
  return c.head.map(function(h, q){ var t = h.t;
    if (q === 0) return 'name'; if (/^length$/i.test(t)) return 'len'; if (/\bface$/i.test(t)) return 'skip'; if (/\bcut$/i.test(t)) return 'cut'; if (/^(count|qty|punches)$/i.test(t)) return 'n'; return 'info'; });
}
// a piece's short name: its code when it has one (P1, CH3), otherwise the whole name (Top rail 1)
function stairId(t){ var w = String(t || '').split(/\s+/); return /^[A-Z]{1,3}\d+[A-Z]?$/.test(w[0]) ? [w[0], w.slice(1).join(' ')] : [String(t || ''), '']; }
function stairCutLabel(t){ return String(t).replace(/\s*cut$/i, ''); }
function stairDraw(pn, crop, H){
  var C = H || pdfCur, img = C.img = C.img || {};
  if (crop) return stairDraw(pn, false, C).then(function(u){ if (img['c' + pn]) return img['c' + pn]; return new Promise(function(ok){ var im = new Image(); im.onload = function(){
    var y = Math.round(im.height * 0.165), cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height - y; cv.getContext('2d').drawImage(im, 0, -y); ok(img['c' + pn] = cv.toDataURL('image/png')); }; im.src = u; }); });
  if (img[pn]) return Promise.resolve(img[pn]);
  return C.doc.getPage(pn).then(function(pg){ var vp0 = pg.getViewport({ scale: 1 }), sc = Math.min(2600 / vp0.width, 3.2), vp = pg.getViewport({ scale: sc }), cv = document.createElement('canvas');
    cv.width = vp.width; cv.height = vp.height; return pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function(){ return (img[pn] = cv.toDataURL('image/png')); }); });
}
function stairRows(c, on, tick, fr, cutChips){
  var cols = stairCols(c), nq = cols.indexOf('n'), lq = cols.indexOf('len'), bare = c.k === 'c';
  if (bare) nq = -1; // channel: just the piece, its length and its cuts
  return '<div class="slist">' + c.rows.map(function(r){ var cl = r.cells, o = tick && on(r.key), nm = stairId(cl[0]), id = nm[0], rest = nm[1];
            var info = bare ? '' : cols.map(function(k, q){ return k === 'info' && cl[q] && cl[q] !== '–' ? '<span class="sinfo"><em>' + esc(c.head[q].t) + '</em>' + fr(cl[q]) + '</span>' : ''; }).join('');
            return '<div class="srow' + (o ? ' sdone' : '') + '">' + (tick ? tick([r.key], 'Done') : '') + '<div class="sid"><b>' + esc(id) + '</b>' + (rest ? '<span>' + esc(rest) + '</span>' : '') + '</div><div class="smain"><div class="sline">' +
              (lq >= 0 ? '<b class="slen">' + fr(cl[lq]) + '</b>' : '') + (nq >= 0 && c.k === 'k' ? '<span class="sqty">× ' + esc(cl[nq]) + '</span>' : '') + cutChips(c, cols, cl) + '</div>' +
              (info || nq >= 0 && c.k !== 'k' ? '<div class="sinfos">' + (nq >= 0 && c.k !== 'k' ? '<span class="sinfo"><em>' + esc(c.head[nq].t) + '</em>' + esc(cl[nq]) + '</span>' : '') + info + '</div>' : '') + '</div></div>'; }).join('') + '</div>';
}
function stairRender(v, box){
  var S = pdfCur.stair, st = pdfCur.st, on = function(k){ return !!st.done[k]; };
  var fr = function(t){ return measure(String(t || '').replace(/(\d+)\s+(\d+\/\d+)/g, '$1 $2')); };
  var rowsOf = function(s){ var a = []; s.secs.forEach(function(c){ c.rows.forEach(function(r){ a.push(r); }); }); return a; };
  var all = 0, got = 0, per = S.stairs.map(function(s){ var a = rowsOf(s), d = a.filter(function(r){ return on(r.key); }).length; all += a.length; got += d; return [d, a.length]; });
  // a tab per kind of piece (Posts, Channel, Top rail, Pickets), stair by stair; then a tab per stair; then the same cut together
  var kinds = [['p', 'Posts'], ['c', 'Channel'], ['t', 'Top rail'], ['k', 'Pickets'], ['x', 'Other']].map(function(d){
    var keys = []; S.stairs.forEach(function(s){ s.secs.forEach(function(c){ if (c.k === d[0]) c.rows.forEach(function(r){ keys.push(r.key); }); }); });
    return ['k' + d[0], d[1], keys.filter(on).length, keys.length]; }).filter(function(t){ return t[3]; });
  var tabs = kinds.concat(S.stairs.map(function(s, i){ return ['s' + i, s.name, pdfCur.wst.done['SW' + s.i] ? 1 : 0, 1, 1]; })).concat(S.stairs.length > 1 ? [['saw', 'Cut by size', got, all]] : []);
  var T = pdfCur.tab; if (!tabs.some(function(t){ return t[0] === T; })) T = pdfCur.tab = tabs[0][0];
  var tb = function(t){ return '<button type="button" class="tab' + (t[0] === T ? ' on' : '') + (t[3] && t[2] === t[3] ? ' full' : '') + '" data-mtab="' + t[0] + '">' + esc(t[1]) + '<small>' + (t[4] ? (t[2] ? 'Welded' : 'Not welded') : t[2] + '/' + t[3]) + '</small></button>'; };
  // two rows that both fit the screen: the kinds of piece + Cut by size, then the stairs
  var row = function(ts){ return '<div class="srowtabs">' + ts.map(tb).join('') + '</div>'; };
  var bar = '<div class="tabs mtabs stabs">' + row(tabs.filter(function(t){ return !t[4]; })) + row(tabs.filter(function(t){ return t[4]; })) + '</div>';
  var tick = function(keys, lab){ var d = keys.filter(on).length, o = d === keys.length;
    return '<button type="button" class="sbox' + (o ? ' on' : d ? ' part' : '') + '" data-sk="' + esc(keys.join(',')) + '" aria-pressed="' + o + '" aria-label="' + esc(lab) + '">' + (o ? '✓' : d ? d + '/' + keys.length : '') + '</button>'; };
  var cutChips = function(c, cols, r){ return cols.map(function(k, q){ return k === 'cut' ? '<span class="schip' + (/^0°?$/.test(r[q].trim()) ? ' sq' : '') + '"><em>' + esc(stairCutLabel(c.head[q].t)) + '</em>' + esc(/^0°?$/.test(r[q].trim()) ? 'square' : r[q]) + '</span>' : ''; }).join(''); };
  var body = '';
  if (T === 'saw'){
    // the same piece (section, material, length and every cut) from all the stairs, longest first
    var groups = [], gi = {};
    S.stairs.forEach(function(s){ s.secs.forEach(function(c){ var cols = stairCols(c);
      c.rows.forEach(function(r){ var cl = r.cells, len = cl[cols.indexOf('len')] || '', cuts = cols.map(function(k, q){ return k === 'cut' ? stairCutLabel(c.head[q].t) + ' ' + cl[q] : ''; }).filter(Boolean);
        var key = c.k + '|' + c.mat + '|' + len + '|' + cuts.join('|'), g = gi[key];
        if (!g){ g = gi[key] = { c: c, cols: cols, cl: cl, len: len, keys: [], who: [], n: 0 }; groups.push(g); }
        var nq = cols.indexOf('n'), cnt = c.k === 'k' && nq >= 0 ? (parseInt(cl[nq], 10) || 1) : 1;
        g.keys.push(r.key); g.n += cnt; g.who.push(s.name + ' ' + stairId(cl[0])[0] + (cnt > 1 ? ' ×' + cnt : '')); }); }); });
    var inches = function(t){ var m = /(\d+)(?:\s+(\d+)\/(\d+))?/.exec(t || ''); return m ? +m[1] + (m[2] ? m[2] / m[3] : 0) : 0; };
    var order = []; groups.forEach(function(g){ var k = g.c.k + '|' + g.c.mat; if (order.indexOf(k) < 0) order.push(k); });
    body = '<p class="pdfnote">Every stair’s pieces, the same cut together. Longest first. Ticking here ticks that piece on every stair it’s listed under.</p>' +
      order.map(function(ok){ var gs = groups.filter(function(g){ return g.c.k + '|' + g.c.mat === ok; }).sort(function(a, b){ return inches(b.len) - inches(a.len); }), c0 = gs[0].c;
        return '<h3 class="pdfh">' + esc(c0.name) + (c0.mat ? ' <span class="' + (c0.k === 'p' ? 'spsize' : 'smat') + '">' + esc(c0.mat) + '</span>' : '') + '</h3><div class="slist">' + gs.map(function(g){ var done = g.keys.every(on);
          return '<div class="srow' + (done ? ' sdone' : '') + '">' + tick(g.keys, 'Cut') + '<div class="smain"><div class="sline"><b class="slen">' + fr(g.len) + '</b><span class="sqty">× ' + g.n + '</span>' + cutChips(g.c, g.cols, g.cl) + '</div>' +
            '<div class="swho">' + esc(g.who.join(' · ')) + '</div></div></div>'; }).join('') + '</div>'; }).join('');
  } else if (/^k/.test(T)){
    // one kind of piece, a block per stair: the stair's name, then its rows
    var kk = T.slice(1);
    body = S.stairs.map(function(s){ return s.secs.filter(function(c){ return c.k === kk && c.rows.length; }).map(function(c){ var keys = c.rows.map(function(r){ return r.key; }), d = keys.filter(on).length;
      var side = s.sub && kk !== 'c' ? esc(s.sub.split(/\s+·\s+/)[0]) : '';
      // posts: the post size is the thing to check before cutting, so it gets a big badge of its own
      if (kk === 'p' && c.mat) return '<h3 class="pdfh sstair">' + esc(s.name) + ' <span class="spsize">' + esc(c.mat) + '</span>' + (side ? '<span class="smat">' + side + '</span>' : '') + '<small>' + d + '/' + keys.length + '</small></h3>' + stairRows(c, on, tick, fr, cutChips);
      return '<h3 class="pdfh sstair">' + esc(s.name) + ' <span class="smat">' + (kk === 'c' ? '' : esc(c.mat)) + (side ? ' · ' + side : '') + '</span><small>' + d + '/' + keys.length + '</small></h3>' + stairRows(c, on, tick, fr, cutChips); }).join(''); }).join('');
    var c0 = null; S.stairs.some(function(s){ return s.secs.some(function(c){ if (c.k === kk){ c0 = c; return true; } }); });
    if (c0 && c0.notes.length && kk !== 'c') body = '<p class="pdfnote">' + esc(c0.notes.join(' · ')) + '</p>' + body;
  } else {
    var si = +T.slice(1), s = S.stairs[si], wk = 'SW' + s.i, wo = !!pdfCur.wst.done[wk];
    body = '<div class="srow sweld' + (wo ? ' sdone' : '') + '"><button type="button" class="sbox' + (wo ? ' on' : '') + '" data-sw="' + si + '" aria-pressed="' + wo + '" aria-label="Welded">' + (wo ? '✓' : '') + '</button><div class="smain"><b class="slen">Welded</b><div class="swho">' + (wo ? 'This stair is welded' : 'Tap when ' + esc(s.name) + ' is welded') + '</div></div></div>' + (s.warn ? '<div class="swarn">' + esc(s.warn) + '</div>' : '') + (s.sub ? '<p class="pdfnote">' + esc(s.sub) + '</p>' : '') +
      (s.spec.length ? '<div class="sspec">' + s.spec.map(function(p){ return '<div><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></div>'; }).join('') + '</div>' : '') +
      (s.draw ? '<button type="button" class="sdraw" data-zoom="' + s.draw + '"><img alt="Drawing of ' + esc(s.name) + '" data-pg="' + s.draw + '"><span class="szhint">Tap to zoom</span></button>' : '') +
      s.secs.map(function(c){ var cols = stairCols(c), nq = cols.indexOf('n'), lq = cols.indexOf('len');
        return '<h3 class="pdfh">' + esc(c.name) + (c.mat ? ' <span class="' + (c.k === 'p' ? 'spsize' : 'smat') + '">' + esc(c.mat) + '</span>' : '') + '</h3>' + (c.notes.length && c.k !== 'c' ? '<p class="snote">' + esc(c.notes.join(' · ')) + '</p>' : '') +
          stairRows(c, on, null, fr, cutChips); }).join('');
  }
  box.innerHTML = noteBanner(pdfCur.f.id) + '<h2 class="sjob">' + esc(S.job || pdfCur.f.name.replace(/\.pdf$/i, '')) + ' · ' + S.stairs.length + ' stair' + (S.stairs.length === 1 ? '' : 's') + '</h2>' + bar + body + '<div class="pdfhint">Tap a box when it’s done. Tap again to undo.</div>';
  box.querySelectorAll('img[data-pg]').forEach(function(im){ stairDraw(+im.getAttribute('data-pg'), true).then(function(u){ im.src = u; }).catch(function(){}); });
  var sub = el('pdfSub'); if (sub) sub.textContent = got + ' of ' + all + ' ticked';
  lsSet('pdfsum:' + pdfCur.f.id, { done: got, total: all, job: 1, tag: S.stairs.length + (S.stairs.length === 1 ? ' Stair' : ' Stairs') });
  box.onclick = function(e){ var t = e.target.closest('[data-mtab]'); if (t){ pdfCur.tab = t.getAttribute('data-mtab'); pdfRender(); v.scrollTop = 0; return; }
    var w = e.target.closest('[data-sw]'); if (w) return stairWeld(S.stairs[+w.getAttribute('data-sw')].i);
    var z = e.target.closest('[data-zoom]'); if (z){ stairDraw(+z.getAttribute('data-zoom')).then(function(u){ pdfZoom(u, z.querySelector('img').alt); }); return; }
    var b = e.target.closest('[data-sk]'); if (!b) return;
    var ks = b.getAttribute('data-sk').split(','), allOn = ks.every(on);
    ks.forEach(function(k){ if (allOn || !on(k)) pdfToggle(k, true); }); pdfToggle(null); };
}
// the stair's Welded box: kept with Shop Welds' ticks for this PDF (id + '.w'), so both apps show the same
function stairWeld(i){
  var k = 'SW' + i, st = pdfCur.wst, t = after(st, k); st.un = st.un || {};
  if (st.done[k]){ delete st.done[k]; st.un[k] = t; } else { st.done[k] = t; delete st.un[k]; }
  st.t = Date.now(); st.name = pdfCur.f.name; lsSet(progKey(wId(pdfCur.f.id)), encodeProg(st)); markUnsent(progKey(wId(pdfCur.f.id)), wId(pdfCur.f.id), pdfCur.f.name); var v = el('pdfv'), y = v.scrollTop; pdfRender(); v.scrollTop = y;
  clearTimeout(stairWT); stairWT = setTimeout(stairWSync, 800);
}
var stairWT = null;
function stairWSync(){
  if (!pdfCur || !pdfCur.stair) return; var P = pdfCur, id = wId(P.f.id);
  pApi('progget', { id: id }).then(function(r){ if (pdfCur !== P) return;
    var m = mergeProg(Object.assign({ tl: [], tla: [] }, P.wst), decodeProg(r.prog ? JSON.parse(r.prog) : null));
    if (recSig(m) !== recSig(P.wst)){ P.wst = m; lsSet(progKey(id), encodeProg(m)); var v = el('pdfv'), y = v ? v.scrollTop : 0; pdfRender(); if (v) v.scrollTop = y; }
    }).catch(function(){});
}
// full screen picture of a page: pinch or the buttons to zoom, drag to move, double-tap to zoom in / back to fit
function pdfZoom(src, label){
  var z = document.createElement('div'); z.id = 'pdfzoom';
  z.innerHTML = '<div class="zbar"><b>' + esc(label || '') + '</b><button type="button" class="btn" data-z="out" aria-label="Zoom out">−</button><span class="zpct">Fit</span><button type="button" class="btn" data-z="in" aria-label="Zoom in">+</button><button type="button" class="btn" data-z="fit">Fit</button><button type="button" class="btn zx" data-z="x">✕ Close</button></div><div class="zwrap"><img alt="' + esc(label || '') + '"></div>';
  document.body.appendChild(z);
  var wrap = z.querySelector('.zwrap'), im = z.querySelector('img'), k = 1, pct = z.querySelector('.zpct');
  var set = function(n, cx, cy){ n = Math.max(1, Math.min(6, n)); var r = wrap.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx - r.left; cy = cy == null ? r.height / 2 : cy - r.top;
    var px = (wrap.scrollLeft + cx) / k, py = (wrap.scrollTop + cy) / k; k = n; im.style.width = (100 * k) + '%'; wrap.scrollLeft = px * k - cx; wrap.scrollTop = py * k - cy; pct.textContent = k === 1 ? 'Fit' : Math.round(k * 100) + '%'; };
  im.onload = function(){ set(1); }; im.src = src;
  z.querySelector('.zbar').onclick = function(e){ var b = e.target.closest('[data-z]'); if (!b) return; var a = b.getAttribute('data-z');
    if (a === 'x'){ z.remove(); return; } set(a === 'in' ? k * 1.5 : a === 'out' ? k / 1.5 : 1); };
  var last = 0; wrap.addEventListener('click', function(e){ var t = Date.now(); if (t - last < 320){ set(k > 1.2 ? 1 : 2.5, e.clientX, e.clientY); t = 0; } last = t; });
  var p0 = null; wrap.addEventListener('touchstart', function(e){ if (e.touches.length === 2){ var a = e.touches[0], b = e.touches[1]; p0 = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), k: k, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; } }, { passive: true });
  wrap.addEventListener('touchmove', function(e){ if (p0 && e.touches.length === 2){ e.preventDefault(); var a = e.touches[0], b = e.touches[1]; set(p0.k * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / p0.d, p0.x, p0.y); } }, { passive: false });
  wrap.addEventListener('touchend', function(e){ if (e.touches.length < 2) p0 = null; });
}
// ---- Post bottom miters (posts on rock): a PDF with a "Cut blank / Face down / To fence" table, a block table, How to cut and Watch for.
// Tabs for the shop: Saw setup (a card per post), Cut list, Corner check, Blocks, How to. Ticks: cut, corners checked, blocks on.
function miterParse(lines){
  var tx = function(l){ return l.cells.map(function(c){ return c.t; }).join(' '); };
  var hi = -1; lines.forEach(function(l, i){ if (hi < 0 && l.cells.some(function(c){ return /^face down$/i.test(c.t); }) && l.cells.some(function(c){ return /^to fence$/i.test(c.t); })) hi = i; });
  if (hi < 0) return null;
  var table = function(i){ var head = lines[i].cells, rows = [];
    for (var j = i + 1; j < lines.length && lines[j].cells.length >= 3 && lines[j].page === lines[i].page; j++){
      var o = {}; lines[j].cells.forEach(function(c){ var k = 0; head.forEach(function(h, q){ if (h.x <= c.x + 6) k = q; }); var n = head[k].t.toLowerCase(); o[n] = (o[n] ? o[n] + ' ' : '') + c.t; }); rows.push(o); }
    return { rows: rows, end: j }; };
  var t1 = table(hi), M = { title: tx(lines[0]), sub: hi > 1 ? tx(lines[1]) : '', posts: [], steps: [], watch: [], blkIntro: '', blkTitle: '' };
  var num = function(s){ var m = /(\d+)/.exec(s || ''); return m ? +m[1] : null; };
  t1.rows.forEach(function(r){ var name = r.post || ''; if (!/^post\b/i.test(name)) return;
    M.posts.push({ name: name, n: num(name), blank: r['cut blank'] || '', down: r['face down'] || '', fence: r['to fence'] || '', miter: r.miter || '', mlong: r['miter long pt'] || '', bevel: r.bevel || '', lc: (r['long corner'] || '').toUpperCase(),
      c: { NW: r.nw || '', NE: r.ne || '', SE: r.se || '', SW: r.sw || '' }, notes: [] }); });
  var bi = -1; lines.forEach(function(l, i){ if (bi < 0 && l.cells.some(function(c){ return /^block faces$/i.test(c.t); })) bi = i; });
  if (bi >= 0){ var hd = lines[bi].cells.map(function(c){ return c.t; }); M.blkHead = hd;
    if (bi >= 2 && /blocks/i.test(tx(lines[bi - 2]))) M.blkTitle = tx(lines[bi - 2]);
    if (bi >= 1 && !/blocks$/i.test(tx(lines[bi - 1]))) M.blkIntro = tx(lines[bi - 1]);
    table(bi).rows.forEach(function(r){ var p = M.posts.filter(function(x){ return x.name === r.post; })[0] || M.posts.filter(function(x){ return x.n === num(r.post); })[0]; if (!p) return;
      p.faces = r['block faces'] || ''; p.blk = hd.slice(2).map(function(h){ return { h: h, v: r[h.toLowerCase()] || '' }; }); }); }
  // How to cut: "1. ROUGH CUT" headings with the text under them; Watch for: the sentences after that heading
  var mode = null;
  lines.forEach(function(l, i){ if (i < t1.end && i >= hi) return; var t = tx(l);
    if (/^how to cut$/i.test(t)){ mode = 'how'; return; } if (/^watch for$/i.test(t)){ mode = 'watch'; return; }
    if (/^[A-Z][A-Z ]+$/.test(t) && !/^\d/.test(t)){ mode = null; return; }
    if (mode === 'how'){ var m = /^(\d+)\.\s*(.+)$/.exec(t); if (m) M.steps.push({ n: +m[1], h: m[2], t: '' }); else if (M.steps.length) M.steps[M.steps.length - 1].t += (M.steps[M.steps.length - 1].t ? ' ' : '') + t; }
    else if (mode === 'watch') M.watch.push(t); });
  // per-post notes: "Post 1: …" / "Posts 4, 5 and 7: …"
  M.watch.join(' ').replace(/\.\s+(?=[A-Z])/g, '.\n').split('\n').forEach(function(sen){ var m = /^Posts?\s+([\d,\s]+(?:and\s+\d+)?)\s*:\s*(.+)$/i.exec(sen.trim()); if (!m) return;
    (m[1].match(/\d+/g) || []).forEach(function(d){ M.posts.forEach(function(p){ if (p.n === +d) p.notes.push(m[2].replace(/^./, function(c){ return c.toUpperCase(); })); }); }); });
  return M.posts.length ? M : null;
}
var MITER_OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
// the cut end as it lies on the saw: Face down on the table, To fence against the fence, the long corner dotted
function miterFig(p){
  var d = p.down.toUpperCase(), f = p.fence.toUpperCase(); if (!MITER_OPP[d] || !MITER_OPP[f]) return '';
  var side = {}; side[d] = 'b'; side[f] = 'r'; side[MITER_OPP[d]] = 't'; side[MITER_OPP[f]] = 'l';
  var X = 52, Y = 34, S = 86, pos = { b: [X + S / 2, Y + S + 30], r: [X + S + 22, Y + S / 2 + 8], t: [X + S / 2, Y - 10], l: [X - 20, Y + S / 2 + 8] };
  var lab = Object.keys(side).map(function(k){ var q = pos[side[k]], big = side[k] === 'b' || side[k] === 'r';
    return '<text x="' + q[0] + '" y="' + q[1] + '" text-anchor="middle" font-size="' + (big ? 26 : 17) + '" font-weight="900" fill="' + (big ? '#0F1E29' : '#8A99A6') + '">' + k + '</text>'; }).join('');
  var lc = p.lc, dot = '';
  if (lc.length === 2 && side[lc[0]] && side[lc[1]]){ var ss = side[lc[0]] + side[lc[1]], cx = /l/.test(ss) ? X : /r/.test(ss) ? X + S : null, cy = /t/.test(ss) ? Y : /b/.test(ss) ? Y + S : null;
    if (cx != null && cy != null) dot = '<circle cx="' + cx + '" cy="' + cy + '" r="9" fill="#1F8FD6" stroke="#fff" stroke-width="3"/>'; }
  return '<svg class="mfig" viewBox="0 0 210 172" role="img" aria-label="' + esc(d + ' down, ' + f + ' to the fence') + '">' +
    '<line x1="8" y1="' + (Y + S) + '" x2="' + (X + S + 52) + '" y2="' + (Y + S) + '" stroke="#0F1E29" stroke-width="5"/><text x="10" y="' + (Y + S + 18) + '" font-size="12" font-weight="700" fill="#5B6B78">table</text>' +
    '<line x1="' + (X + S) + '" y1="4" x2="' + (X + S) + '" y2="' + (Y + S) + '" stroke="#0F1E29" stroke-width="5"/><text x="' + (X + S + 8) + '" y="16" font-size="12" font-weight="700" fill="#5B6B78">fence</text>' +
    '<rect x="' + X + '" y="' + Y + '" width="' + S + '" height="' + S + '" fill="#E4E9EE" stroke="#0F1E29" stroke-width="2.5"/>' + lab + dot + '</svg>';
}
// looking down on the post from the top: N up, E right (the faces as marked, clockwise). Channel blocks on the block faces, with the rail running off them.
function miterTop(p){
  var F = String(p.faces || '').toUpperCase().match(/\b[NESW]\b/g) || [], X = 45, Y = 45, S = 40;
  var blk = F.map(function(k){ var w = 18, d = 9, r = { N: [X + (S - w) / 2, Y - d, w, d], S: [X + (S - w) / 2, Y + S, w, d], E: [X + S, Y + (S - w) / 2, d, w], W: [X - d, Y + (S - w) / 2, d, w] }[k];
    var rl = { N: [X + S / 2, Y - d, X + S / 2, 0], S: [X + S / 2, Y + S + d, X + S / 2, 130], E: [X + S + d, Y + S / 2, 130, Y + S / 2], W: [X - d, Y + S / 2, 0, Y + S / 2] }[k];
    return '<line x1="' + rl[0] + '" y1="' + rl[1] + '" x2="' + rl[2] + '" y2="' + rl[3] + '" stroke="#9FB0BE" stroke-width="7" stroke-dasharray="6 4"/><rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" fill="#1F8FD6" stroke="#0F1E29" stroke-width="1.5"/>'; }).join('');
  var lab = ['N', 'E', 'S', 'W'].map(function(k){ var on = F.indexOf(k) >= 0;
    var q = on ? { N: [X + S / 2 + 18, Y - 12], S: [X + S / 2 + 18, Y + S + 24], E: [X + S + 16, Y + S / 2 - 14], W: [X - 16, Y + S / 2 - 14] }[k] : { N: [X + S / 2, Y - 9], S: [X + S / 2, Y + S + 21], E: [X + S + 14, Y + S / 2 + 6], W: [X - 14, Y + S / 2 + 6] }[k];
    return '<text x="' + q[0] + '" y="' + q[1] + '" text-anchor="middle" font-size="' + (on ? 17 : 14) + '" font-weight="900" fill="' + (on ? '#0F1E29' : '#8A99A6') + '">' + k + '</text>'; }).join('');
  return '<svg class="mtop" viewBox="0 0 130 130" role="img" aria-label="' + esc('Top view, blocks on ' + (F.join(' and ') || 'no faces')) + '">' + blk +
    '<rect x="' + X + '" y="' + Y + '" width="' + S + '" height="' + S + '" fill="#E4E9EE" stroke="#0F1E29" stroke-width="2.5"/>' + lab + '</svg>';
}
function miterRender(v, box){
  var M = pdfCur.miter, st = pdfCur.st, P = M.posts, on = function(k){ return !!st.done[k]; };
  var kc = function(p){ return 'M:cut:' + p.name; }, kk = function(p){ return 'M:chk:' + p.name; }, kb = function(p){ return 'M:blk:' + p.name; };
  var cnt = function(f){ return P.filter(function(p){ return on(f(p)); }).length; }, hasB = P.some(function(p){ return p.faces != null; });
  var nC = cnt(kc), nK = cnt(kk), nB = hasB ? cnt(kb) : 0, all = P.length * (hasB ? 3 : 2), got = nC + nK + nB;
  var tabs = [['saw', 'Saw setup', nC], ['list', 'Cut list', nC], ['chk', 'Corner check', nK]].concat(hasB ? [['blk', 'Blocks', nB]] : []).concat([['how', 'How to', null]]);
  var T = pdfCur.tab; if (!tabs.some(function(t){ return t[0] === T; })) T = pdfCur.tab = 'saw';
  var bar = '<div class="tabs mtabs">' + tabs.map(function(t){ return '<button type="button" class="tab' + (t[0] === T ? ' on' : '') + (t[2] != null && t[2] === P.length ? ' full' : '') + '" data-mtab="' + t[0] + '">' + t[1] + (t[2] != null ? '<small>' + t[2] + '/' + P.length + '</small>' : '') + '</button>'; }).join('') + '</div>';
  var fr = function(t){ return measure(String(t || '').replace(/(\d+)\s+(\d+\/\d+)/g, '$1\u00a0$2')); };
  var deg = function(t){ return esc(String(t || '').replace(/\s*deg\b/i, '°')); };
  var bx = function(k, lab){ var o = on(k); return '<td class="chk' + (o ? ' on' : '') + '" data-pk="' + esc(k) + '"><span class="box" role="checkbox" aria-checked="' + o + '" aria-label="' + lab + '">✓</span></td>'; };
  var square = function(p){ return /^square$/i.test(p.mlong) || (/^any$/i.test(p.down) && parseFloat(p.miter) === 0); };
  var notes = function(p){ return p.notes.map(function(n){ return '<div class="mwarn">' + esc(n) + '</div>'; }).join(''); };
  var body = '';
  if (T === 'saw'){
    body = (M.sub ? '<p class="pdfnote">' + esc(M.sub) + '</p>' : '') + '<div class="mgrid">' + P.map(function(p){ var o = on(kc(p)), sq = square(p);
      return '<div class="mcard' + (o ? ' mdone' : '') + '"><div class="mhd"><b>' + esc(p.name) + '</b><span class="mlen">' + fr(p.blank) + '</span></div>' +
        (sq ? '<div class="msq"><b>Square cut</b><span>No miter, no bevel. Any face down.</span></div>' :
        '<div class="mbody">' + miterFig(p) + '<div class="mset">' +
          '<div><span>Face down</span><b>' + esc(p.down) + '</b></div><div><span>To fence</span><b>' + esc(p.fence) + '</b></div>' +
          '<div><span>Miter</span><b>' + deg(p.miter) + '</b><em>' + (parseFloat(p.miter) ? 'long pt ' + esc(p.mlong === 'front' ? 'front (toward you)' : p.mlong === 'fence' ? 'at the fence' : p.mlong) : 'no miter') + '</em></div>' +
          '<div><span>Bevel</span><b>' + deg(p.bevel) + '</b><em>' + (parseFloat(p.bevel) ? 'blade left · long corner ' + esc(p.lc) : 'no bevel') + '</em></div></div></div>' +
          '<div class="mtape">Hook the tape on <b>' + esc(p.lc) + '</b> (blue dot), measure <b>' + fr(p.blank) + '</b> toward TOP, cut the top square.</div>') +
        notes(p) + '<button type="button" class="mcut' + (o ? ' on' : '') + '" data-pk="' + esc(kc(p)) + '">' + (o ? '✓ Cut' : 'Tap when cut') + '</button></div>'; }).join('') + '</div>';
  } else if (T === 'list'){
    body = '<div class="pdftbl"><table class="sheet pdfsheet mtbl"><tr class="hdr"><td class="c b">Post</td><td class="c b">✓</td><td class="c b">Cut blank</td><td class="c b">Face down</td><td class="c b">To fence</td><td class="c b">Miter</td><td class="c b">Miter long pt</td><td class="c b">Bevel</td><td class="c b">Long corner</td></tr>' +
      P.map(function(p, i){ var o = on(kc(p)); return '<tr class="data' + (o ? ' rowdone' : '') + '"' + ' style="background:' + (i % 2 ? '#FFF2CC' : '#fff') + '"><td class="c b big">' + esc(p.name) + '</td>' + bx(kc(p), 'Cut') + '<td class="c b big">' + fr(p.blank) + '</td><td class="c b big">' + esc(p.down) + '</td><td class="c b big">' + esc(p.fence) + '</td><td class="c b">' + deg(p.miter) + '</td><td class="c">' + esc(p.mlong) + '</td><td class="c b">' + deg(p.bevel) + '</td><td class="c b big">' + esc(p.lc.length === 2 ? p.lc : p.lc.toLowerCase()) + '</td></tr>'; }).join('') + '</table></div>';
  } else if (T === 'chk'){
    body = '<p class="pdfnote">Measure each corner from the square top end. The long corner (blue) should match the Cut blank.</p><div class="pdftbl"><table class="sheet pdfsheet mtbl"><tr class="hdr"><td class="c b">Post</td><td class="c b">Cut blank</td><td class="c b">NW</td><td class="c b">NE</td><td class="c b">SE</td><td class="c b">SW</td><td class="c b">✓</td></tr>' +
      P.map(function(p, i){ var o = on(kk(p)); return '<tr class="data' + (o ? ' rowdone' : '') + '"' + ' style="background:' + (i % 2 ? '#FFF2CC' : '#fff') + '"><td class="c b big">' + esc(p.name) + '</td><td class="c">' + fr(p.blank) + '</td>' +
        ['NW', 'NE', 'SE', 'SW'].map(function(c){ return '<td class="c b big' + (p.lc === c ? ' mlc' : '') + '">' + fr(p.c[c]) + '</td>'; }).join('') + bx(kk(p), 'Checked') + '</tr>'; }).join('') + '</table></div>';
  } else if (T === 'blk'){
    var bh = (M.blkHead || []).slice(2);
    body = (M.blkIntro ? '<p class="pdfnote">' + esc(M.blkIntro) + '</p>' : '') + '<p class="pdfnote mkey"><span class="mkb"></span> Channel block &nbsp; <span class="mkr"></span> Rail &nbsp;·&nbsp; Top view: looking down on the top of the post, N up</p><div class="pdftbl"><table class="sheet pdfsheet mtbl"><tr class="hdr"><td class="c b">Post</td><td class="c b">✓</td><td class="c b">Top view</td><td class="c b">Block faces</td>' + bh.map(function(h){ return '<td class="c b">' + esc(h) + '</td>'; }).join('') + '</tr>' +
      P.map(function(p, i){ var o = on(kb(p)); return '<tr class="data' + (o ? ' rowdone' : '') + '"' + ' style="background:' + (i % 2 ? '#FFF2CC' : '#fff') + '"><td class="c b big">' + esc(p.name) + '</td>' + bx(kb(p), 'Blocks on') + '<td class="c mtopc">' + miterTop(p) + '</td><td class="c b big">' + esc(p.faces || '—') + '</td>' + (p.blk || []).map(function(b){ return '<td class="c b big">' + fr(b.v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
  } else {
    body = '<div class="mhow">' + M.steps.map(function(s){ return '<div class="mstep"><span class="mn">' + s.n + '</span><div><b>' + esc(s.h) + '</b><p>' + esc(s.t) + '</p></div></div>'; }).join('') + '</div>' +
      (M.watch.length ? '<h3 class="pdfh">Watch for</h3>' + M.watch.map(function(w){ return '<p class="pdfnote mwatch">' + esc(w) + '</p>'; }).join('') : '');
  }
  box.innerHTML = noteBanner(pdfCur.f.id) + bar + body + (T !== 'how' ? '<div class="pdfhint">Tap a box when it’s done. Tap again to undo.</div>' : '');
  var sub = el('pdfSub'); if (sub) sub.textContent = got + ' of ' + all + ' ticked';
  lsSet('pdfsum:' + pdfCur.f.id, { done: got, total: all });
  box.onclick = function(e){ var t = e.target.closest('[data-mtab]'); if (t){ pdfCur.tab = t.getAttribute('data-mtab'); pdfRender(); v.scrollTop = 0; return; }
    var k = e.target.closest('[data-pk]'); if (k) pdfToggle(k.getAttribute('data-pk')); };
}
// ticks shared between tablets the same way as a job's: merged box by box, the latest change wins
function pdfSync(){
  if (!pdfCur) return; var id = pdfCur.f.id;
  pApi('progget', { id: id }).then(function(r){
    if (!pdfCur || pdfCur.f.id !== id) return;
    var remote = decodeProg(r.prog ? JSON.parse(r.prog) : null), mine = pdfCur.st, m = mergeProg(Object.assign({ tl: [], tla: [] }, mine), remote);
    if (recSig(m) !== recSig(mine)){ pdfCur.st = m; lsSet(progKey(id), encodeProg(m)); var v = el('pdfv'), y = v ? v.scrollTop : 0; pdfRender(); if (v) v.scrollTop = y; }
  }).catch(function(){});
}
// an open PDF checks for the other tablets' ticks every 30 seconds, like an open job
setInterval(function(){ var v = el('pdfv'); if (pdfCur && v && !v.hidden && !document.hidden){ pdfSync(); stairWSync(); } }, 30000);
// On hold: jobs the office has ready (Ready To Fab / On Hold) but doesn't want started yet. They open to look at, with no ticking.
function holdCard(have){
  if (WELD || !holdJobs.length) return '';
  return '<div class="prcard holdcard"><div class="prhead"><span class="prflame" aria-hidden="true">' + LOCK + '</span>On hold<span>· ready, but don’t start these yet</span></div>' +
    holdJobs.map(function(f, k){
      var on = have.indexOf(f.id) >= 0, info = lsGet('shop-info:' + f.id), tag = info && info.u === f.updated ? info.label : '';
      return '<button type="button" class="job holdjob" data-h="' + k + '"><span class="ring holdring" aria-hidden="true">' + LOCK + '</span><span class="t"><b>' + esc(f.name.replace(/\.xls[xm]$/i, '')) + '</b>' +
        '<span class="s"><span class="holdtag">On hold · look only</span> · saved ' + esc(new Date(f.updated).toLocaleDateString([], { month: 'short', day: 'numeric' })) + (on ? ' · <span class="offline">✓ on tablet</span>' : '') + '</span></span>' +
        (tag && /^\d/.test(tag) ? tag.split('|').map(function(t1){ return '<span class="cnt"><b>' + t1.replace(/ .*/, '') + '</b>' + esc(t1.replace(/^\d+ /, '')) + '</span>'; }).join('') : '') + '</button>';
    }).join('') + '</div>';
}
var LOCK = '<svg width="24" height="24" viewBox="0 0 24 24" style="vertical-align:-4px"><rect x="4.5" y="10.5" width="15" height="11" rx="2.5" fill="currentColor"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>';
function renderList(cached){
  var box = el('jobs');
  fileKeys().then(function(have){
    shownDone = completedList();
    // collapsed by default; each tablet remembers if it was left open
    var open = lsGet(UI + 'done-open') === 1;
    var done = !shownDone.length ? '<div class="donehead donenone"><span class="chev">✓</span>Completed (0) <span>· jobs show here for ' + DONE_DAYS + ' days once Welding complete is signed off</span></div>' : '<button type="button" class="donehead" data-act="donetoggle" aria-expanded="' + open + '"><span class="chev">' + (open ? '▾' : '▸') + '</span>Completed (' + shownDone.length + ') <span>· last ' + DONE_DAYS + ' days</span></button>' + (!open ? '' : '<div class="donesearch"><input type="search" id="doneQ" placeholder="Search completed jobs" autocomplete="off" aria-label="Search completed jobs" value="' + esc(doneQuery) + '"><span id="doneN"></span></div>' + shownDone.map(function(f, k){
      var on = have.indexOf(f.id) >= 0;
      return '<button type="button" class="job done fin-job" data-d="' + k + '" data-name="' + esc(f.name.toLowerCase()) + '"><span class="ring donering" aria-hidden="true">✓</span><span class="t"><b>' + esc(f.name.replace(/\.xls[xm]$/i, '')) + '</b>' +
        '<span class="s"><span class="fin-tag">✓ Completed · ' + (f.by ? esc(f.by) + ' · ' : '') + esc(new Date(f.doneAt).toLocaleDateString([], { month: 'short', day: 'numeric' })) + '</span>' + (on ? ' · <span class="offline">✓ on tablet</span>' : '') + '</span></span></button>';
    }).join('') + '<div class="empty" id="doneNone" hidden>No completed jobs match.</div>');
    if (WELD){ renderWeldList(box, have, done); setTimeout(filterDone, 0); return; }
    if (!jobs.length){ box.innerHTML = (pdfJobCards(have, true) + pdfJobCards(have, false) || '<div class="empty">No jobs in Ready to Fab yet. When a job is ready, it’s saved there from the office and shows up here.</div>') + pdfCard(have) + holdCard(have) + done; return; }
    setTimeout(filterDone, 0);
    var G0 = listGroups(), atwIds = G0.atw.map(function(k){ return jobs[k].id; });
    prioLive = prio.filter(function(id){ return remakes.some(function(r){ return 'rm' + r.id === id; }) || pdfJobs.some(function(f){ return f.id === id; }) || jobs.some(function(f){ return f.id === id; }) && atwIds.indexOf(id) < 0; });
    var pct = [], cards = jobs.map(function(f, k){
      var s = lsGet(SUM + f.id), p = s && s.total ? s.done / s.total : 0, on = have.indexOf(f.id) >= 0; if (s) s.id = f.id;
      pct[k] = s && (s.done > 0 || s.fin) ? p : -1;   // -1 = not started
      var info = lsGet('shop-info:' + f.id), tag = info && info.u === f.updated ? info.label : '';
      var pr = prioNum(f.id);
      return '<button type="button" class="job' + (p >= 1 || (s && s.fin) ? ' done' : '') + '" data-k="' + k + '">' + ring(p) + '<span class="t"><b>' + (pr < Infinity ? '<span class="pri">#' + (pr + 1) + '</span>' : '') + esc(f.name.replace(/\.xls[xm]$/i, '')) + '</b>' +
        '<span class="s">' + unsentTag(f.id) + jobStatus(s) + ' · saved ' + esc(new Date(f.updated).toLocaleDateString([], { month: 'short', day: 'numeric' })) +
        (on ? ' · <span class="offline">✓ on tablet</span>' : '') + '</span>' + noteLine(f.id) + '</span>' + cntHtml(tag) + '</button>';
    });
    // Priority card (office's rush order), then In progress (most done first), then the rest, newest first
    // signed off Assembly: the shop is finished with it, so it drops to its own card at the bottom until the welder completes it
    var G = listGroups(), atw = G.atw, pri = G.pri, prog = G.prog, rest = G.rest, ordered = jorder.length > 0;
    var pick = function(arr){ return arr.map(function(k){ return cards[k]; }).join(''); };
    var OI = ordItems(G), pickI = function(a){ return a.map(function(x){ return x.k != null ? cards[x.k] : pdfBtn(x.f, x.q, have); }).join(''); };
    var rmCard = function(rm, i){
      var f = remakeJob(rm), s = lsGet(SUM + f.id), p = s && s.total ? s.done / s.total : 0, pr = prioNum(f.id);
      return '<button type="button" class="job rmjob" data-rm="' + i + '">' + ring(p) + '<span class="t"><b>' + (pr < Infinity ? '<span class="pri">#' + (pr + 1) + '</span>' : '') + '<span class="rmtag">' + esc(rm.tags.join(', ')) + '</span>' + esc(rm.name.replace(/\.xls[xm]$/i, '')) + '</b>' +
        '<span class="s">' + unsentTag(f.id) + (s && s.total ? s.done + ' of ' + s.total + ' ticked' : 'Not started') + (rm.note ? ' · <span class="rmnote">' + esc(rm.note) + '</span>' : '') + '</span></span></button>';
    };
    var rmc = remakes.map(function(rm, i){ return prioRank('rm' + rm.id) < Infinity ? '' : rmCard(rm, i); }).join('');
    // the Priority card in the office's order: jobs and remakes mixed
    var priHtml = prio.map(function(id){
      for (var i = 0; i < remakes.length; i++) if ('rm' + remakes[i].id === id) return rmCard(remakes[i], i);
      for (var j = 0; j < pri.length; j++) if (jobs[pri[j]].id === id) return cards[pri[j]];
      for (var q = 0; q < pdfJobs.length; q++) if (pdfJobs[q].id === id) return pdfBtn(pdfJobs[q], q, have, prioNum(id));
      return '';
    }).join('');
    box.innerHTML = (rmc ? '<div class="prcard rmcard"><div class="prhead"><span class="prflame" aria-hidden="true">↻</span>Remakes<span>· just these rails, cut and assemble</span></div>' + rmc + '</div>' : '') + (priHtml ? '<div class="prcard"><div class="prhead"><span class="prflame" aria-hidden="true">⚡</span>Priority<span>· rush these first, in this order</span></div>' + priHtml + '</div>' : '') +
      (prog.length || pdfJobCards(have, true) ? '<div class="prcard ipcard"><div class="prhead"><span class="prflame" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" style="vertical-align:-4px"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M12 5.5A6.5 6.5 0 0 1 18.5 12H12z" fill="currentColor"/></svg></span>In progress' + (ordered ? '' : '<span>· most done first</span>') + '</div>' + pickI(OI.prog) + '</div>' : '') +
      ((rest.length || pdfJobCards(have, false)) && (pri.length || prog.length || pdfJobCards(have, true)) ? '<div class="prrest">Not started</div>' : '') + pickI(OI.rest) + pdfCard(have) + holdCard(have) +
      (atw.length ? '<div class="prcard wcard"><div class="prhead"><span class="prflame" aria-hidden="true">' + SPARK + '</span>At welding<span>· cut and assembled, waiting on the welder</span></div>' + pick(atw) + '</div>' : '') + done;
  });
  el('listNote').hidden = !cached;
  if (cached) el('listNote').textContent = 'No signal, so this is the list from last time. Jobs marked “on tablet” still open.';
}
// ---------- Shop Welds job list: Ready to weld (assembled) first, then what's still in the shop ----------
var WELD_ICON = '<rect width="512" height="512" fill="#E8590C"/><circle cx="256" cy="256" r="178" fill="#1F1B17"/><path d="M256 92l40 124 124 40-124 40-40 124-40-124-124-40 124-40z" fill="#FFFDF9"/><path d="M366 118l12 34 34 12-34 12-12 34-12-34-34-12 34-12z" fill="#FFFDF9"/><circle cx="256" cy="256" r="30" fill="#E8590C"/>';
var SPARK = '<svg width="24" height="24" viewBox="0 0 24 24" style="vertical-align:-4px"><path d="M12 1l2.6 8.4L23 12l-8.4 2.6L12 23l-2.6-8.4L1 12l8.4-2.6z" fill="currentColor"/></svg>';
var shownW = [];
function renderWeldList(box, have, done){
  var day = function(t){ return esc(new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })); };
  var all = jobs.concat(lateJobs());
  if (!all.length){ box.innerHTML = '<div class="empty">No jobs in the shop yet. A job shows here once it’s in Ready to Fab, and moves up to Ready to weld when Assembly complete is signed off.</div>' + done; return; }
  var info = all.map(function(f){
    var s = lsGet(SUM + f.id) || {}, ws = lsGet(WSUM + f.id) || {};
    return { f: f, s: s, ws: ws, asm: s.asm || (f.late ? { by: f.by, at: f.doneAt } : null), p: ws.n ? Math.min(1, (ws.d || 0) / ws.n) : 0 };
  });
  var ready = info.filter(function(x){ return x.asm || x.ws.fin; }).sort(function(a, b){ var ra = prioRank(a.f.id), rb = prioRank(b.f.id); return ra !== rb ? (ra < rb ? -1 : 1) : (a.asm ? a.asm.at : 0) - (b.asm ? b.asm.at : 0); });
  var shop = info.filter(function(x){ return !(x.asm || x.ws.fin); });
  prioLive = prio.filter(function(id){ return ready.some(function(x){ return x.f.id === id && !x.ws.fin; }); });
  shownW = ready.concat(shop).map(function(x){ return x.f; });
  var card = function(x, i, isReady){
    var f = x.f, on = have.indexOf(f.id) >= 0, pr = isReady && !x.ws.fin ? prioNum(f.id) : Infinity, st, inf = lsGet('shop-info:' + f.id), tag = inf && inf.label ? inf.label : '';
    if (x.ws.fin) st = '<span class="fin-tag">✓ Welded · ' + esc(x.ws.fin.by) + ' · ' + day(x.ws.fin.at) + '</span>';
    else if (isReady) st = (x.ws.d ? '<span class="signoff">' + x.ws.d + ' of ' + x.ws.n + ' welded</span>' : WELD_BOXES ? 'Not started' : '<span class="signoff">Ready to weld</span>') + ' · assembled' + (x.asm.by ? ' by ' + esc(x.asm.by) : '') + ' ' + day(x.asm.at);
    else st = 'Still in the shop · ' + jobStatus(x.s.total ? x.s : null) + (x.ws.d ? ' · ' + x.ws.d + ' welded' : '');
    return '<button type="button" class="job' + (x.ws.fin ? ' done' : '') + (isReady ? '' : ' wait') + '" data-w="' + i + '">' + (x.ws.fin ? '<span class="ring donering" aria-hidden="true">✓</span>' : WELD_BOXES && (isReady || x.ws.d) ? ring(x.p) : isReady ? '<span class="ring wring" aria-hidden="true">' + SPARK + '</span>' : '<span class="ring waitring" aria-hidden="true">…</span>') +
      '<span class="t"><b>' + (pr < Infinity ? '<span class="pri">#' + (pr + 1) + '</span>' : '') + esc(f.name.replace(/\.xls[xm]$/i, '')) + '</b><span class="s">' + st + (on ? ' · <span class="offline">✓ on tablet</span>' : '') + '</span></span>' +
      cntHtml(tag) + '</button>';
  };
  box.innerHTML = (ready.length ? '<div class="prcard wcard"><div class="prhead"><span class="prflame" aria-hidden="true">' + SPARK + '</span>Ready to weld<span>· priority jobs first, then longest waiting</span></div>' + ready.map(function(x, i){ return card(x, i, true); }).join('') + '</div>'
      : '<div class="empty">Nothing is waiting on welding right now.</div>') +
    (shop.length ? '<div class="prrest">Still in the shop · cutting and assembly</div>' + shop.map(function(x, i){ return card(x, ready.length + i, false); }).join('') : '') + done;
}
// how many rails (or screens) a job has, for the job list
function railLabel(book){
  if (book.raw) return 'not saved in Excel yet';
  var cut = book.sheets.filter(function(s){ return s.name === 'CUT SHEET'; })[0];
  if (cut) return parseSheet(book, cut).then(function(sd){
    var n = null;
    // fence cut sheets: one row per opening under the Unit heading (the job info and heading rows above aren't rails)
    if (/fence/i.test(String(cellVal(sd, 1, 1) || ''))){ var H = null; for (var r0 = 1; r0 <= 40 && H == null; r0++) if (/^unit$/i.test(String(cellVal(sd, r0, 1) || '').trim())) H = r0; if (H != null){ var m0 = 0; for (var r1 = H + 1; r1 <= sd.maxR; r1++){ var u0 = cellVal(sd, r1, 1); if (u0 != null && u0 !== '' && !isNaN(+u0)) m0++; } return m0 + (m0 === 1 ? ' Rail' : ' Rails'); } }
    Object.keys(sd.cells).forEach(function(k){ var v = sd.cells[k].v, m = typeof v === 'string' && /^\s*total\s*=\s*(\d+)/i.exec(v); if (m && +k.split(':')[1] === 1) n = +m[1]; });
    if (n == null){ n = 0; for (var r = 9; r <= sd.maxR; r++){ var t = cellVal(sd, r, 1); if (t != null && t !== '' && !/total/i.test(String(t))) n++; } }
    return n + (n === 1 ? ' Rail' : ' Rails');
  });
  // mech screens: posts and channel pieces, shown as two bubbles on the job card
  var mcs = book.sheets.filter(function(s){ return s.name === 'Cut Sheet'; })[0], mps = book.sheets.filter(function(s){ return s.name === 'Post Sheet'; })[0];
  if (mcs && mps) return Promise.all([parseSheet(book, mcs), parseSheet(book, mps)]).then(function(a){
    if (!/^mech screen/i.test(String(cellVal(a[0], 1, 1) || ''))) return '';
    var C = a[0], Q = a[1], tv = function(sd, r, c){ var x = cellVal(sd, r, c); return x == null ? '' : String(x).trim(); }, posts = 0, ch = 0, H = null, c2 = 2;
    for (var r = 1; r <= 40; r++) if (/^total posts$/i.test(tv(Q, r, 1))) posts = +cellVal(Q, r, 2) || 0;
    for (r = 1; r <= 30 && H == null; r++) if (/^panel$/i.test(tv(C, r, 1))) H = r;
    if (H != null){ for (var c = 1; c <= 11; c++) if (/^channels$/i.test(tv(C, H, c))) c2 = c;
      for (r = H + 1; r <= C.maxR; r++){ var a1 = tv(C, r, 1); if (!a1 || /^total|:$/i.test(a1)) continue; ch += +cellVal(C, r, c2) || 0; } }
    return posts + (posts === 1 ? ' Post' : ' Posts') + '|' + ch + (ch === 1 ? ' Channel' : ' Channels');
  });
  var scr = book.sheets.filter(function(s){ return s.name === 'Rail to Wall' || s.name === 'Wall to Wall'; });
  if (scr.length) return Promise.all(scr.map(function(sh){ return parseSheet(book, sh).then(function(sd){ var n = 0; for (var r = 7; r <= sd.maxR; r++){ if (scrUnit(cellVal(sd, r, 1))) n++; } return n; }); })).then(function(a){ var n = a.reduce(function(x, y){ return x + y; }, 0); return n + (n === 1 ? ' Screen' : ' Screens'); });
  return '';
}
// the count bubble(s) on a job card: "12 Rails", or "16 Posts|28 Channels" as two bubbles
function cntHtml(tag){
  if (!tag) return '';
  return String(tag).split('|').map(function(t){ return '<span class="cnt' + (/^\d/.test(t) ? '' : ' warn') + '">' + (/^(\d+) (.+)$/.test(t) ? '<b>' + t.replace(/ .*/, '') + '</b>' + esc(t.replace(/^\d+ /, '')) : esc(t)) + '</span>'; }).join('');
}
function rememberInfo(f, book, count){
  return Promise.resolve(railLabel(book)).then(function(label){
    lsSet('shop-info:' + f.id, { u: f.updated, label: label, lv: 3 });
    if (!count || book.raw) return;
    // the job list's ring needs the job's total box count, even on a tablet that hasn't opened the job yet
    return shopSheets(book).then(function(items){
      var keys = []; items.forEach(function(it){ it.L = layout(book, it); itemKeys(it).forEach(function(k){ keys.push(it.sh.name + '|' + k); }); });
      var p = decodeProg(lsGet(progKey(f.id))), dn = keys.filter(function(k){ return p.done[k]; }).length;
      writeSum(f.id, { dn: dn, fin: p.fin, asm: p.asm }, keys.length);
      writeWSum(f.id, wLoad(f.id), weldRows(items.filter(function(it){ return it.sh.name === 'CUT SHEET'; })[0]).length);
    }).catch(function(){});
  });
}
// fetch new or changed jobs in the background: the list learns their rail counts, and they're on the tablet for when there's no signal
var prefetching = false;
function prefetch(){
  if (prefetching) return; prefetching = true;
  var todo = jobs.concat(lateJobs());
  (function next(){
    var f = todo.shift(); if (!f){ prefetching = false; return; }
    var info = lsGet('shop-info:' + f.id);
    fileGet(f.id).then(function(local){
      if (local && local.updated >= f.updated && info && info.u === f.updated && info.lv === 3 && (lsGet(SUM + f.id) || {}).total && lsGet(WSUM + f.id)) return next();
      var got = local && local.updated >= f.updated ? Promise.resolve(local.b64) : apiNew('fabopen2', 'fabopen', { id: f.id }).then(function(r){ filePut({ id: f.id, name: f.name, updated: f.updated, b64: r.b64 }); return r.b64; });
      return got.then(function(b64){ return parseBook(b64); }).then(function(book){ return rememberInfo(f, book, true); }).then(function(){ if (!cur) renderList(false); next(); }, function(){ next(); });
    });
  })();
}
el('ver').textContent = (WELD ? 'Shop Welds' : 'Shop Cuts') + ' · version ' + VERSION;
var refreshAsked = false, updAsked = false;
var listFresh = false;   // once the backend has answered, the copy saved on the tablet never overwrites it
function loadList(){
  kvGet('list').then(function(l){ kvGet('donelist').then(function(d){ if (listFresh) return; if (d && !doneJobs) doneJobs = d; if (l && !jobs.length){ jobs = l; renderList(true); } }); });
  apiNew('fablist2', 'fablist', {}).then(function(r){
    netUp(); listFresh = true; if (typeof partsFrom === 'function') partsFrom(r); if (typeof msgFrom === 'function') msgFrom(r); jobs = r.files || []; doneJobs = r.done || null; if (Array.isArray(r.hold)){ holdJobs = r.hold; lsSet('shop-hold', holdJobs); } if (Array.isArray(r.pdfs)){ pdfJobs = r.pdfs; lsSet('shop-pdfs', pdfJobs); } if (r.notes && typeof r.notes === 'object'){ jobNotes = r.notes; lsSet('shop-notes', jobNotes); } if (Array.isArray(r.prio)){ prio = r.prio; lsSet('shop-prio', prio); } if (Array.isArray(r.order)){ jorder = r.order; lsSet('shop-order', jorder); } if (Array.isArray(r.remakes)){ remakes = rmApply(r.remakes); lsSet('shop-remakes', remakes); } applyPrio(); kvSet('list', jobs); if (doneJobs) kvSet('donelist', doneJobs);
    renderList(false); if (!el('mgr').hidden) renderMgr(); msg(''); prefetch(); pullAll(); flushPending();
    if (refreshAsked){ refreshAsked = false; reloadBtn(2); toast('✓ Up to date · version ' + VERSION); }
    // forget files that are neither in Ready to Fab nor completed in the last 50 days
    fileKeys().then(function(ks){ var keep = {}; jobs.concat(completedList(), lateCand(), holdJobs, pdfJobs).forEach(function(f){ keep[f.id] = 1; }); ks.forEach(function(id){ if (!keep[id]) fileDel(id); }); });
  }, function(e){
    if (!e.code) e = { code: 'offline', message: 'no signal' };
    if (e.code === 'offline') netDown();
    if (refreshAsked){ refreshAsked = false; reloadBtn(0); toast('No signal, so this is the list from last time.'); }
    if (e.code === 'pin') return askPin(e.message === 'wrong PIN' ? 'That PIN didn’t work. Try again.' : 'Enter the crew PIN once on this tablet.', loadList);
    if (!jobs.length) el('jobs').innerHTML = '<div class="empty">Couldn’t reach Drive (' + esc(e.message || 'no signal') + '). Jobs opened before are still on this tablet once the list has loaded once.</div>';
    else renderList(true);
  });
}
el('jobs').addEventListener('click', function(e){ if (e.target.closest('[data-act="donetoggle"]')){ lsSet(UI + 'done-open', lsGet(UI + 'done-open') === 1 ? 0 : 1); return renderList(false); } var rb = e.target.closest('[data-rm]'); if (rb) return openJob(remakeJob(remakes[+rb.getAttribute('data-rm')])); var b = e.target.closest('[data-k]'); if (b) return openJob(jobs[+b.getAttribute('data-k')]); var wj = e.target.closest('[data-w]'); if (wj) return openJob(shownW[+wj.getAttribute('data-w')]); var pf = e.target.closest('[data-pdf]'); if (pf) return openPdf(pdfJobs[+pf.getAttribute('data-pdf')]); var h = e.target.closest('[data-h]'); if (h) return openJob(Object.assign({}, holdJobs[+h.getAttribute('data-h')], { hold: 1 })); var d = e.target.closest('[data-d]'); if (d) openJob(shownDone[+d.getAttribute('data-d')]); });
// Refresh list: also checks for a newer version of the app (if one arrives, the app reloads and says so)
// the button shows it was tapped (Matt, 22 Dec): spins with Refreshing… until the list is back, then ✓ Updated for a moment
var reloadT = null;
function reloadBtn(st){ var b = el('reload'); clearTimeout(reloadT); b.classList.toggle('busy', st === 1); b.classList.toggle('okd', st === 2); b.disabled = st === 1;
  b.innerHTML = st === 1 ? '<span class="spin" aria-hidden="true"></span>Refreshing…' : st === 2 ? '✓ Updated' : 'Refresh list';
  if (st === 2) reloadT = setTimeout(function(){ reloadBtn(0); }, 2500); }
el('reload').onclick = function(){
  if (refreshAsked) return; reloadBtn(1);
  refreshAsked = true; updAsked = true; loadList();
  if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(function(reg){ if (reg) reg.update().catch(function(){}); });
};

// ---------- reading the workbook (values Excel already calculated) ----------
var P = new DOMParser();
function xml(s){ return P.parseFromString(s, 'application/xml'); }
function kids(n, tag){ return Array.prototype.slice.call(n.getElementsByTagName(tag)); }
function colNum(s){ var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n; }
function colName(n){ var s = ''; while (n > 0){ var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function splitRef(r){ var m = /^\$?([A-Z]+)\$?(\d+)$/.exec(r); return m ? { c: colNum(m[1]), r: +m[2] } : null; }
function parseBook(b64){
  return JSZip.loadAsync(b64, { base64: true }).then(function(z){
    var f = function(p){ return z.file(p) ? z.file(p).async('string') : Promise.resolve(''); };
    return Promise.all([f('xl/workbook.xml'), f('xl/_rels/workbook.xml.rels'), f('xl/sharedStrings.xml'), f('xl/styles.xml')]).then(function(a){
      var wb = xml(a[0]), rels = {}, ss = [], st = { fmts: {}, xfs: [], fonts: [], fills: [] };
      kids(xml(a[1]), 'Relationship').forEach(function(r){ rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
      if (a[2]) kids(xml(a[2]), 'si').forEach(function(si){ ss.push(kids(si, 't').map(function(t){ return t.textContent; }).join('')); });
      if (a[3]){
        var sd = xml(a[3]);
        kids(sd, 'numFmt').forEach(function(n){ st.fmts[n.getAttribute('numFmtId')] = n.getAttribute('formatCode'); });
        var fonts = sd.getElementsByTagName('fonts')[0], fills = sd.getElementsByTagName('fills')[0], xfs = sd.getElementsByTagName('cellXfs')[0];
        if (fonts) kids(fonts, 'font').forEach(function(fn){ var col = fn.getElementsByTagName('color')[0]; st.fonts.push({ b: fn.getElementsByTagName('b').length > 0, rgb: col && col.getAttribute('rgb') }); });
        if (fills) kids(fills, 'fill').forEach(function(fl){ var fg = fl.getElementsByTagName('fgColor')[0], pt = fl.getElementsByTagName('patternFill')[0]; st.fills.push(pt && pt.getAttribute('patternType') === 'solid' && fg ? (fg.getAttribute('rgb') || (fg.getAttribute('theme') != null ? 'theme' + fg.getAttribute('theme') + ':' + (fg.getAttribute('tint') || 0) : null)) : null); });
        if (xfs) kids(xfs, 'xf').forEach(function(x){ var al = x.getElementsByTagName('alignment')[0]; st.xfs.push({ fmt: x.getAttribute('numFmtId') || '0', font: +(x.getAttribute('fontId') || 0), fill: +(x.getAttribute('fillId') || 0), h: al && al.getAttribute('horizontal'), wrap: al && al.getAttribute('wrapText') === '1' }); });
      }
      var sheets = kids(wb, 'sheet').map(function(s, k){
        var t = rels[s.getAttribute('r:id')] || '';
        return { name: s.getAttribute('name'), state: s.getAttribute('state') || 'visible', path: t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''), idx: k };
      });
      kids(wb, 'definedName').forEach(function(d){ if (d.getAttribute('name') === '_xlnm.Print_Area' && d.getAttribute('localSheetId') != null){ var sh = sheets[+d.getAttribute('localSheetId')]; if (sh) sh.pa = d.textContent; } });
      // the field app marks its saves "recalculate on open"; Excel clears that when it saves, so a sheet still carrying it was never crunched
      var calc = wb.getElementsByTagName('calcPr')[0], raw = !!(calc && calc.getAttribute('fullCalcOnLoad') === '1');
      return { z: z, sheets: sheets, ss: ss, st: st, cache: {}, raw: raw };
    });
  });
}
function parseSheet(book, sh){
  if (book.cache[sh.name]) return Promise.resolve(book.cache[sh.name]);
  return book.z.file(sh.path).async('string').then(function(s){
    var d = xml(s), out = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 0 };
    kids(d, 'col').forEach(function(c){ for (var i = +c.getAttribute('min'); i <= +c.getAttribute('max'); i++){ if (c.getAttribute('hidden') === '1') out.hc[i] = 1; if (c.getAttribute('width')) out.w[i] = +c.getAttribute('width'); } });
    kids(d, 'row').forEach(function(r){
      var rn = +r.getAttribute('r'); if (r.getAttribute('hidden') === '1') out.hr[rn] = 1;
      kids(r, 'c').forEach(function(c){
        var ref = splitRef(c.getAttribute('r')); if (!ref) return;
        var t = c.getAttribute('t'), vEl = c.getElementsByTagName('v')[0], v = vEl ? vEl.textContent : null, val;
        if (t === 's') val = book.ss[+v]; else if (t === 'inlineStr'){ val = kids(c, 't').map(function(x){ return x.textContent; }).join(''); }
        else if (t === 'str' || t === 'e') val = v; else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE'; else val = v == null || v === '' ? null : +v;
        out.cells[ref.r + ':' + ref.c] = { v: val, s: +(c.getAttribute('s') || 0) };
        if (val != null && val !== ''){ out.maxR = Math.max(out.maxR, ref.r); out.maxC = Math.max(out.maxC, ref.c); }
      });
    });
    kids(d, 'mergeCell').forEach(function(m){ var p = m.getAttribute('ref').split(':'), a = splitRef(p[0]), b = splitRef(p[1] || p[0]); if (a && b) out.merges.push({ r1: a.r, c1: a.c, r2: b.r, c2: b.c }); });
    book.cache[sh.name] = out; return out;
  });
}
function cellVal(sd, r, c){ var x = sd.cells[r + ':' + c]; return x ? x.v : null; }
// the print area: a plain range, or OFFSET(A1,0,0,<rows in a cell>,<cols>) like the Post and Cut sheets
function printArea(sh, sd){
  var pa = sh.pa || '', m = /OFFSET\([^!]+!\$?([A-Z]+)\$?(\d+),\s*0,\s*0,\s*[^!]+!\$?([A-Z]+)\$?(\d+),\s*(\d+)\)/i.exec(pa);
  if (m){ var rows = +cellVal(sd, +m[4], colNum(m[3])) || sd.maxR; return { r1: +m[2], c1: colNum(m[1]), r2: +m[2] + rows - 1, c2: colNum(m[1]) + +m[5] - 1 }; }
  m = /!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)/.exec(pa);
  if (m) return { r1: +m[2], c1: colNum(m[1]), r2: +m[4], c2: colNum(m[3]) };
  return { r1: 1, c1: 1, r2: sd.maxR, c2: sd.maxC };
}

// ---------- number formats (fractions in 16ths like the printed sheet) ----------
var BUILTIN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 22: 'm/d/yyyy h:mm' };
function fmtCode(book, s){ var x = book.st.xfs[s]; if (!x) return 'General'; return book.st.fmts[x.fmt] || BUILTIN[x.fmt] || 'General'; }
function show(book, cell){
  if (!cell || cell.v == null) return '';
  var v = cell.v; if (typeof v !== 'number') return String(v);
  var code = fmtCode(book, cell.s).split(';')[0];
  if (/\?\/|#\s*\?+\/|\/\d+/.test(code) && /\//.test(code) && !/[dmy]{2}/i.test(code)){
    var dm = /\/(\d+)/.exec(code), den = dm ? +dm[1] : 16, neg = v < 0, a = Math.abs(v), n = Math.round(a * den), w = Math.floor(n / den), r = n % den;
    if (!dm && r){ var g = function(x, y){ return y ? g(y, x % y) : x; }, k = g(r, den); r /= k; den /= k; }
    return (neg ? '-' : '') + (r ? (w ? w + ' ' : '') + r + '/' + den : String(w));
  }
  if (/[dmy]{1,4}/i.test(code) && !/0/.test(code) && v > 20000){ var dt = new Date(Math.round((v - 25569) * 864e5)); return dt.toLocaleDateString([], { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' }); }
  if (/%/.test(code)) return (v * 100).toFixed((/\.(0+)/.exec(code) || ['', ''])[1].length) + '%';
  var dec = /\.(0+)/.exec(code);
  if (dec) return v.toFixed(dec[1].length);
  if (code === '0' || code === '#,##0') return String(Math.round(v));
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10000) / 10000);
}
var THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];
function fillCss(book, s){
  var x = book.st.xfs[s], f = x && book.st.fills[x.fill]; if (!f) return '';
  var hex;
  if (f.indexOf('theme') === 0){ var p = f.slice(5).split(':'), base = THEME[+p[0]] || 'FFFFFF', tint = +p[1] || 0; hex = base.match(/../g).map(function(h){ var c = parseInt(h, 16); c = tint > 0 ? c + (255 - c) * tint : c * (1 + tint); return ('0' + Math.round(c).toString(16)).slice(-2); }).join(''); }
  else hex = f.length === 8 ? f.slice(2) : f;
  if (/^f{6}$/i.test(hex)) return '';
  return 'background:#' + hex + ';';
}

// ---------- which sheets the shop sees ----------
var SHOP = [
  { n: 'COVER', label: 'Cover', always: 1, view: 1 },
  { n: 'POST SHEET', label: 'Posts', always: 1 },
  { n: 'CUT SHEET', label: 'Cuts', always: 1 },
  { n: 'CUSTOM POST CUT', label: 'Custom posts', has: function(sd){ return cellVal(sd, 8, 1) != null && cellVal(sd, 8, 1) !== ''; } },
  { n: 'SLEEVES', label: 'Angles', has: function(sd){ var a = String(cellVal(sd, 4, 1) || ''); return a !== '' && !/^no angled/i.test(a); } },
  { n: 'Rail to Wall', label: 'Screens · Rail to Wall', has: screenUnits },
  { n: 'Wall to Wall', label: 'Screens · Wall to Wall', has: screenUnits }
];
// privacy screens: a tab only when column A lists at least one unit number (row 7 down)
// a unit label in column A: a number (303) or a tag with a number in it (SS5.1)
function scrUnit(v){ if (v == null) return false; var t = String(v).trim(); if (!t) return false; if (!isNaN(+t)) return +t > 0; return /\d/.test(t) && !/total|unit|amt/i.test(t); }
function screenUnits(sd){ for (var r = 7; r <= (sd.maxR || 60); r++){ if (scrUnit(cellVal(sd, r, 1))) return true; } return false; }
var SCREEN_RE = /^(Rail|Wall) to Wall$/;
// how many units of a screen sheet are short (wide Post B, no channels) and how many are regular
function screenShort(sd){
  var pa = 0, out = { short: 0, reg: 0, size: '' }; for (var c = 1; c <= (sd.maxC || 30); c++) if (/^post a$/i.test(String(cellVal(sd, 6, c) || '').trim())) pa = c;
  for (var r = 7; r <= (sd.maxR || 60); r++){
    var u = cellVal(sd, r, 1); if (!scrUnit(u)) continue;
    var m = pa ? String(cellVal(sd, r, pa) || '').match(/(\d+)\s*x\s*(\d+)/) : null;
    if (m){ out.short++; if (!out.size) out.size = m[1] + 'x' + m[2]; } else out.reg++;
  }
  return out;
}
// short screens: only a Post B is cut, in a wider size (the sheet shows "4x2 Post" in the Post A column)
function screenWide(sd){
  var pa = 0, seen = {}; for (var c = 1; c <= (sd.maxC || 30); c++) if (/^post a$/i.test(String(cellVal(sd, 6, c) || '').trim())) pa = c;
  if (!pa) return '';
  for (var r = 7; r <= (sd.maxR || 60); r++){ var m = String(cellVal(sd, r, pa) || '').match(/(\d+)\s*x\s*(\d+)/); if (m) seen[m[1] + 'x' + m[2]] = 1; }
  var k = Object.keys(seen); return k.length ? '<span><i>Post B</i>' + esc(k.join(' / ')) + ' wide · no Post A</span>' : '';
}
// the screen sheet's top block (job, colour, top rail, small parts) as one tidy line instead of the spreadsheet grid
function screenHead(item){
  var sd = item.sd, v = function(r, c){ var x = cellVal(sd, r, c); return x == null ? '' : String(x).trim(); };
  var parts = [[3, 4, 5], [3, 6, 7], [3, 8, 9]].map(function(a){ var n = v(a[0], a[2]); return v(a[0], a[1]) ? '<span class="sp"><b>' + esc(n === '' ? '0' : n) + '</b>' + esc(v(a[0], a[1])) + '</span>' : ''; }).join('');
  return '<div class="scrhead"><div class="scrinfo">' + (v(3, 2) ? '<span><i>Colour</i>' + esc(v(3, 2)) + '</span>' : '') + (v(4, 2) ? '<span><i>Top rail</i>' + esc(v(4, 2)) + '</span>' : '') +
    '<span><i>Type</i>' + (item.sh.name === 'Rail to Wall' ? 'Rail to wall' : 'Wall to wall') + '</span>' + screenWide(sd) + '</div>' +
    (parts ? '<div class="scrparts"><i>Small parts for the job</i>' + parts + '</div>' : '') + '</div>';
}
var SKIP = /^(INPUT|Inputs|GLASS ORDER.*|GLASS CALC|COST .*|CUSTOM POSTS|SPEC_.*|ENGINE.*|STICK CALC|LISTS|Lists|PAINT|PRICES|Paint .*|W-W Glass|R-W Glass|Sheet\d+)$/;
// SCREENS sheet (screen rails inside a railing job): job info and the screen settings as a block, then one row per screen rail
// with a ✓ for the top rail, glass channel and double channel. Posts are cut on the Custom posts tab.
function railScreens(sd){
  var v = function(r, c){ var x = cellVal(sd, r, c); return x == null ? '' : x; }, H = null, col = {}, r, c;
  for (r = 1; r <= 40 && H == null; r++) if (/^rail$/i.test(String(v(r, 1)).trim()) && /^measurement$/i.test(String(v(r, 2)).trim())) H = r;
  if (H == null) return null;
  for (c = 1; c <= 16; c++){ var hh = String(v(H, c)).trim().toLowerCase(); if (hh && col[hh] == null) col[hh] = c; }
  var rails = [];
  for (r = H + 1; r <= (sd.maxR || 60); r++){ var tg = String(v(r, 1)).trim(); if (/^totals?$/i.test(tg)) break; if (tg === '' || (!/^\d/.test(tg) && typeof v(r, 2) !== 'number')) continue; rails.push(r); }   // tags like 10.3 or Northwest.1
  if (!rails.length) return null;
  var get = function(r, k){ return col[k] ? v(r, col[k]) : ''; };
  var setting = function(re){ for (var q = 1; q < H; q++) if (re.test(String(v(q, 1)).trim())) return v(q, 2); return ''; };
  var len = function(x){ return x === '' || x == null ? '' : typeof x === 'number' ? fmt16(x) : String(x).replace(/\s+/g, ' ').trim(); };
  var N = 11, fake = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: N }, R = 0, YEL = 'background:#FFF2CC;';
  var put = function(c, val, o){ fake.cells[R + ':' + c] = Object.assign({ v: val }, o || {}); };
  var info = function(lab, val, cls){ if (String(val).trim() === '') return; R++; var z = R % 2 ? '' : YEL; put(1, lab, { c: 1, css: z, cls: cls }); put(2, String(val), { c: 1, b: 1, css: z, cls: cls ? cls.replace('hilab', 'hival') : '' }); fake.merges.push({ r1: R, r2: R, c1: 2, c2: N }); };
  R++; put(1, 'PRIVACY SCREENS', { b: 1 });
  info('Job', setting(/^job$/i)); info('Colour', setting(/^colou?r$/i)); info('Mount', setting(/^mount$/i));
  var dd = setting(/^double channel distance down/i);
  info('Screen post height', len(setting(/^screen post ht/i)), 'hilab');
  info('Glass channel block', len(setting(/^glass channel block ht/i)), 'hilab');
  info('Double channel', dd !== '' ? len(dd) + '" down' : '', 'hilab');
  if (setting(/^end post profile/i) !== '' || setting(/^mid post profile/i) !== ''){ info('End post profile', setting(/^end post profile/i), 'hilab'); info('Mid post profile', setting(/^mid post profile/i), 'hilab'); }
  else info('Post profile', setting(/^post profile/i), 'hilab');
  var np = rails.reduce(function(t, rr){ return t + (+get(rr, 'posts') || 0); }, 0);
  info('Posts', (np ? np + ' · ' : '') + 'cut on the Custom posts tab');
  R++;
  R++; put(1, '1 · Cuts');
  R++; ['Rail', 'Top rail', '✓', 'Glass channel', '✓', 'Double channel', '✓', 'Left end', 'Right end', 'Assembled', '✓'].forEach(function(t, i){ put(i + 1, t, { c: 1, cls: 'hwrap' }); });
  rails.forEach(function(rr, i){ R++; var z = i % 2 ? YEL : 'background:#fff;', o = { c: 1, b: 1, css: z };
    put(1, String(v(rr, 1)).trim(), o); put(2, len(get(rr, 'top rail')), o); put(3, '', { css: z });
    put(4, len(get(rr, 'glass channel')), o); put(5, '', { css: z });
    put(6, len(String(get(rr, 'double channel')).split('·')[0]), o); put(7, '', { css: z });
    put(8, len(get(rr, 'left end')), o); put(9, len(get(rr, 'right end')), o); put(10, String(v(rr, 1)).trim(), Object.assign({}, o, { cls: 'divl' })); put(11, '', { css: z }); });   // Assembled: one box per screen
  fake.maxR = R;
  var prof = {}; rails.forEach(function(rr){ prof[String(v(rr, 1)).trim()] = String(get(rr, 'profile') || setting(/^(end )?post profile/i) || '').trim(); });
  return { fake: fake, dd: +dd || 0, tags: rails.map(function(rr){ return String(v(rr, 1)).trim(); }), prof: prof, ph: +setting(/^screen post ht/i) || 0 };
}
// a value from a sheet's info block: the first filled cell to the right of a label
function sheetInfo(sd, re){
  for (var r = 1; r <= 12; r++) for (var c = 1; c <= 10; c++) if (re.test(String(cellVal(sd, r, c) == null ? '' : cellVal(sd, r, c)).trim())){
    for (var c2 = c + 1; c2 <= c + 5; c2++){ var x = cellVal(sd, r, c2); if (x != null && String(x).trim() !== '') return x; } }
  return '';
}
// CUSTOM POST CUT rebuilt: one row per post with ✓ boxes for Cut, Blocked and (fascia jobs) Bracket. The Posts tab's
// 4 · Custom posts, 5 · Custom post blocking and 6 · Custom post bracketing tick these same boxes.
function customFake(sd, fas){
  var rails = customRails(sd); if (!rails.length) return null;
  var head = ['Post #', 'Position', 'Type', 'Post cut', '✓', 'Block L', 'Block R', '✓'].concat(fas ? ['Bracket', '✓'] : []), N = head.length;
  var fake = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: N }, R = 0, YEL = 'background:#FFF2CC;';
  var put = function(c, val, o){ fake.cells[R + ':' + c] = Object.assign({ v: val }, o || {}); };
  var len = function(x){ return x ? fmt16(x) : '—'; };
  R++; put(1, 'CUSTOM POSTS', { b: 1 });
  R++; head.forEach(function(t, i){ put(i + 1, t, { c: 1 }); });
  rails.forEach(function(rl){
    R++; put(1, 'Rail ' + rl.tag + ' · ' + rl.posts.length + ' post' + (rl.posts.length === 1 ? '' : 's'), { b: 1, css: 'background:#E3EAF0;text-align:left;' }); fake.merges.push({ r1: R, r2: R, c1: 1, c2: N });
    rl.posts.forEach(function(p, i){ R++; var z = i % 2 ? YEL : 'background:#fff;', o = { c: 1, b: 1, css: z };
      put(1, p.n, o); put(2, p.pos, o); put(3, p.type, o); put(4, len(p.cut), o); put(5, '', { css: z }); put(6, len(p.bl), o); put(7, len(p.br), o); put(8, '', { css: z });
      if (p.bl2 || p.br2){ fake.cells[R + ':6'].v = len(p.bl) + (p.bl2 ? '\n2nd ' + len(p.bl2) : ''); fake.cells[R + ':7'].v = len(p.br) + (p.br2 ? '\n2nd ' + len(p.br2) : ''); fake.cells[R + ':6'].cls = fake.cells[R + ':7'].cls = 'cpblk2'; }
      if (fas){ put(9, fasBracket(p.type, p.so, p.dfsf, p.bht).label + (p.so ? ' · ' + fmtIn(p.so) + ' standoff' : '') + (p.bkTop ? ' · top ' + fmtIn(p.bkTop) + ' down' : ''), Object.assign({}, o, { cls: 'cpbrcell', bk: p.bkTop || 0, so: p.so || 0, bht: p.bht || 0, dfsf: p.dfsf || '' })); put(10, '', { css: z }); } });
  });
  fake.maxR = R;
  return fake;
}
// Mech screen jobs ("Mech Screen - Cut Sheet" / "Post Sheet"): rebuilt into a Posts tab and a Cuts tab with tick boxes
function mechSheets(book){
  var cs = book.sheets.filter(function(x){ return x.name === 'Cut Sheet'; })[0], ps = book.sheets.filter(function(x){ return x.name === 'Post Sheet'; })[0];
  return Promise.all([parseSheet(book, cs), ps ? parseSheet(book, ps) : null]).then(function(a){
    var C = a[0], Q = a[1], out = [];
    var v = function(sd, r, c){ var x = cellVal(sd, r, c); return x == null ? '' : x; }, tv = function(sd, r, c){ return String(v(sd, r, c)).trim(); };
    var len = function(x){ return x === '' || x == null ? '' : typeof x === 'number' ? fmt16(x) : String(x).trim(); };
    var mk = function(N){ var f = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: N }, R = 0, YEL = 'background:#FFF2CC;';
      return { f: f, row: function(){ return ++R; }, put: function(c, val, o){ f.cells[R + ':' + c] = Object.assign({ v: val }, o || {}); }, R: function(){ return R; }, YEL: YEL,
        info: function(lab, val, cls){ if (String(val).trim() === ''){ return; } R++; var z = R % 2 ? '' : YEL; f.cells[R + ':1'] = { v: lab, c: 1, css: z, cls: cls }; f.cells[R + ':2'] = { v: String(val), c: 1, b: 1, css: z, cls: cls ? cls.replace('hilab', 'hival') : '' }; f.merges.push({ r1: R, r2: R, c1: 2, c2: N }); } }; };
    var info = function(sd, re){ return sheetInfo(sd, re); };
    var code = function(t){ t = String(t || '').trim(); return /^(MO|FCO)$/i.test(t) ? 'Open' : /^E$/i.test(t) ? 'End' : /^M$/i.test(t) ? 'Mid' : /^FC$/i.test(t) ? 'Corner' : t; };   // FC reads as Corner in the shop
    var label = function(sd, re){ for (var q = 1; q <= 40; q++) for (var cq = 1; cq <= 12; cq++) if (re.test(tv(sd, q, cq))) return v(sd, q, cq + 1); return ''; };

    // ---- Posts tab
    if (Q){
      var P = mk(7), H = null, col = {}, r, c;
      P.row(); P.put(1, 'MECH SCREEN · POSTS', { b: 1, cls: 'mpfirst' });
      P.info('Job', info(Q, /^job:?$/i)); P.info('Colour', info(Q, /^colou?r:?$/i)); P.info('Mount', info(Q, /^mount type:?$/i)); P.info('Post', String(info(Q, /^post type:?$/i)).replace(/\s*\([^)]*along run[^)]*\)/i, ''), 'hilab');
      P.info('Standoff', len(info(Q, /^standoff:?$/i)), 'hilab');
      var tp = ''; for (var rq = 1; rq <= 40; rq++) if (/^total posts$/i.test(tv(Q, rq, 1))) tp = v(Q, rq, 2);
      // 1 · posts to cut (height × qty) and 2 · weld-on brackets, read from the sheet's summary blocks
      var cuts = [], brk = [];
      for (r = 1; r <= 40; r++){ if (/^post height$/i.test(tv(Q, r, 1)) && /^qty$/i.test(tv(Q, r, 2))) for (var q = r + 1; q <= r + 12 && tv(Q, q, 1) !== '' && !isNaN(+v(Q, q, 1)); q++) cuts.push({ h: v(Q, q, 1), n: v(Q, q, 2) });
        if (/^bracket$/i.test(tv(Q, r, 5)) && /^qty$/i.test(tv(Q, r, 6))) for (var q2 = r + 1; q2 <= r + 12 && tv(Q, q2, 5) !== '' && !/^total$/i.test(tv(Q, q2, 5)); q2++) brk.push({ b: tv(Q, q2, 5), n: v(Q, q2, 6), note: tv(Q, q2, 7).replace(/\bFC\b(\s+corner\b)?/gi, 'corner') }); }
      if (cuts.length) P.info('Post height', cuts.map(function(x){ return len(x.h); }).join(', '), 'hilab');
      P.info('Posts', String(tp || cuts.reduce(function(t, x){ return t + (+x.n || 0); }, 0)), 'hilab');
      var bht = label(Q, /^bracket ht/i); if (bht !== '') P.info('Bracket height', len(bht), 'hilab');
      P.row(); P.row(); P.put(1, '1 · Post cutting'); P.row(); ['Post height', 'Qty', '✓'].forEach(function(t, i){ P.put(i + 1, t, { c: 1 }); });
      cuts.forEach(function(x, i){ P.row(); var o = { c: 1, b: 1, css: '' }; P.put(1, len(x.h), o); P.put(2, String(x.n), o); P.put(3, '', { css: o.css }); });
      if (brk.length){ P.row(); P.row(); P.put(1, '2 · Weld-on brackets'); P.row(); ['Bracket', 'Qty', '✓', 'Note'].forEach(function(t, i){ P.put(i + 1, t, { c: 1 }); });
        brk.forEach(function(x, i){ P.row(); var o = { c: 1, b: 1, css: '' }; P.put(1, x.b, o); P.put(2, String(x.n), o); P.put(3, '', { css: o.css }); P.put(4, x.note, { c: 1, css: o.css, cls: 'hwrap' }); P.f.merges.push({ r1: P.R(), r2: P.R(), c1: 4, c2: 7 }); }); }
      // 3 · the post list, for reference
      for (r = 1; r <= 60 && H == null; r++) if (/^post #$/i.test(tv(Q, r, 1))) H = r;
      if (H != null){ for (c = 1; c <= 11; c++){ var hh = tv(Q, H, c).toLowerCase(); if (hh) col[hh] = c; }
        P.row(); P.row(); P.put(1, '3 · Post list'); P.row(); ['Post #', 'Panel', 'Position', 'Code', 'Height', 'Bracket', '✓'].forEach(function(t, i){ P.put(i + 1, t, { c: 1 }); });
        for (r = H + 1; r <= (Q.maxR || 400) && tv(Q, r, 1) !== ''; r++){ P.row(); var o2 = { c: 1, css: '' };
          P.put(1, tv(Q, r, 1), Object.assign({ b: 1 }, o2)); P.put(2, tv(Q, r, col['screen / wall'] || 3), o2); P.put(3, tv(Q, r, col.position || 4), o2); P.put(4, code(tv(Q, r, col['post code'] || 5)), Object.assign({ b: 1 }, o2)); P.put(5, len(v(Q, r, col['post height'] || 6)), o2); P.put(6, tv(Q, r, col['weld-on'] || 8) || tv(Q, r, col.brackets || 7), Object.assign({ b: 1 }, o2)); P.put(7, '', o2); } }
      P.f.maxR = P.R();
      out.push({ sh: { name: 'MECH POSTS', state: 'visible', pa: '' }, sd: P.f, label: 'Posts' });
      // ---- Angles tab: weld-on brackets cut from angle. 3x2 for DF (2 a post) and SF (1); 5x3 for FC posts (per-post count on the sheet).
      // Lengths are typed on the Post Sheet's Angle cuts block; quantities are counted here from the post list so they're right even unrecalculated.
      if (H != null){
        var AR = null; for (r = 1; r <= 30 && AR == null; r++) for (c = 1; c <= 14; c++) if (/^angle cuts$/i.test(tv(Q, r, c))){ AR = { r: r, c: c }; break; }
        var aLen = function(re){ if (!AR) return ''; for (var q3 = AR.r + 1; q3 <= AR.r + 6; q3++) if (re.test(tv(Q, q3, AR.c))) return v(Q, q3, AR.c + 1); return ''; };
        var perFC = AR ? (+v(Q, AR.r + 3, AR.c + 2) || 1) : 1;
        for (var q4 = AR ? AR.r + 1 : 0; AR && q4 <= AR.r + 6; q4++) if (/^5x3/i.test(tv(Q, q4, AR.c))) perFC = +v(Q, q4, AR.c + 2) || 1;
        var n32 = 0, n53 = 0, big = '5x3';
        var fromList = brk.filter(function(x){ return /^(SF|DF|3x5|5x3)/i.test(x.b); });
        if (fromList.length){ fromList.forEach(function(x){ if (/^(3x5|5x3)/i.test(x.b)){ n53 += +x.n || 0; big = x.b.replace(/[LR]$/i, ''); } else n32 += +x.n || 0; }); }
        else for (r = H + 1; r <= (Q.maxR || 400) && tv(Q, r, 1) !== ''; r++){ var pc = tv(Q, r, col['post code'] || 5).toUpperCase(), wb = tv(Q, r, col['weld-on'] || 8).toUpperCase();
          if (pc === 'FC') n53 += perFC; else if (wb === 'DF') n32 += 2; else if (/^SF/.test(wb)) n32 += 1; }
        // cut length: the Angle cuts block if there is one, else the bracket height (every angle is cut to it)
        var bh2 = label(Q, /^bracket ht/i), l32 = aLen(/^3x2/i), l53 = aLen(/^(5x3|3x5)/i); if (l32 === '') l32 = bh2; if (l53 === '') l53 = bh2;
        var A = mk(5);
        A.row(); A.put(1, 'MECH SCREEN · ANGLES', { b: 1 });
        A.info('Job', info(Q, /^job:?$/i)); A.info('Colour', info(Q, /^colou?r:?$/i));
        if (l32 !== '' && l32 === l53) A.info('Angle length', len(l32), 'hilab'); else { A.info('3x2 angle', l32 !== '' ? len(l32) : 'length not set on the Post Sheet', 'hilab'); A.info(big + ' angle', l53 !== '' ? len(l53) : 'length not set on the Post Sheet', 'hilab'); }
        A.row(); A.row(); A.put(1, '1 · Angle cutting'); A.row(); ['Angle', 'For', 'Qty', '✓', 'Cut length'].forEach(function(t, i){ A.put(i + 1, t, { c: 1 }); });
        [['3x2', 'DF (2 a post) · SF (1)', n32, l32], [big, 'Corner posts', n53, l53]].forEach(function(x){ if (!x[2]) return;
          A.row(); var o = { c: 1, b: 1 }; A.put(1, x[0], o); A.put(2, x[1], { c: 1 }); A.put(3, String(x[2]), o); A.put(4, ''); A.put(5, x[3] !== '' ? len(x[3]) : '—', o); });
        A.f.maxR = A.R();
        out.push({ sh: { name: 'MECH ANGLES', state: 'visible', pa: '' }, sd: A.f, label: 'Angles' });
      }
    }

    // ---- Cuts tab: one section per screen / wall, a row per panel: panel ✓ (assembled) and channel cut ✓
    var K = mk(9), HC = null, cc = {}, DV = { cls: 'divl mcol' }, EV = { cls: 'mcol' };
    for (var r2 = 1; r2 <= 30 && HC == null; r2++) if (/^panel$/i.test(tv(C, r2, 1))) HC = r2;
    K.row(); K.put(1, 'MECH SCREEN · CUT SHEET', { b: 1, cls: 'mpanel' }); [2, 5].forEach(function(c0){ K.put(c0, '', { cls: 'mchk' }); }); [3, 4, 6, 7, 8, 9].forEach(function(c0){ K.put(c0, '', { cls: 'mcol' }); });   // first row sets the fixed column widths
    K.info('Job', info(C, /^job:?$/i)); K.info('Colour', info(C, /^colou?r:?$/i)); K.info('Mount', info(C, /^mount type:?$/i));
    K.info('Channel', info(C, /^channel:?$/i), 'hilab'); K.info('Channel blocks', info(C, /^channel blocks:?$/i), 'hilab'); K.info('Post height', len(info(C, /^post height:?$/i)), 'hilab');
    K.info('Max spacing', info(C, /^max spacing:?$/i));
    if (HC != null){
      for (var c2 = 1; c2 <= 11; c2++){ var h2 = tv(C, HC, c2).toLowerCase(); if (h2) cc[h2] = c2; }
      var rows = [], totPieces = 0; for (var r3 = HC + 1; r3 <= (C.maxR || 200); r3++){ var a3 = tv(C, r3, 1); if (a3 === '') continue; if (/^total|:$/i.test(a3)){ totPieces = +v(C, r3, cc.channels || 2) || 0; continue; } rows.push(r3); }
      if (!totPieces) totPieces = rows.reduce(function(t, x){ return t + (+v(C, x, cc.channels || 2) || 0); }, 0);
      K.info('Panels', rows.length + (totPieces ? ' · ' + totPieces + ' channel pieces' : ''));
      K.row(); K.row(); K.put(1, '1 · Panels'); K.row();
      // left post + its bracket, then right post + its bracket, each pair set off by a black line
      ['Panel', '✓', 'Channels', 'Channel cut', '✓', 'Left post', 'Left bracket', 'Right post', 'Right bracket'].forEach(function(t, i){ K.put(i + 1, t, { c: 1, cls: 'hwrap' + (i === 5 || i === 7 ? ' divl' : '') + (t !== '✓' && i ? ' mcol' : '') }); });
      var last = null, n = 0;
      rows.forEach(function(rr, i){
        var nm = tv(C, rr, 1); if (nm !== last){ var cnt = rows.filter(function(x){ return tv(C, x, 1) === nm; }).length; K.row(); K.put(1, nm + ' · ' + cnt + ' panel' + (cnt === 1 ? '' : 's'), { b: 1, css: 'background:#E3EAF0;text-align:left;' }); K.f.merges.push({ r1: K.R(), r2: K.R(), c1: 1, c2: 9 }); last = nm; n = 0; }
        n++; K.row(); var z = '', o = { c: 1, b: 1, css: z };
        var lb = tv(C, rr, cc['left bracket'] || 7), rb = tv(C, rr, cc['right bracket'] || 8);
        K.put(1, nm + ' · ' + n, o); K.put(2, '', { css: z }); K.put(3, String(v(C, rr, cc.channels || 2)), Object.assign({}, o, EV)); K.put(4, len(v(C, rr, cc['channel cut'] || 3)), Object.assign({}, o, EV)); K.put(5, '', { css: z });
        K.put(6, code(tv(C, rr, cc['left post'] || 5)), Object.assign({}, o, DV)); K.put(7, lb || '—', Object.assign({}, o, EV)); K.put(8, code(tv(C, rr, cc['right post'] || 6)), Object.assign({}, o, DV)); K.put(9, rb || '—', Object.assign({}, o, EV));
      });
    }
    K.f.maxR = K.R();
    out.push({ sh: { name: 'MECH CUTS', state: 'visible', pa: '' }, sd: K.f, label: 'Cuts', mech: 1 });
    return out;
  });
}
// ---------- security gates (Security Gate Template) ----------
// GATE DRAWINGS holds a block per gate (name, then 'Overall opening' … 'How many') with an Excel line chart beside it.
// The chart's points are already worked out in the file, so the drawing is redrawn here from them, line for line.
function gateJob(){ return !!(cur && cur.items.some(function(x){ return x.sh.name === 'GATE CUTS'; })); }
function gateCharts(book, sh){
  var z = book.z, dir = function(p){ return p.replace(/[^\/]*$/, ''); }, rel = function(p){ return dir(p) + '_rels/' + p.replace(/^.*\//, '') + '.rels'; };
  var res = function(base, t){ var parts = (t.charAt(0) === '/' ? t.slice(1) : dir(base) + t).split('/'), out = []; parts.forEach(function(x){ if (x === '..') out.pop(); else if (x !== '.') out.push(x); }); return out.join('/'); };
  var rd = function(p){ return z.file(p) ? z.file(p).async('string') : Promise.resolve(''); };
  return rd(rel(sh.path)).then(function(rs){
    var dr = rs ? kids(xml(rs), 'Relationship').filter(function(r){ return /\/drawing$/.test(r.getAttribute('Type')); })[0] : null; if (!dr) return [];
    var dp = res(sh.path, dr.getAttribute('Target'));
    return Promise.all([rd(dp), rd(rel(dp))]).then(function(a){
      if (!a[0]) return [];
      var rid = {}; if (a[1]) kids(xml(a[1]), 'Relationship').forEach(function(r){ rid[r.getAttribute('Id')] = res(dp, r.getAttribute('Target')); });
      var d = xml(a[0]), anchors = [];
      ['xdr:oneCellAnchor', 'xdr:twoCellAnchor', 'oneCellAnchor', 'twoCellAnchor'].forEach(function(t){ anchors = anchors.concat(kids(d, t)); });
      return Promise.all(anchors.map(function(an){
        var fr = an.getElementsByTagName('xdr:from')[0] || an.getElementsByTagName('from')[0], row = fr ? +((fr.getElementsByTagName('xdr:row')[0] || fr.getElementsByTagName('row')[0]) || {}).textContent : 0;
        var ch = an.getElementsByTagName('c:chart')[0]; if (!ch) return null;
        var cp = rid[ch.getAttribute('r:id')]; if (!cp) return null;
        return rd(cp).then(function(cx){ if (!cx) return null; var c = xml(cx), lines = [];
          var pts = function(n){ var o = {}; if (!n) return o; kids(n, 'c:pt').forEach(function(p){ var v = p.getElementsByTagName('c:v')[0]; if (v) o[+p.getAttribute('idx')] = +v.textContent; }); var pc = n.getElementsByTagName('c:ptCount')[0]; o.n = pc ? +pc.getAttribute('val') : 0; return o; };
          kids(c, 'c:ser').forEach(function(se){
            var X = pts(se.getElementsByTagName('c:xVal')[0]), Y = pts(se.getElementsByTagName('c:yVal')[0]), ln = se.getElementsByTagName('a:ln')[0], col = se.getElementsByTagName('a:srgbClr')[0];
            var w = ln && ln.getAttribute('w') ? +ln.getAttribute('w') / 12700 : 1, run = [];
            for (var i = 0; i < Math.max(X.n, Y.n); i++){ if (isFinite(X[i]) && isFinite(Y[i]) && X[i] != null && Y[i] != null) run.push([X[i], Y[i]]); else { if (run.length > 1) lines.push({ p: run, w: w, c: col ? '#' + col.getAttribute('val') : '#000' }); run = []; } }
            if (run.length > 1) lines.push({ p: run, w: w, c: col ? '#' + col.getAttribute('val') : '#000' });
          });
          var ax = {}; kids(c, 'c:valAx').forEach(function(v, k){ var mn = v.getElementsByTagName('c:min')[0], mx = v.getElementsByTagName('c:max')[0]; ax[k] = { min: mn ? +mn.getAttribute('val') : null, max: mx ? +mx.getAttribute('val') : null }; });
          return { row: row + 1, lines: lines, ax: ax };
        });
      })).then(function(cs){ return cs.filter(Boolean); });
    });
  });
}
function gateDrawItem(book){
  var sh = book.sheets.filter(function(s){ return s.name === 'GATE DRAWINGS'; })[0]; if (!sh) return Promise.resolve(null);
  var eng = book.sheets.filter(function(s){ return s.name === 'ENGINE'; })[0];
  return Promise.all([parseSheet(book, sh), gateCharts(book, sh), eng ? parseSheet(book, eng) : null]).then(function(a){
    var sd = a[0], charts = a[1], gates = [], E = [];
    // the template's hidden ENGINE sheet: one row per gate (act = 1 when the gate is in use), named columns
    if (a[2]){ var ed = a[2], hd = {}; for (var c = 1; c <= ed.maxC; c++){ var n = cellVal(ed, 1, c); if (n != null) hd[String(n).trim()] = c; }
      for (var r0 = 2; r0 <= 7; r0++){ if (cellVal(ed, r0, hd.act) !== 1) continue; var o = {}; Object.keys(hd).forEach(function(k){ o[k] = cellVal(ed, r0, hd[k]); }); E.push(o); } }
    for (var r = 1; r <= sd.maxR; r++){
      if (!/^overall opening/i.test(String(cellVal(sd, r + 2, 1) || '').trim())) continue;
      var op = cellVal(sd, r + 2, 2); if (!(typeof op === 'number' && op > 0)) continue;
      var f = [], q = r + 2; for (; q <= sd.maxR && cellVal(sd, q, 1) != null && String(cellVal(sd, q, 1)).trim() !== ''; q++) f.push([String(cellVal(sd, q, 1)).trim(), cellVal(sd, q, 2)]);
      var near = charts.filter(function(c){ return c.row >= r - 1 && c.row <= q + 4; })[0] || null;
      var gname = String(cellVal(sd, r, 1) || 'Gate').trim();
      gates.push({ name: gname, f: f, chart: near, e: E.filter(function(o){ return String(o.label).trim() === gname; })[0] || E[gates.length] || null });
    }
    if (!gates.length) return null;
    return { sh: Object.assign({}, sh, { pa: '' }), sd: sd, label: 'Drawings', view: 1, gates: gates };
  });
}
function gateNum(v, lab){ return typeof v === 'number' ? gateIn(v) + (/how many|pickets|^qty/i.test(lab || '') ? '' : '″') : String(v == null ? '' : v); }
function gateIn(v){ var n = Math.round(v * 16) / 16, w = Math.floor(n + 1e-9), fr = Math.round((n - w) * 16); if (!fr) return String(w); var d = 16; while (fr % 2 === 0){ fr /= 2; d /= 2; } return (w ? w + ' ' : '') + fr + '/' + d; }
function gateSvg(ch){
  var xs = [], ys = []; ch.lines.forEach(function(l){ l.p.forEach(function(p){ xs.push(p[0]); ys.push(p[1]); }); });
  if (!xs.length) return '';
  var pad = 2, x0 = Math.min.apply(null, xs) - pad, x1 = Math.max.apply(null, xs) + pad, y0 = Math.min.apply(null, ys) - pad, y1 = Math.max.apply(null, ys) + pad;
  var W = x1 - x0, H = y1 - y0;
  return '<svg class="gatesvg" viewBox="0 0 ' + W.toFixed(2) + ' ' + H.toFixed(2) + '" role="img" aria-label="Gate drawing">' + ch.lines.map(function(l){
    return '<polyline fill="none" stroke="' + l.c + '" stroke-width="' + Math.max(0.25, l.w * 0.35).toFixed(2) + '" stroke-linejoin="round" points="' + l.p.map(function(p){ return (p[0] - x0).toFixed(2) + ',' + (y1 - p[1]).toFixed(2); }).join(' ') + '"/>';
  }).join('') + '</svg>';
}
// the gate drawn from the template's numbers: elevation from the outside, to scale, with the shop's dimensions
function gateArt(e, f){
  var num = function(k, d){ var v = e[k]; return typeof v === 'number' && isFinite(v) ? v : d; };
  var fld = function(re){ var x = (f || []).filter(function(p){ return re.test(p[0]); })[0]; return x ? x[1] : null; };
  var O = num('O'), W = num('W'), gW = num('gateW'), gH = num('gateH'), so = num('so', 0), td = num('td', 2), gp = num('gp', 2), rh = num('rh', 2.5), pk = num('pk', 0.625);
  var mb = num('midBot'), mt = num('midTop'), ib = num('inBot'), it = num('inTop'), n = num('n', 0), pc = num('PC'), pTop = num('postTop'), pCut = num('postCut'), fl = num('fl', 0), fh = num('fh', 2), ch = 0.75;
  if (!(O > 0 && W > 0 && gW > 0 && gH > 0 && pTop > 0)) return '';
  var side = /side/i.test(e.mount || ''), head = String(e.head || 'None'), fill = String(e.choice || 'None'), outsideLab = (f || []).some(function(p){ return /^hinges on/i.test(p[0]) && /outside/i.test(p[0]); }),
      flip = outsideLab ? e.flip === 1 : e.flip !== 1;   // drawn from the outside (astragal side): newer templates give the hinge side from the outside; older ones gave it from the secure side, so it's mirrored
  var bc = ib - rh, gTop = bc + gH, hw = td, lw = Math.max(0.5, O - 2 * so - hw - W), gap = (W - gW) / 2, pBot = pTop - pCut;
  var X0 = so, X1 = so + hw, G0 = X1 + gap, G1 = G0 + gW, L0 = G1 + gap, L1 = L0 + lw;   // hinge post X0–X1, gate G0–G1, latch post L0–L1 (hinges on the left)
  var mir = function(x){ return flip ? O - x : x; };
  var R = function(x, y, w, h, cls){ var a = mir(x), b = mir(x + w); return '<rect class="' + cls + '" x="' + Math.min(a, b).toFixed(3) + '" y="' + (-(y + h)).toFixed(3) + '" width="' + Math.abs(b - a).toFixed(3) + '" height="' + h.toFixed(3) + '"/>'; };
  var g = '';
  // walls and floor
  if (side) { var wh = Math.max(gTop, pTop) + 4; g += R(-6, -1, 6, wh, 'gwall') + R(O, -1, 6, wh, 'gwall'); }
  g += '<line class="gfloor" x1="' + (-8) + '" y1="0" x2="' + (O + 8) + '" y2="0"/>';
  // infill behind the frame
  var iL = G0 + gp, iR = G1 - gp, zones = [[ib, mb - ch], [mt + ch, it]];
  if (/mesh/i.test(fill)) zones.forEach(function(z){ g += R(iL, z[0], iR - iL, z[1] - z[0], 'gmesh'); });
  if (/lexan/i.test(fill)) zones.forEach(function(z){ g += R(iL, z[0], iR - iL, z[1] - z[0], 'glex'); });
  // pickets, evenly spaced between the gate posts
  if (n > 0){ var gapP = (iR - iL - n * pk) / (n + 1); for (var i = 0; i < n; i++){ var px = iL + gapP + i * (pk + gapP); zones.forEach(function(z){ g += R(px, z[0], pk, z[1] - z[0], 'gpk'); }); } }
  // gate frame: rails top and bottom, gate posts, 6x2 with picket channel above and below
  var P = function(pts, cls){ return '<polygon class="' + cls + '" points="' + pts.map(function(q){ return mir(q[0]).toFixed(3) + ',' + (-q[1]).toFixed(3); }).join(' ') + '"/>'; };
  var gi0 = G0 + gp, gi1 = G1 - gp;
  // gate frame is square-cut: picket top rail top and bottom runs the full width with an end cap each end, the 2x2 gate posts sit between the rails
  g += R(G0, bc, gW, rh, 'gfr') + R(G0, gTop - rh, gW, rh, 'gfr') + R(G0, ib, gp, it - ib, 'gfr') + R(G1 - gp, ib, gp, it - ib, 'gfr');
  [bc, gTop - rh].forEach(function(y){ g += R(G0 - 0.3, y, 0.3, rh, 'gcap') + R(G1, y, 0.3, rh, 'gcap'); });
  g += R(iL, mb, iR - iL, mt - mb, 'gfr') + R(iL, mb - ch, iR - iL, ch, 'gch') + R(iL, mt, iR - iL, ch, 'gch');
  // astragal over the latch gap, panic bar on the 6x2
  // hinges
  // mounting posts, header, standoffs / base plates
  g += R(X0, pBot, hw, pCut, 'gpost') + R(L0, pBot, lw, pCut, 'gpost');
  var P2 = function(pts, cls){ return '<polygon class="' + cls + '" points="' + pts.map(function(q){ return mir(q[0]).toFixed(3) + ',' + (-q[1]).toFixed(3); }).join(' ') + '"/>'; };
  var tube = /tube/i.test(head), hb = tube ? pTop - fh : pTop;
  if (tube && (e.miter === 1 || e.miter === true)){
    // header and mounting posts mitred at 45° where they meet (header long point = outside of the posts)
    g += P2([[X0, pBot], [X1, pBot], [X1, hb], [X0, pTop]], 'gpost') + P2([[L1, pBot], [L0, pBot], [L0, hb], [L1, pTop]], 'gpost') + P2([[X0, pTop], [L1, pTop], [L0, hb], [X1, hb]], 'gpost');
  } else {
    g += R(X0, pBot, hw, pCut, 'gpost') + R(L0, pBot, lw, pCut, 'gpost');
    if (tube) g += R(X1, hb, L0 - X1, fh, 'gpost');
    else if (!/none/i.test(head)) g += R(X0, pTop, L1 - X0, rh, 'gpost');
  }
  // infill above the gate, between the mounting posts: a picket top rail at the bottom, picket channel under the header, pickets (and mesh / Lexan)
  var inOn = e.inOn === 1 && num('inRailBot') > gTop && hb > num('inRailBot');
  if (inOn){ var irb = num('inRailBot'), irt = irb + rh, icb = hb - ch, inN = num('inN', 0);
    if (/mesh/i.test(fill)) g += R(X1, irt, L0 - X1, icb - irt, 'gmesh');
    if (/lexan/i.test(fill)) g += R(X1, irt, L0 - X1, icb - irt, 'glex');
    if (inN > 0){ var ig = (L0 - X1 - inN * pk) / (inN + 1); for (var j = 0; j < inN; j++) g += R(X1 + ig + j * (pk + ig), irt, pk, icb - irt, 'gpk'); }
    g += R(X1, irb, L0 - X1, rh, 'gfr') + R(X1, icb, L0 - X1, ch, 'gch');
    // sleeve clips: a clip on each mounting post that slides inside the end of the infill top rail (hidden, so shown dashed), screwed to the post
    var sl = 2.5, sh2 = rh - 0.7, sy = irb + 0.35;
    g += R(X1, sy, sl, sh2, 'gclip') + R(L0 - sl, sy, sl, sh2, 'gclip');
    [[X1 + 0.9, sy + sh2 / 2], [L0 - 0.9, sy + sh2 / 2]].forEach(function(q){ g += '<circle class="gscrew" cx="' + mir(q[0]).toFixed(3) + '" cy="' + (-q[1]).toFixed(3) + '" r="0.32"/>'; });
  }
  // gussets (none on the gate itself): a 3x3 triangle, 45° cut, on the face of each header-to-post mitre, centred on the corner
  // centred on the corner: the triangle's centre sits on the middle of the mitre line
  if (tube && (e.miter === 1 || e.miter === true)){ var gs = 3, my = (pTop + hb) / 2, ax = (X0 + X1) / 2 - gs / 3, bx = (L0 + L1) / 2 + gs / 3, ay = my + gs / 3;
    g += P2([[ax, ay], [ax + gs, ay], [ax, ay - gs]], 'ggus') + P2([[bx, ay], [bx - gs, ay], [bx, ay - gs]], 'ggus'); }
  // seen from the outside, these sit on top: hinges (three, middle one centred) with a leaf on the mounting post and a leaf on the gate post,
  // and the 4 in. astragal on the latch side of the gate, lapping over the gap onto the latch post
  [bc + 8, (bc + gTop) / 2 - 2, gTop - 12].forEach(function(y){ g += R(X0 + 0.25, y, hw - 0.25, 4, 'ghinge') + R(G0, y, Math.min(gp, 1.6), 4, 'ghinge') + R(X1 - 0.1, y - 0.3, gap + 0.2, 4.6, 'gknuckle'); });
  var ast = num('stile', it - ib) - 2, aw = 4, ax = Math.min(G1 - gp, L0 + Math.min(lw, 2) - aw); g += R(ax, ib + 1, aw, Math.max(1, ast), 'gast');
  if (side && so > 0) [[0, so], [L1, so]].forEach(function(s2){ g += R(s2[0], pBot + 1, s2[1], 5, 'gstand'); });
  if (!side){ g += R(X0 - 1, 0, hw + 2, 0.4, 'gplate') + R(L0 - 1, 0, lw + 2, 0.4, 'gplate'); }
  // dimensions
  var D = '', fmt = function(v){ return gateIn(v) + '″'; };
  var hdim = function(x1, x2, y, lab, cls){ var a = Math.min(mir(x1), mir(x2)), b = Math.max(mir(x1), mir(x2)); return '<g class="gdim ' + (cls || '') + '"><line x1="' + a.toFixed(2) + '" y1="' + (-y) + '" x2="' + b.toFixed(2) + '" y2="' + (-y) + '"/><line class="t" x1="' + a.toFixed(2) + '" y1="' + (-y - 1.2) + '" x2="' + a.toFixed(2) + '" y2="' + (-y + 1.2) + '"/><line class="t" x1="' + b.toFixed(2) + '" y1="' + (-y - 1.2) + '" x2="' + b.toFixed(2) + '" y2="' + (-y + 1.2) + '"/><text x="' + ((a + b) / 2).toFixed(2) + '" y="' + (-y - 1.1) + '">' + esc(lab) + '</text></g>'; };
  var vdim = function(x, y1, y2, lab){ var xx = mir(x), right = xx > O / 2, lx = xx + (right ? 3.4 : -1.2); return '<g class="gdim"><line x1="' + xx.toFixed(2) + '" y1="' + (-y1) + '" x2="' + xx.toFixed(2) + '" y2="' + (-y2) + '"/><line class="t" x1="' + (xx - 1.2) + '" y1="' + (-y1) + '" x2="' + (xx + 1.2) + '" y2="' + (-y1) + '"/><line class="t" x1="' + (xx - 1.2) + '" y1="' + (-y2) + '" x2="' + (xx + 1.2) + '" y2="' + (-y2) + '"/><text class="v" transform="translate(' + lx.toFixed(2) + ',' + (-(y1 + y2) / 2).toFixed(2) + ') rotate(-90)">' + esc(lab) + '</text></g>'; };
  var top = Math.max(pTop + (/tube/i.test(head) || /none/i.test(head) ? 0 : rh), gTop);
  D += hdim(-0.001, O, top + 10, 'Opening ' + fmt(O)) + hdim(X1, L0, top + 5, 'Between posts ' + fmt(W)) + hdim(G0, G1, -5, 'Gate ' + fmt(gW), 'blue');
  D += vdim(-9, bc, gTop, 'Gate height ' + fmt(gH)) + vdim(-9, 0, bc, fmt(bc)) + vdim(-16, 0, pc, 'Panic centre ' + fmt(pc)) + vdim(O + 10, pBot, pTop, 'Posts ' + fmt(pCut)) + (inOn ? vdim(O + 16, 0, pTop, 'Overall ' + fmt(pTop)) : '');
  // labels
  var lab = function(x, y, t, anchor){ return '<text class="glab" x="' + mir(x).toFixed(2) + '" y="' + (-y).toFixed(2) + '" text-anchor="' + (anchor || 'middle') + '">' + esc(t) + '</text>'; };
  var L = lab((G0 + G1) / 2, (mb + mt) / 2 - 0.7, '6x2') + lab(mir(X0) < mir(L0) ? X0 + hw / 2 : X0 + hw / 2, top + 1.5, 'Hinge') + lab(L0 + lw / 2, top + 1.5, 'Latch');
  // clearance between the top of the gate and the underside of the header (should be 2″)
  // (with infill above, the clearance is to the infill's bottom rail)
  if (!/none/i.test(head) || inOn){ var clr = Math.round(((inOn ? num('inRailBot') : hb) - gTop) * 16) / 16;
    L += '<text class="gclr' + (clr < 1.95 ? ' bad' : '') + '" x="' + mir((G0 + G1) / 2).toFixed(2) + '" y="' + (-(top + 1.6)).toFixed(2) + '" text-anchor="middle">' + (inOn ? 'Clearance under the infill ' : 'Header clearance ') + esc(gateIn(clr)) + '″</text>';
  }
  if (inOn) L += '<text class="gnote" x="' + mir(X1 + 3.2).toFixed(2) + '" y="' + (-(num('inRailBot') - 1.2)).toFixed(2) + '" text-anchor="' + (flip ? 'end' : 'start') + '">Sleeve clips both ends</text>';
  var vx0 = -21, vx1 = O + 21, vy0 = -(top + 16), vy1 = 10;
  return '<svg class="gatesvg gateart" viewBox="' + vx0 + ' ' + vy0 + ' ' + (vx1 - vx0) + ' ' + (vy1 - vy0) + '" role="img" aria-label="Gate drawing">' +
    '<defs><pattern id="gmeshp" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H1.6M0 0V1.6" stroke="#8A96A0" stroke-width="0.18" fill="none"/></pattern>' +
    '<pattern id="gwallp" width="2.4" height="2.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.4" height="2.4" fill="#EFE9DF"/><path d="M0 0V2.4" stroke="#B9AE9C" stroke-width="0.5"/></pattern></defs>' +
    g + D + L + '</svg>';
}
function gateDrawHtml(item){
  return '<div class="gates">' + item.gates.map(function(g){
    return '<section class="gatecard"><h3>' + esc(g.name) + (g.e ? ' <small>seen from the outside</small>' : '') + '</h3><div class="gatebody">' + (g.e && gateArt(g.e, g.f) ? '<div class="gatefig">' + gateArt(g.e, g.f) + '</div>' : g.chart ? '<div class="gatefig">' + gateSvg(g.chart) + '</div>' : '<div class="gatefig gatenone">No drawing in the sheet for this gate</div>') +
      '<dl class="gatef">' + g.f.map(function(x){ return '<dt>' + esc(x[0]) + (g.e && /^hinges on/i.test(x[0]) && !/outside/i.test(x[0]) ? ' <small>(from the secure side)</small>' : '') + '</dt><dd>' + measure(gateNum(x[1], x[0])) + '</dd>'; }).join('') + '</dl></div></section>';
  }).join('') + '</div>';
}
// GATE CUTS: a clean list per gate (Part, with the material and notes under it · Qty · Cut · ✓), same tick keys as the sheet's ✓ column
// Gate cuts split into tabs: posts & header, the gate, the infill above it. Every tab is the same GATE CUTS sheet showing its own rows.
var GATE_TABS = [['posts', 'Posts & header'], ['gate', 'Gate'], ['infill', 'Infill']];
function gateTabOf(L, r){
  var hdr = L.hdr, col = function(re){ return L.cols.filter(function(c){ return re.test(L.txt(hdr, c).trim()); })[0]; }, cP = col(/^part$/i);
  var pt = cP ? L.txt(r, cP).trim() : '';
  if (/infill|sleeve clip/i.test(pt)) return 'infill';
  if (/mounting post|mounting plate|standoff|base plate|^header/i.test(pt)) return 'posts';
  return 'gate';
}
function gateRowOk(item, r){ return !item.gtab || gateTabOf(item.L, +r) === item.gtab; }
function gateCutsHtml(item, done){
  var L = item.L, pre = item.sh.name + '|', hdr = L.hdr; if (hdr == null) return null;
  var col = function(re){ return L.cols.filter(function(c){ return re.test(L.txt(hdr, c).trim()); })[0]; };
  var cG = col(/^gate$/i), cP = col(/^part$/i), cM = col(/^material$/i), cQ = col(/^qty$/i), cC = col(/^cut$/i), cN = col(/^notes?$/i), cK = col(/^✓$/);
  if (!cP || !cK) return null;
  var sums = {}; L.rows.filter(function(r){ return r < hdr; }).forEach(function(r){ var t = L.txt(r, L.cols[0]).trim(), m = /^([^:]{1,40}):\s*(.+)$/.exec(t); if (m) sums[m[1].trim()] = m[2]; });
  var head = L.rows.filter(function(r){ return r < hdr; }).map(function(r){ return L.txt(r, L.cols[0]).trim(); }).filter(function(t){ return t && !/^[^:]{1,40}:/.test(t); });
  var groups = [], g = null;
  L.rows.filter(function(r){ return r > hdr && L.chk[r + ':' + cK] && gateRowOk(item, r); }).forEach(function(r){ var gn = cG ? L.txt(r, cG).trim() : ''; if (!g || g.n !== gn){ g = { n: gn, rows: [] }; groups.push(g); } g.rows.push(r); });
  var h = '<div class="gatehead">' + head.map(function(t, i){ return i ? '<span>' + esc(t) + '</span>' : '<b>' + esc(t) + '</b>'; }).join('') + '</div>';
  // parts sorted into what gets built together
  var CATS = [['Mounting posts & header', /mounting post|mounting plate|standoff|base plate|header/i], ['Infill above the gate', /^(mesh|lexan)?,?\s*infill|infill (bottom rail|picket|rail)|sleeve clip|infill picket channel/i], ['Gate frame', /rail|end cap|gate post|astragal/i], ['6x2 & picket channel', /6x2|picket channel/i], ['Pickets', /picket/i], ['Lexan / mesh', /mesh|lexan|sheet/i]];
  var catOf = function(r){ var pt = L.txt(r, cP).trim(), t = pt + ' ' + (cM ? L.txt(r, cM) : ''); if (/infill|sleeve clip/i.test(pt)) return 1; for (var i = 0; i < CATS.length; i++) if (i !== 1 && CATS[i][1].test(t)) return i; return CATS.length; };
  groups.forEach(function(gr){
    var dn = gr.rows.filter(function(r){ return done[pre + 'c' + r + ':' + cK]; }).length;
    var byCat = {}; gr.rows.forEach(function(r){ var k = catOf(r); (byCat[k] = byCat[k] || []).push(r); });
    gr.cats = Object.keys(byCat).map(Number).sort(function(a, b){ return a - b; }).map(function(k){ return { t: k < CATS.length ? CATS[k][0] : 'Other', rows: byCat[k] }; });
    h += '<div class="gategrp"><div class="gatettl"><b>' + esc(gr.n || 'Gate') + '</b><span>' + dn + ' of ' + gr.rows.length + '</span></div>' + (sums[gr.n] ? '<p class="gatesum">' + measure(sums[gr.n]) + '</p>' : '') +
      '<table class="sheet gatecut"><thead><tr><th class="gp">Part</th><th>Qty</th><th>Cut</th><th>✓</th></tr></thead><tbody>' +
      gr.cats.map(function(ca){ var cd = ca.rows.filter(function(r){ return done[pre + 'c' + r + ':' + cK]; }).length;
        return '<tr class="gcat' + (cd === ca.rows.length ? ' full' : '') + '"><td colspan="4"><b>' + esc(ca.t) + '</b><span>' + cd + ' of ' + ca.rows.length + '</span></td></tr>' + ca.rows.map(function(r, i){ var key = pre + 'c' + r + ':' + cK, on = !!done[key], nt = cN ? L.txt(r, cN).trim() : '', mt = cM ? L.txt(r, cM).trim() : '';
        return '<tr class="gr' + (i % 2 ? ' z' : '') + '"><td class="gp"><b>' + measure(L.txt(r, cP)) + '</b>' + (mt ? '<span class="gm">' + measure(mt) + '</span>' : '') + (nt ? '<span class="gn">' + measure(nt) + '</span>' : '') + '</td>' +
          '<td class="gq">' + esc(cQ ? L.txt(r, cQ) : '') + '</td><td class="gc">' + measure(cC ? L.txt(r, cC) : '') + '</td>' +
          '<td class="chk' + (on ? ' on' : '') + (WELD ? ' ro' : '') + '" data-key="' + esc(key) + '"><span class="box" role="checkbox" aria-checked="' + on + '" aria-label="Cut">✓</span></td></tr>'; }).join(''); }).join('') +
      '</tbody></table></div>';
  });
  return h;
}

function shopSheets(book){
  if (book.sheets.some(function(x){ return x.name === 'Cut Sheet'; }) && book.sheets.some(function(x){ return /^post sheet$/i.test(x.name); })){
    var cs0 = book.sheets.filter(function(x){ return x.name === 'Cut Sheet'; })[0];
    return parseSheet(book, cs0).then(function(sd){ return /^mech screen/i.test(String(cellVal(sd, 1, 1) || '')) ? mechSheets(book) : shopSheets2(book); });
  }
  return shopSheets2(book).then(function(list){
    // security gates: a Drawings tab from the template's GATE DRAWINGS sheet (its Excel charts), after the Gate cuts tab
    if (list.some(function(it){ return it.sh.name === 'GATE CUTS'; })) return gateDrawItem(book).then(function(gd){
      var out = []; list.forEach(function(it){ if (it.sh.name !== 'GATE CUTS') return out.push(it);
        // which tabs have parts: read the Part column straight from the sheet (rows under the Part heading)
        var sd = it.sd, have = {}, pc = 0, hr = 0;
        for (var r = 1; r <= sd.maxR && !pc; r++) for (var c = 1; c <= sd.maxC; c++) if (/^part$/i.test(String(cellVal(sd, r, c) || '').trim())){ pc = c; hr = r; break; }
        for (var r2 = hr + 1; pc && r2 <= sd.maxR; r2++){ var pt = String(cellVal(sd, r2, pc) || '').trim(); if (!pt) continue;
          have[/infill|sleeve clip/i.test(pt) ? 'infill' : /mounting post|mounting plate|standoff|base plate|^header/i.test(pt) ? 'posts' : 'gate'] = 1; }
        if (!pc) return out.push(it);
        GATE_TABS.forEach(function(t){ if (have[t[0]]) out.push(Object.assign({}, it, { gtab: t[0], label: t[1] })); }); });
      if (gd) out.push(gd); return out; });
    // fence cut sheets (the fence template has no post sheet): build a Posts tab from the cut sheet's Left / Right post columns
    var cs = list.filter(function(it){ return it.sh.name === 'CUT SHEET'; })[0];
    if (!cs || list.some(function(it){ return it.label === 'Posts'; }) || !/fence/i.test(String(cellVal(cs.sd, 1, 1) || ''))) return list;
    var fp = fencePostTab(cs.sd); if (fp) list.splice(list.indexOf(cs), 0, fp);
    return list;
  });
}
// ---- Fence Posts tab: 1 · Post cutting (by height), 2 · Posts (type, height, blocks each side from the post top, step) ----
function fencePostTab(C){
  var v = function(r, c){ var x = cellVal(C, r, c); return x == null ? '' : x; }, tv = function(r, c){ return String(v(r, c)).trim(); };
  var len = function(x){ return x === '' || x == null ? '' : typeof x === 'number' ? fmt16(x) : String(x).trim(); };
  var H = null, col = {}, r, c;
  for (r = 1; r <= 30 && H == null; r++) for (c = 1; c <= 20; c++) if (/^unit$/i.test(tv(r, c))){ H = r; break; }
  if (H == null) return null;
  for (c = 1; c <= 20; c++){ var h = tv(H, c).toLowerCase(); if (h) col[h] = c; }
  var cL = col['left post'], cR = col['right post'], cRh = col['r post ht'], cLh = col['l post ht'];
  if (!cL || !cR || !cRh) return null;
  var lab = function(re){ for (var q = 1; q < H; q++) for (var k = 1; k <= 20; k++) if (re.test(tv(q, k))) return v(q, k + 1) !== '' ? v(q, k + 1) : v(q, k + 2); return ''; };
  var units = []; for (r = H + 1; r <= (C.maxR || 300); r++){ if (tv(r, 1) === '' || isNaN(+v(r, 1)) && !/\d/.test(tv(r, 1))) { if (units.length && tv(r, 1) === '') break; continue; }
    units.push({ u: tv(r, 1), L: tv(r, cL), R: tv(r, cR), Lh: cLh ? v(r, cLh) : '', Rh: v(r, cRh), step: col.step ? tv(r, col.step) : '', top: col['post top to ch top'] ? v(r, col['post top to ch top']) : '', bot: col['post top to bottom ch'] ? v(r, col['post top to bottom ch']) : '' }); }
  if (!units.length) return null;
  var open = function(t){ return !t || /^open$/i.test(t); };
  // dn: how far this side's blocks sit below the post's standard blocks (a transition post's low side)
  var blk = function(u, dn){ return u ? [u.top, u.bot].filter(function(x){ return x !== ''; }).map(function(x){ return len(typeof x === 'number' ? x + (dn || 0) : x); }).join(' · ') : ''; };
  // a transition post: "9 High" means the fence steps up 9 to the right, so the right side keeps the standard blocks and the left side drops 9; "9 Low" the other way round
  var stepOf = function(t){ var m = /^\s*(\d+(?:\.\d+)?(?:\s+\d+\s*\/\s*\d+)?)\s*"?\s*(high|up|low|down)\b/i.exec(t || ''); return m ? { n: cpNum(m[1].replace(/\s*\/\s*/, '/')), up: /high|up/i.test(m[2]) } : null; };
  var posts = [];
  units.forEach(function(u, i){
    if (!open(u.L) && (i === 0 || !open(units[i - 1].R) === false || true) && (i === 0 || open(units[i - 1].R))) posts.push({ type: u.L, h: u.Lh, left: null, right: u, step: '' });
    if (!open(u.R)) posts.push({ type: u.R, h: u.Rh, left: u, right: units[i + 1] && open(units[i + 1].L) ? units[i + 1] : null, step: u.step });
  });
  if (!posts.length) return null;
  var f = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 7 }, R = 0, YEL = 'background:#FFF2CC;';
  var row = function(){ return ++R; }, put = function(c, val, o){ f.cells[R + ':' + c] = Object.assign({ v: val }, o || {}); };
  var info = function(k, val, cls){ if (String(val).trim() === '') return; R++; var z = R % 2 ? '' : YEL; f.cells[R + ':1'] = { v: k, c: 1, css: z, cls: cls }; f.cells[R + ':2'] = { v: String(val), c: 1, b: 1, css: z, cls: cls ? cls.replace('hilab', 'hival') : '' }; f.merges.push({ r1: R, r2: R, c1: 2, c2: 4 }); };
  row(); put(1, 'FENCE · POSTS', { b: 1 });
  info('Job', lab(/^job:?$/i)); info('Colour', lab(/^colou?r:?$/i)); info('Mount', lab(/^mount:?$/i));
  info('Post', lab(/^post wall:?$/i), 'hilab'); info('Std post height', len(lab(/^std post ht:?$/i)), 'hilab'); info('Post top to rails', lab(/^post top to rails:?$/i), 'hilab');
  info('Posts', posts.length);
  // 1 · cutting, grouped by height
  var byH = {}; posts.forEach(function(p, i){ var k = len(p.h); (byH[k] = byH[k] || []).push(i + 1); });
  row(); row(); put(1, '1 · Post cutting'); row();
  ['Post height', '✓', 'Qty', 'Posts'].forEach(function(t, i){ put(i + 1, t, { c: 1 }); });
  Object.keys(byH).sort(function(a, b){ return cpNum(b) - cpNum(a); }).forEach(function(k, i){ row(); var z = i % 2 ? YEL : 'background:#fff;', o = { c: 1, b: 1, css: z };
    put(1, k, o); put(2, '', { css: z }); put(3, byH[k].length, o); put(4, byH[k].map(function(n){ return 'P' + n; }).join(', '), { c: 1, css: z }); f.merges.push({ r1: R, r2: R, c1: 4, c2: 7 }); });
  // 2 · every post: type, height, blocks on each side (post top to channel top · to bottom channel), step
  row(); row(); put(1, '2 · Posts'); row();
  ['Post', 'Type', 'Height', '✓', 'Left side blocks', 'Right side blocks', 'Step'].forEach(function(t, i){ put(i + 1, t, { c: 1, cls: 'hwrap' }); });
  posts.forEach(function(p, i){ row(); var z = i % 2 ? YEL : 'background:#fff;', o = { c: 1, b: 1, css: z };
    put(1, 'P' + (i + 1), o); put(2, p.type, o); put(3, len(p.h), o); put(4, '', { css: z }); var st = /^tran/i.test(p.type) ? stepOf(p.step) : null;
    put(5, blk(p.left, st && st.up ? st.n : 0) || '—', o); put(6, blk(p.right, st && !st.up ? st.n : 0) || '—', o); put(7, p.step || '', o); });
  row(); put(1, 'Blocks are measured down from the top of the post: to the top channel · to the bottom channel. Left / right as seen standing on the deck side.', { cls: 'hwrap' }); f.merges.push({ r1: R, r2: R, c1: 1, c2: 7 });
  f.maxR = R;
  return { sh: { name: 'FENCE POSTS', state: 'visible', pa: '' }, sd: f, label: 'Posts' };
}
// the 2x2 cafe rail template (INPUT · CUT SHEET · OPENINGS · SUMMARY) has no Cover or Post Sheet tab: build both, so it reads like a regular job
// Cover: the job info and the SUMMARY totals (view only) · Posts: every post length, how many and which rails, one ✓ per length
// pickets only need cutting when the block isn't the standard 38 5/16 (standard jobs use pre-cut 39 1/8 stock, counted on the Cover):
// a Pickets tab with each rail's picket count from the ENGINE tab and the cut length = block height + 13/16, one box per rail (Matt, 18 Dec)
var PK_STD = 38.3125, PK_ADD = 13 / 16;
// the Pickets tab: each rail's count and cut length, and one box on the total line that ticks (or unticks) every rail (Matt, 18 Dec)
function pkTabHtml(item, done){
  var sd = item.sd, keys = Object.keys(item.L.chk).map(function(k){ return { r: +k.split(':')[0], key: 'PICKETS|c' + k }; }).sort(function(a, b){ return a.r - b.r; });
  var cv = function(r, c){ var x = sd.cells[r + ':' + c]; return x ? x.v : ''; }, all = keys.length && keys.every(function(x){ return done[x.key]; });
  var h = '<table class="sheet asmtab pktab"><tr class="hdr"><td class="c b">Rail</td><td class="c b">Pickets</td><td class="c b">Cut length</td><td class="c b">Cut</td></tr>';
  keys.forEach(function(x, i){ var on = !!done[x.key]; h += '<tr' + (i % 2 ? ' class="alt"' : '') + '><td class="c b asmtag">' + esc(cv(x.r, 1)) + '</td><td class="c b">' + esc(cv(x.r, 2)) + '</td><td class="c b">' + measure(cv(x.r, 3)) + '</td><td class="chk' + (on ? ' on' : '') + '" data-key="' + esc(x.key) + '"><span class="box" role="checkbox" aria-checked="' + on + '" aria-label="Cut">✓</span></td></tr>'; });
  var tot = keys.reduce(function(a, x){ return a + (+cv(x.r, 2) || 0); }, 0), ln = keys.length ? cv(keys[0].r, 3) : '';
  h += '<tr class="pktot"><td class="c b" colspan="3">Total <b>' + tot + '</b> pickets @ ' + measure(ln) + '<small>block ' + esc(item.pkBlock || '') + ' + 13/16</small></td><td class="chk' + (all ? ' on' : '') + '" data-act="pkall"><span class="box" role="checkbox" aria-checked="' + !!all + '" aria-label="All pickets cut">✓</span></td></tr>';
  return h + '</table>';
}
function picketTab(book, list){
  var inSh = book.sheets.filter(function(s){ return s.name === 'INPUT'; })[0], enSh = book.sheets.filter(function(s){ return s.name === 'ENGINE'; })[0];
  if (!inSh || !enSh || !list.some(function(x){ return x.sh.name === 'CUT SHEET'; })) return list;
  // T-Top rail has no pickets to cut (Matt, 22 Dec): the cut sheet's header says Top rail · T-Top
  var cs = list.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0], tTop = false;
  if (cs && cs.sd) for (var tr = 1; tr <= 10 && !tTop; tr++) for (var tc = 1; tc <= 14; tc++){ if (!/^top rail$/i.test(String(cellVal(cs.sd, tr, tc) || '').trim())) continue;
    for (var tc2 = tc + 1; tc2 <= tc + 4; tc2++){ var tv = String(cellVal(cs.sd, tr, tc2) || '').trim(); if (tv){ tTop = /^t[\s-]*top\b/i.test(tv); break; } } break; }
  if (tTop) return list;
  return Promise.all([parseSheet(book, inSh), parseSheet(book, enSh)]).then(function(ps){
    var ins = ps[0], en = ps[1], v = function(sd, r, c){ var x = cellVal(sd, r, c); return x == null ? '' : x; }, blk = null;
    for (var r = 1; r <= 30 && blk == null; r++) if (/^block height/i.test(String(v(ins, r, 1)).trim())){ var ov = cpNum(v(ins, r, 4)); blk = ov > 0 ? ov : cpNum(v(ins, r, 2)); }
    if (!(blk > 0) || Math.abs(blk - PK_STD) < 1 / 64) return list;
    var hr = 0, pc = 0; for (var r2 = 1; r2 <= 6 && !pc; r2++) for (var c = 1; c <= (en.maxC || 80); c++) if (String(v(en, r2, c)).trim() === 'pickets_n'){ hr = r2; pc = c; break; }
    if (!pc) return list;
    var rows = []; for (var r3 = hr + 1; r3 <= (en.maxR || 150); r3++){ var tag = String(v(en, r3, 1)).trim(), n = +v(en, r3, pc) || 0; if (tag && n > 0) rows.push([tag, n]); }
    if (!rows.length) return list;
    var len = blk + PK_ADD, pf = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 4 }, put = function(r4, c4, x){ pf.cells[r4 + ':' + c4] = { v: x }; };
    ['Rail tag', 'Pickets', 'Cut length', '✓'].forEach(function(t, i){ put(1, i + 1, t); });
    rows.forEach(function(x, i){ put(i + 2, 1, x[0]); put(i + 2, 2, String(x[1])); put(i + 2, 3, fmt16(len)); });
    pf.maxR = rows.length + 1;
    var i0 = -1; list.forEach(function(x, k){ if (x.sh.name === 'CUT SHEET') i0 = k; });
    list.splice(i0 + 1, 0, { sh: { name: 'PICKETS', state: 'visible', pa: '' }, sd: pf, label: 'Pickets', virt: 1, pickets: 1, pkBlock: fmt16(blk) });
    return list;
  });
}
function cafeTabs(book, list){
  var cut = list.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0], inSh = book.sheets.filter(function(s){ return s.name === 'INPUT'; })[0];
  if (!cut || !inSh || !book.sheets.some(function(s){ return s.name === 'OPENINGS'; }) || list.some(function(x){ return /^(COVER|POST SHEET)$/.test(x.sh.name); })) return list;
  var sumSh = book.sheets.filter(function(s){ return s.name === 'SUMMARY'; })[0];
  return Promise.all([parseSheet(book, inSh), sumSh ? parseSheet(book, sumSh) : null]).then(function(ps){
    var ins = ps[0], sum = ps[1], v = function(sd, r, c){ var x = cellVal(sd, r, c); return x == null ? '' : x; };
    var num = function(x){ return typeof x === 'number' ? fmt16(x) : String(x); };
    // ---- Posts
    var hdr = 0; for (var r = 1; r <= 40; r++) if (/^rail #$/i.test(String(v(ins, r, 1)).trim())){ hdr = r; break; }
    if (!hdr) return list;
    var col = {}; for (var c = 1; c <= (ins.maxC || 30); c++){ var h = String(v(ins, hdr, c)).trim().toLowerCase(); if (h) col[h] = c; }
    var stdH = null; for (var r2 = 1; r2 < hdr; r2++) for (var c2 = 1; c2 <= 12; c2++) if (/^post height/i.test(String(v(ins, r2, c2)))) stdH = +v(ins, r2, c2 + 1);
    var rows = [], add = function(type, len, n, tag){ if (!(+len > 0) || !n) return; var key = type + '|' + (+len), x = rows.filter(function(q){ return q.key === key; })[0];
      if (!x){ x = { key: key, type: type, len: +len, qty: 0, tags: [] }; rows.push(x); } x.qty += n; if (x.tags.indexOf(tag) < 0) x.tags.push(tag); };
    for (var r3 = hdr + 1; r3 <= (ins.maxR || 120); r3++){
      var tag = String(v(ins, r3, 1)).trim(); if (!tag || !(+v(ins, r3, col['length (in)'] || 6) > 0)) continue;
      var lt = String(v(ins, r3, col['l post'])).trim(), rt = String(v(ins, r3, col['r post'])).trim();
      if (lt) add(lt, v(ins, r3, col['l post ht']), 1, tag);
      add('Mid', stdH, +v(ins, r3, col['mid posts']) || 0, tag);
      if (rt) add(rt, v(ins, r3, col['r post ht']), 1, tag);
    }
    var order = ['End', 'Cor', 'InCor', 'Mid']; rows.sort(function(a, b){ var i = order.indexOf(a.type), j = order.indexOf(b.type); return (i < 0 ? 9 : i) - (j < 0 ? 9 : j) || b.len - a.len; });
    var names = { End: 'End post', Mid: 'Mid post (and CJ post)', Cor: 'Corner post', InCor: 'Inside corner post' }, seen = {};
    var pf = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 5 }, put = function(sd, r, c, x){ sd.cells[r + ':' + c] = { v: x }; };
    ['Post', 'Qty', 'Length', '✓', 'For rails'].forEach(function(t, i){ put(pf, 1, i + 1, t); });
    rows.forEach(function(x, i){ put(pf, i + 2, 1, names[x.type] || x.type); put(pf, i + 2, 2, String(x.qty)); put(pf, i + 2, 3, fmt16(x.len)); put(pf, i + 2, 5, x.tags.join(', ')); });
    pf.maxR = rows.length + 1;
    var tot = rows.reduce(function(a, x){ return a + x.qty; }, 0);
    if (rows.length){ put(pf, rows.length + 2, 1, 'Total = ' + tot + ' posts'); pf.maxR++; }
    // ---- Cover
    var cf = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 2 }, R = 0, line = function(a, b){ R++; put(cf, R, 1, a); put(cf, R, 2, b); };
    line('COVER', '');
    for (var r4 = 2; r4 <= 7; r4++) [1, 6].forEach(function(c){ var k = String(v(cut.sd, r4, c)).trim(), val = v(cut.sd, r4, c === 1 ? 4 : 8); if (k && val !== '' && !seen[k.toLowerCase()]){ seen[k.toLowerCase()] = 1; line(k, num(val)); } });
    var po = String(v(ins, 6, 2)).trim(); if (po) line('P.O. #', po);
    if (sum){ line('', ''); for (var r5 = 3; r5 <= (sum.maxR || 30); r5++){ var k2 = String(v(sum, r5, 1)).trim(), val2 = v(sum, r5, 3); if (k2 && val2 !== '' && !/^(post height|tube heights|rails flagged|posts by type)$/i.test(k2) && !(val2 === 0 && /cor$/i.test(k2))) line(/^(end|mid|cor|incor)$/i.test(k2) ? ({ End: 'End posts', Mid: 'Mid posts (and CJ posts)', Cor: 'Corner posts', InCor: 'Inside corner posts' })[k2] || k2 : k2, /\bft\b/.test(k2) && typeof val2 === 'number' ? (Math.round(val2 * 10) / 10) + ' ft' : num(val2)); } }
    cf.maxR = R;
    var cover = { sh: { name: 'CAFE COVER', state: 'visible', pa: '' }, sd: cf, label: 'Cover', view: 1, virt: 1 };
    var posts = { sh: { name: 'CAFE POSTS', state: 'visible', pa: '' }, sd: pf, label: 'Posts', virt: 1 };
    var i0 = list.indexOf(cut); list.splice(i0, 0, cover, posts);
    return list;
  });
}
function shopSheets2(book){
  var list = [];
  // privacy screens: read each screen rail's post profile first, so the custom posts know which end posts are 3x2
  var scrSh = book.sheets.filter(function(s){ return s.name === 'SCREENS'; })[0];
  return (scrSh ? parseSheet(book, scrSh) : Promise.resolve(null)).then(function(ssd){ var rs0 = ssd ? railScreens(ssd) : null; SCR_PROF = (rs0 && rs0.prof) || {};
  return Promise.all(SHOP.map(function(d){
    var sh = book.sheets.filter(function(s){ return s.name === d.n; })[0] || (d.n === 'COVER' ? book.sheets.filter(function(s){ return /^cover$/i.test(s.name); })[0] : null); if (!sh) return null;   // screens jobs name it Cover
    return parseSheet(book, sh).then(function(sd){ if (d.always || (d.has && d.has(sd)) || (sh.state === 'visible' && !(d.has === screenUnits))) return { sh: sh, sd: sd, label: d.label, view: d.view }; return null; });
  })); }).then(function(a){
    list = a.filter(Boolean).map(function(it){ var fp = it.sh.name === 'POST SHEET' ? fencePosts(book, it) : null; return fp ? Object.assign({}, it, { sd: fp, sh: Object.assign({}, it.sh, { pa: '' }), fence: 1 }) : it; });
    var cpi = list.map(function(x){ return x.sh.name; }).indexOf('CUSTOM POST CUT');
    if (cpi >= 0){ var ctx = list.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0], cf = customFake(list[cpi].sd, ctx && /fascia/i.test(String(sheetInfo(ctx.sd, /^mount$/i)))); if (cf) list[cpi] = Object.assign({}, list[cpi], { sd: cf, sh: Object.assign({}, list[cpi].sh, { pa: '' }), cpFake: 1 }); else list.splice(cpi, 1); }   // no custom posts: no tab
    var sp = screenPosts(list); if (sp) list.push(sp);
    // any other tab that's been un-hidden for this job and has a print area
    var extra = book.sheets.filter(function(s){ return s.state === 'visible' && s.pa && !SKIP.test(s.name) && !SHOP.some(function(d){ return d.n === s.name || (d.n === 'COVER' && /^cover$/i.test(s.name)); }); });
    return Promise.all(extra.map(function(sh){ return parseSheet(book, sh).then(function(sd){
      // SCREENS (privacy screens on a railing job): rebuilt as a clean cut list with tick boxes, and those rails come off the Cuts tab
      if (sh.name === 'SCREENS'){ var rs = railScreens(sd); if (rs){ var ct = list.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (ct){ ct.scrTags = rs.tags; ct.scrDD = rs.dd; ct.scrPH = rs.ph; } return { sh: Object.assign({}, sh, { pa: '' }), sd: rs.fake, label: 'Screens', railScr: 1 }; } return null; }   // no screen rails: no tab
      return { sh: sh, sd: sd, label: sh.name.charAt(0) + sh.name.slice(1).toLowerCase() };
    }); })).then(function(b){ return Promise.resolve(cafeTabs(book, list.concat(b.filter(Boolean)))).then(function(l2){ return picketTab(book, l2); }); });
  });
}

// Screens on a railing cut sheet (top, inside or fascia mount): the info says "Secondary channels: 1 @ Double", meaning every glass
// channel also gets a double channel the same length. The sheet has one Channels column, so add a Double channels column with its
// own tick box right after it (it counts toward Cutting complete like the channel box).
// railing cut sheet: Left / Right sit right after the top rail (and its ✓), and every column gets a black line.
// The info rows above the header keep the sheet's own column order (L.colsTop) so their merged cells still line up.
function railOrder(L){
  var hd = function(c){ return L.txt(L.hdr, c).trim(); };
  var tr = L.cols.filter(function(c){ return /^top rail/i.test(hd(c)); })[0];
  var lr = L.cols.filter(function(c){ return /^(left|right)$/i.test(hd(c)); });
  if (tr != null && lr.length){
    L.colsTop = L.cols.slice();
    var nx = L.cols[L.cols.indexOf(tr) + 1], at = nx != null && Object.keys(L.chk).some(function(k){ return +k.split(':')[1] === nx; }) ? nx : tr;
    L.cols = L.cols.filter(function(c){ return lr.indexOf(c) < 0; });
    L.cols.splice.apply(L.cols, [L.cols.indexOf(at) + 1, 0].concat(lr));
  }
  L.div = L.div || {}; L.cols.forEach(function(c, i){ if (i) L.div[c] = 1; });
}
function dblify(L, sd){
  // "Secondary channels: 1 @ Double" / "1 @ Relief" (or both): each kind gets its own column and ✓ box after the glass channel
  var kinds = [];
  for (var r = 1; r < L.hdr; r++) for (var c = 1; c <= 8; c++){
    if (!/^secondary channels?$/i.test(String(cellVal(sd, r, c) == null ? '' : cellVal(sd, r, c)).trim())) continue;
    // any "N @ kind": Double, Relief, or a channel size like 5/8 (a second channel under the first, read as relief)
    for (var c2 = c + 1; c2 <= c + 6; c2++){ var t2 = String(cellVal(sd, r, c2) == null ? '' : cellVal(sd, r, c2)), re = /(\d+)\s*@\s*([A-Za-z]+|\d+\s*\/\s*\d+(?:\s*[A-Za-z]+)?)/g, m;
      while ((m = re.exec(t2))) { var nm0 = m[2].trim().toLowerCase(); if (!kinds.some(function(k){ return k.name === nm0; })) kinds.push({ k: +m[1], name: nm0 }); } }
  }
  if (!kinds.length) return;
  var chC = L.cols.filter(function(c){ return /^channels?\b/i.test(L.txt(L.hdr, c)); })[0]; if (chC == null) return;
  var tick = L.cols[L.cols.indexOf(chC) + 1], hasTick = tick != null && L.chk && Object.keys(L.chk).some(function(key){ return +key.split(':')[1] === tick; });
  var after = hasTick ? tick : chC, hc = sd.cells[L.hdr + ':' + chC] || {};
  // the main channel reads Glass channels only on glass jobs (the info block's Channel says glass)
  var glass = false; for (var r3 = 1; r3 < L.hdr; r3++) for (var c3 = 1; c3 <= 10; c3++) if (/^channel$/i.test(String(cellVal(sd, r3, c3) == null ? '' : cellVal(sd, r3, c3)).trim()) && /glass/i.test(String(cellVal(sd, r3, c3 + 2) || '') + String(cellVal(sd, r3, c3 + 1) || ''))) glass = true;
  if (glass) sd.cells[L.hdr + ':' + chC] = Object.assign({}, hc, { v: String(hc.v == null ? L.txt(L.hdr, chC) : hc.v).replace(/^channels?/i, 'Glass channels') });
  L.vchk = L.vchk || {}; L.div = L.div || {};
  kinds.forEach(function(kd, n){
    var dv = after + 0.3 + n * 0.02, db = dv + 0.01, head = kd.name === 'double' ? 'Double channels' : kd.name === 'relief' ? 'Relief channels' : 'Relief channels (' + kd.name + ')';
    sd.cells[L.hdr + ':' + dv] = Object.assign({}, hc, { v: head });
    L.cols.splice(L.cols.indexOf(after) + 1, 0, dv, db); after = db; L.vchk[db] = 1; L.div[dv] = 1;
    L.rows.forEach(function(r){
      if (r <= L.hdr) return;
      var t = L.txt(r, chC), m = t.match(/^\s*(\d+)\s*@\s*(.+)$/); if (!t || !m) return;
      var src = sd.cells[r + ':' + chC] || {};
      sd.cells[r + ':' + dv] = Object.assign({}, src, { v: (+m[1] * kd.k) + '@ ' + m[2].trim(), t: 's', w: undefined, f: undefined });
      L.chk[r + ':' + db] = { left: dv, head: head };
    });
  });
  // a line after the last channel box too, so the channel group (glass, relief, double) reads apart from Left / Right
  var lc = L.cols[L.cols.indexOf(after) + 1]; if (lc != null) L.div[lc] = 1;
}
// ---------- fence jobs (CUT SHEET — OPEN TOP FENCE) ----------
// The fence Post Sheet lists every opening's left and right post, so a post shared by two openings looks like it's cut twice.
// The tablet rebuilds it like the railing Post Sheet from the sheet's hidden one-row-per-post list (is post / type / cut / top blk / bot blk):
// the job info with post height and block marks standing out, then 1 · Post cutting and 2 · Blocking, totals by post type.
var FENCE_TYPES = { end: 'Ends', mid: 'Mids', cor: 'Corners', corner: 'Corners', incor: 'InCors' };
function fenceType(t){ var k = String(t).trim().toLowerCase(); return FENCE_TYPES[k] || (k ? String(t).trim() : 'Posts'); }
function fenceRank(t){ var k = String(t).trim().toLowerCase(), i = ['end', 'mid', 'cor', 'incor'].indexOf(k); return i >= 0 ? Math.min(i, 2) : /^tran/.test(k) ? 3 : /^float/.test(k) ? 4 : 9; }
function fenceLabel(sd, re){
  for (var r = 1; r <= 12; r++) for (var c = 1; c <= 12; c++){
    if (!re.test(String(cellVal(sd, r, c) == null ? '' : cellVal(sd, r, c)).trim())) continue;
    for (var c2 = c + 1; c2 <= c + 6; c2++){ var x = cellVal(sd, r, c2); if (x != null && String(x).trim() !== '') return x; }
    return '';
  }
  return '';
}
function fencePosts(book, item){
  var sd = item.sd, v = function(r, c){ var x = c == null ? null : cellVal(sd, r, c); return x == null ? '' : x; }, H = null, col = {}, mc = Math.max(sd.maxC || 0, 34);
  for (var r = 1; r <= 20 && H == null; r++) for (var c = 1; c <= mc; c++) if (/^is post$/i.test(String(v(r, c)).trim())){ H = r; break; }
  if (H == null) return null;
  for (var c = 1; c <= mc; c++){ var hh = String(v(H, c)).trim().toLowerCase(); if (hh && col[hh] == null) col[hh] = c; }
  if (col.type == null || col.cut == null) return null;
  var posts = [];
  for (var r = H + 1; r <= (sd.maxR || 0); r++){
    if (+v(r, col['is post']) !== 1) continue;
    // a step post (Tran): standard blocks on the high side, the step added on the low side (helper columns low side / low top / low bot)
    // two sheet layouts: 'low side / low top / low bot', or 'other top / other bot' (the next opening's side of the post, i.e. the right)
    var ls = String(v(r, col['low side'])).trim(), lt = ls ? v(r, col['low top']) : '', lb = ls ? v(r, col['low bot']) : '';
    if (!ls && col['other top'] != null && (String(v(r, col['other top'])).trim() !== '' || String(v(r, col['other bot'])).trim() !== '')){ ls = 'Right'; lt = v(r, col['other top']); lb = v(r, col['other bot']); }
    posts.push({ type: String(v(r, col.type)).trim(), cut: +v(r, col.cut) || 0, top: v(r, col['top blk']), bot: v(r, col['bot blk']), other: ls ? '' : String(v(r, col['other side'])).trim(),
      ls: ls, lt: lt, lb: lb });
  }
  if (!posts.length) return null;
  var len = function(x){ return x === '' || x == null ? '' : typeof x === 'number' ? fmt16(x) : String(x); };
  var group = function(keyf){ var out = []; posts.forEach(function(p){ var k = keyf(p), g = out.filter(function(x){ return x.k === k; })[0]; if (!g){ g = { k: k, p: p, n: 0 }; out.push(g); } g.n++; });
    return out.sort(function(a, b){ return fenceRank(a.p.type) - fenceRank(b.p.type) || (b.p.cut - a.p.cut); }); };
  var cuts = group(function(p){ return p.type + '|' + p.cut; }), blks = group(function(p){ return p.type + '|' + p.top + '|' + p.bot + '|' + p.other + '|' + p.ls + '|' + p.lt + '|' + p.lb; });
  var hasOther = posts.some(function(p){ return p.other !== '' && p.other !== '0'; }), hasLow = posts.some(function(p){ return p.ls; });
  var N = 5 + (hasLow ? 3 : 0) + (hasOther ? 1 : 0);
  var fake = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: N }, R = 0, YEL = 'background:#FFF2CC;';
  var put = function(c, val, o){ fake.cells[R + ':' + c] = Object.assign({ v: val }, o || {}); };
  var same = function(f){ var a = posts.map(f).map(String); return a.every(function(x){ return x === a[0]; }) ? a[0] : null; };
  var info = function(lab, val, cls){ R++; var z = R % 2 ? '' : YEL; put(1, lab, { c: 1, css: z, cls: cls }); put(2, String(val), { c: 1, b: 1, css: z, cls: cls ? cls.replace('hilab', 'hival') : '' }); fake.merges.push({ r1: R, r2: R, c1: 2, c2: N }); };
  R++; put(1, 'POST SHEET', { b: 1 });
  [['Job', /^job:?$/i], ['Colour', /^colou?r:?$/i], ['Mount', /^mount:?$/i], ['Post', /^post( wall)?:?$/i]].forEach(function(a){ var x = fenceLabel(sd, a[1]); if (String(x).trim() !== '') info(a[0], x); });
  var ph = same(function(p){ return p.cut; });
  var stdH = fenceLabel(sd, /^std post ht:?$/i);
  info('Post height', ph != null ? len(+ph) : stdH !== '' ? len(+stdH) + ' · see Post cutting' : 'see Post cutting');
  var tb = same(function(p){ return p.top; }), bb = same(function(p){ return p.bot; });
  info('Top channel block', tb != null ? len(posts[0].top) : 'see Blocking', 'hilab');
  info('Bottom channel block', bb != null ? len(posts[0].bot) : 'see Blocking', 'hilab');
  info('Posts', posts.length, 'hilab');   // the post count is in the highlighted block too, under the channel blocks
  R++;
  R++; put(1, '1 · Post cutting');
  R++; ['Category', 'Qty', '✓', 'Cut length'].forEach(function(t, i){ put(i + 1, t, { c: 1 }); });
  cuts.forEach(function(g, i){ R++; var z = i % 2 ? YEL : 'background:#fff;'; put(1, fenceType(g.p.type), { c: 1, b: 1, css: z }); put(2, String(g.n), { c: 1, b: 1, css: z }); put(3, '', { css: z }); put(4, len(g.p.cut), { c: 1, b: 1, css: z }); });
  R++;
  R++; put(1, '2 · Blocking');
  R++; ['Category', 'Qty', '✓', 'Top channel', 'Bottom channel'].concat(hasLow ? ['Step side', 'Step top channel', 'Step bottom channel'] : []).concat(hasOther ? ['Other side'] : []).forEach(function(t, i){ put(i + 1, t, { c: 1 }); });
  blks.forEach(function(g, i){ R++; var z = i % 2 ? YEL : 'background:#fff;', c = 6, lo = g.p.ls ? ' hival' : '';
    put(1, fenceType(g.p.type), { c: 1, b: 1, css: z }); put(2, String(g.n), { c: 1, b: 1, css: z }); put(3, '', { css: z }); put(4, len(g.p.top), { c: 1, b: 1, css: z }); put(5, len(g.p.bot), { c: 1, b: 1, css: z });
    if (hasLow){ put(c++, g.p.ls || '', { c: 1, b: 1, css: z }); put(c++, len(g.p.lt), { c: 1, b: 1, css: z, cls: lo.trim() }); put(c++, len(g.p.lb), { c: 1, b: 1, css: z, cls: lo.trim() }); }
    if (hasOther) put(c, len(g.p.other), { c: 1, b: 1, css: z }); });
  fake.maxR = R;
  return fake;
}
// fence Cut Sheet: tick boxes like the railing (✓ per unit for assembly, and after each channel for cutting),
// the job info as a clean block above, blank rows and the post block columns (they're on the Posts tab) left out
function isFenceCut(sh, sd){ return sh.name === 'CUT SHEET' && /fence/i.test(String(cellVal(sd, 1, 1) || '')); }
function fenceify(L, sd){
  var hdr = L.rows.filter(function(r){ return /^unit$/i.test(L.txt(r, L.cols[0])); })[0]; if (hdr == null) return;
  L.hdr = hdr; L.fence = 1; L.rowTap = {}; L.chk = {}; L.div = {}; L.vchk = {}; L.vhead = {};
  L.rows = L.rows.filter(function(r){ return r <= hdr || L.cols.some(function(c){ return L.txt(r, c) !== ''; }); });
  L.cols = L.cols.filter(function(c, i){ return !i || (!/^post top to/i.test(L.txt(hdr, c)) && L.rows.some(function(r){ return r > hdr && !/^total/i.test(L.txt(r, L.cols[0])) && L.txt(r, c) !== ''; })); });
  var units = L.rows.filter(function(r){ var x = L.txt(r, L.cols[0]); return r > hdr && x !== '' && !isNaN(+x); });
  // post heights: only worth a column when some post isn't the standard height (they're all on the Posts tab)
  var std = String(fenceLabel(sd, /^std post ht:?$/i)).trim();
  L.cols = L.cols.filter(function(c){ return !/^[lr] post ht$/i.test(L.txt(hdr, c)) || units.some(function(r){ var x = L.txt(r, c); return x !== '' && x !== std; }); });
  var colOf = function(re){ return L.cols.filter(function(c){ return re.test(L.txt(hdr, c)); })[0]; };
  var box = function(valC, head){ if (valC == null) return; var v = valC + 0.5; L.cols.splice(L.cols.indexOf(valC) + 1, 0, v); L.vchk[v] = 1; units.forEach(function(r){ if (L.txt(r, valC) !== '') L.chk[r + ':' + v] = { left: valC, head: head }; }); };
  var lp = colOf(/^left post$/i);
  box(L.cols[0], 'Rail tag'); box(colOf(/^top (channel|rail)$/i), 'Top channel'); box(colOf(/^bottom channel$/i), 'Bottom channel');
  var chc = colOf(/^channels$/i); L.pnar = {}; if (chc != null) L.pnar[chc] = 1;
  // black lines before Left post, Right post and R post ht
  [lp, colOf(/^right post$/i), colOf(/^r post ht$/i)].forEach(function(c){ if (c != null) L.div[c] = 1; });
}
function fenceHead(book, item){
  var sd = item.sd, L = item.L, got = [];
  for (var r = 1; r < L.hdr; r++){
    var lab = null, lc = 0;
    for (var c = 1; c <= 14; c++){
      if (sd.hc[c]) continue;
      var t = show(book, sd.cells[r + ':' + c]).trim(); if (!t) continue;
      if (/:$/.test(t)){ lab = t.replace(/:$/, '').trim(); lc = c; continue; }
      if (lab){ got.push({ c: lc, r: r, lab: /^post top to rails?$/i.test(lab) ? 'Channel Block Heights' : /^rails$/i.test(lab) ? 'Channels' : /^post wall$/i.test(lab) ? 'Post' : /^picket (cut|length)$/i.test(lab) ? 'Picket Length' : lab, val: t }); lab = null; }
    }
  }
  got.sort(function(a, b){ return a.c - b.c || a.r - b.r; });
  // total pickets for the job (sum of the Pickets column), shown with the channel type so it's easy to find
  var pc = null; for (var ci = 1; ci <= (sd.maxC || 20) && pc == null; ci++) if (/^pickets?$/i.test(show(book, sd.cells[L.hdr + ':' + ci]).trim())) pc = ci;
  if (pc != null){
    var tot = 0, any = false;
    for (var rr = L.hdr + 1; rr <= (sd.maxR || 0); rr++){ var u = String(cellVal(sd, rr, 1) == null ? '' : cellVal(sd, rr, 1)).trim(), n = +cellVal(sd, rr, pc); if (u !== '' && !isNaN(+u) && n > 0){ tot += n; any = true; } }
    if (any) got.push({ lab: 'Number of Pickets', val: String(tot) });
  }
  // the yellow block together, two to a row, after the first row (Job / Colour)
  var HI = ['channel', 'post', 'picket length', 'number of pickets'], his = [];
  HI.forEach(function(n){ got.forEach(function(g){ if (g.lab.toLowerCase() === n) his.push(g); }); });
  got = got.filter(function(g){ return his.indexOf(g) < 0; }); got.splice.apply(got, [Math.min(2, got.length), 0].concat(his));
  var h = '<table class="sheet finfo"><tr><td colspan="4" class="b">' + esc(show(book, sd.cells['1:1']).trim() || 'CUT SHEET') + '</td></tr>';
  for (var i = 0; i < got.length; i += 2){
    var z = (i / 2) % 2 ? '' : ' style="background:#FFF2CC"', p = got[i], q = got[i + 1];
    // the channel type (3/4 Punch …) stands out like post height on the railing sheets
    var pair = function(x){ var hi = /^(channel|number of pickets|picket length|post)$/i.test(x.lab); return '<td class="c' + (hi ? ' hilab' : '') + '">' + esc(x.lab) + '</td><td class="c b' + (hi ? ' hival' : '') + '">' + esc(x.val) + '</td>'; };
    h += '<tr class="info"' + z + '>' + pair(p) + (q ? pair(q) : '<td></td><td></td>') + '</tr>';
  }
  return h + '</table>';
}

// ---------- render a sheet like the printout, with tick boxes ----------
// newer cut sheet templates (the 2x2 cafe rail) keep the narrow tick columns after Rail tag, Top rail and Channels but leave their ✓ heading blank:
// put the ✓ in, so they read like a regular cut sheet (assembly, top rail and channel boxes)
function tickHeads(book, sd){
  for (var r = 1; r <= 20; r++){
    var h = sd.cells[r + ':1']; if (!h || !/^rail tag$/i.test(String(h.v || '').trim())) continue;
    for (var c = 1; c <= 30; c++){ var x = sd.cells[r + ':' + c]; if (x && String(x.v).trim() === '✓') return; }
    for (var c2 = 1; c2 <= 30; c2++){ var hc = sd.cells[r + ':' + c2], nx = sd.cells[r + ':' + (c2 + 1)];
      if (hc && /^(rail tag|top rail|channels?\b)/i.test(String(hc.v || '').trim()) && (!nx || nx.v == null || String(nx.v).trim() === '') && !sd.hc[c2 + 1]) sd.cells[r + ':' + (c2 + 1)] = { v: '✓', t: 's', b: 1, c: 1, css: fillCss(book, hc.s) }; }
    sd.tickFix = 1; return;
  }
}
function layout(book, item){
  var sh = item.sh, sd = item.sd, a = printArea(sh, sd);
  if (sh.name === 'CUT SHEET') tickHeads(book, sd);
  var rows = [], cols = [];
  for (var c = a.c1; c <= a.c2; c++) if (!sd.hc[c]) cols.push(c);
  for (var r = a.r1; r <= a.r2; r++) if (!sd.hr[r]) rows.push(r);
  var txt = function(r, c){ return show(book, sd.cells[r + ':' + c]).trim(); };
  while (rows.length && !cols.some(function(c){ return txt(rows[rows.length - 1], c) !== ''; })) rows.pop();
  // drop columns that only hold a heading (e.g. Slope on a job with no sloped rails), so the sheet fits the tablet
  var inMerge = function(r, c){ return sd.merges.some(function(m){ return r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && (m.c2 > m.c1); }); };
  cols = cols.filter(function(c){ var n = rows.filter(function(r){ return txt(r, c) !== '' && !inMerge(r, c); }).length; return n > 1 || rows.some(function(r){ return txt(r, c) === '✓'; }) || rows.some(function(r){ return inMerge(r, c); }) && n > 0; });
  // and under the column-heading row (the one with ✓s): a named column with nothing below it is hidden, so Slope only shows on jobs that have slopes
  var hr0 = rows.filter(function(r){ return cols.some(function(c){ return txt(r, c) === '✓'; }); })[0];
  if (hr0 != null) cols = cols.filter(function(c){ var h = txt(hr0, c); return h === '' || h === '✓' || rows.some(function(r){ return r > hr0 && txt(r, c) !== '' && !inMerge(r, c); }); });
  // tick columns: a header cell that says ✓ makes its column below tickable, down to the next blank row
  var chk = {}, any = false;
  rows.forEach(function(r, ri){
    cols.forEach(function(c){
      if (txt(r, c) !== '✓') return;
      var ci = cols.indexOf(c), left = cols[ci - 1], head = left ? txt(r, left) : '';
      for (var k = ri + 1; k < rows.length; k++){
        var rr = rows[k]; if (!cols.some(function(cc){ return txt(rr, cc) !== ''; })) break;
        // stop at the next section: another ✓ heading row or a numbered heading (2 · Blocking…)
        if (cols.some(function(cc){ return txt(rr, cc) === '✓'; }) || /^\d+\s*[·.\-]\s*[A-Za-z]/.test(txt(rr, cols[0]))) break;
        // the ✓ ticks the cell to its left (Top rail, Channels, Qty…); skip total lines
        if (/^total/i.test(txt(rr, cols[0]))) continue;
        if (left && txt(rr, left) !== ''){ chk[rr + ':' + c] = { left: left, head: head }; any = true; }
      }
    });
  });
  var bold = function(r, c){ var x = sd.cells[r + ':' + c], xf = x && book.st.xfs[x.s], f = xf && book.st.fonts[xf.font]; return !!(f && f.b); };
  // sheets without ✓ columns: a data row (2+ values, not a bold heading) can be tapped as a whole
  var rowTap = {};
  if (!any && !item.view) rows.forEach(function(r){ var n = cols.filter(function(c){ return txt(r, c) !== ''; }).length; if (n >= 2 && !bold(r, cols[0]) && !cols.some(function(c){ return /^(unit|tag|post #|corner)/i.test(txt(r, c)) && bold(r, c); })
    // not a ✓ column-heading row of an empty section, and not the Custom posts summary line (its posts are ticked on their own rows)
    && !cols.some(function(c){ return txt(r, c) === '✓'; }) && !(sh.name === 'POST SHEET' && /^custom posts$/i.test(txt(r, cols[0])))) rowTap[r] = 1; });
  // the column-heading row (Rail tag / ✓ / Top rail …): everything above it is the job info block
  var hdr = null;
  rows.some(function(r){ if (cols.some(function(c){ return txt(r, c) === '✓'; })) { hdr = r; return true; } return false; });
  if (hdr == null){ var firstTap = rows.filter(function(r){ return rowTap[r]; })[0]; if (firstTap != null){ var i = rows.indexOf(firstTap); for (var q = i - 1; q >= 0; q--) if (cols.filter(function(c){ return txt(rows[q], c) !== ''; }).length >= 2){ hdr = rows[q]; break; } } }
  var L = { a: a, rows: rows, cols: cols, chk: chk, rowTap: rowTap, txt: txt, hdr: hdr };
  if (sd.tickFix) L.narrow = 1;   // the cafe rail sheet has two more columns (tube heights, connectors): narrower headings so it fits
  if (SCREEN_RE.test(sh.name) && hdr != null) screenify(L, sd);
  if (isFenceCut(sh, sd)) fenceify(L, sd);
  if (sh.name === 'CUT SHEET' && !L.fence && hdr != null) dblify(L, sd);
  if (sh.name === 'CUT SHEET' && !L.fence && hdr != null && !item.mech) railOrder(L);
  if (item.mech) Object.keys(L.chk).forEach(function(k){ if (txt(+k.split(':')[0], 3) === '') delete L.chk[k]; });   // mech screen run headings aren't panels
  if (sh.name === 'CUT SHEET' && item.scrTags && hdr != null){ L.scrRow = {};
    L.rows.forEach(function(r){ if (r > hdr && item.scrTags.indexOf(txt(r, cols[0])) >= 0){ L.scrRow[r] = 1; Object.keys(L.chk).forEach(function(k){ if (+k.split(':')[0] === r) delete L.chk[k]; }); } }); }
  return L;
}
// privacy screen sheets: posts are cut from the Posts tab, so they're left off here. Each screen needs a bottom channel
// and a double channel (between the two glass panes), the same length and count as the sheet's Channels; each gets its own ✓ box.
function screenify(L, sd){
  L.rowTap = {}; L.div = {}; L.vchk = {};
  var units = L.rows.filter(function(r){ return r > L.hdr && scrUnit(L.txt(r, L.cols[0])); });
  var cols = L.cols.slice(), next = function(c){ return cols[cols.indexOf(c) + 1]; }, isAmt = function(c){ return c != null && /^(amt|qty)$/i.test(L.txt(L.hdr, c)); };
  var put = function(key, cell){ if (cell) sd.cells[key] = cell; };
  cols.forEach(function(c){
    var h = L.txt(L.hdr, c); if (!/^(top rail|post [a-z]|channels?|bottom channel)$/i.test(h)) return;   // (Bottom channel: already split on an earlier pass)
    var amt = isAmt(next(c)) ? next(c) : c;
    if (/^post/i.test(h)){ L.cols = L.cols.filter(function(x){ return x !== c && x !== amt; }); return; }
    L.div[c] = 1;
    var box = function(v, valC, amtC, head){ L.cols.splice(L.cols.indexOf(amtC) + 1, 0, v); L.vchk[v] = 1; units.forEach(function(r){ if (L.txt(r, valC) !== '') L.chk[r + ':' + v] = { left: amtC, left2: valC, head: head }; }); };
    if (/^(channel|bottom channel)/i.test(h)){
      if (!units.some(function(r){ return L.txt(r, c) !== ''; })){ L.cols = L.cols.filter(function(x){ return x !== c && x !== amt; }); delete L.div[c]; return; }
      var hc = sd.cells[L.hdr + ':' + c];
      put(L.hdr + ':' + c, Object.assign({}, hc, { v: 'Bottom channel' }));
      var dv = amt + 0.6, da = amt + 0.7;
      put(L.hdr + ':' + dv, Object.assign({}, hc, { v: 'Double channel' })); put(L.hdr + ':' + da, sd.cells[L.hdr + ':' + amt]);
      units.forEach(function(r){ put(r + ':' + dv, sd.cells[r + ':' + c]); put(r + ':' + da, sd.cells[r + ':' + amt]); });
      box(amt + 0.5, c, amt, 'Bottom channel');
      L.cols.splice(L.cols.indexOf(amt + 0.5) + 1, 0, dv, da); L.div[dv] = 1;
      box(amt + 0.8, dv, da, 'Double channel');
      return;
    }
    box(amt + 0.5, c, amt, h);
  });
  // assembly: one "Assembled" box per screen at the end of the row (Assembly complete is tied to these)
  var va = Math.max.apply(null, cols) + 0.9; L.cols.push(va); L.vchk[va] = 1; L.vhead = L.vhead || {}; L.vhead[va] = 'Assembled'; L.div[va] = 1;
  units.forEach(function(r){ L.chk[r + ':' + va] = { left: cols[0], head: 'Assembled' }; });
}
// privacy screen drawing for the Posts tab: which piece is Post A, B and C
// A = upright at the deck edge against the railing · C = the horizontal post along the bottom (the bottom channel fastens to it) · B = upright standing on C at the wall
// units with an extra Post B in the middle: the Post B amount is more than the usual (1 rail to wall, 2 wall to wall)
function screenMid(sd, base){
  var pb = 0, out = { mid: 0, reg: 0 };
  for (var c = 1; c <= (sd.maxC || 30); c++) if (/^post b$/i.test(String(cellVal(sd, 6, c) || '').trim()) && /^amt$/i.test(String(cellVal(sd, 6, c + 1) || '').trim())) pb = c + 1;
  if (!pb) return out;
  for (var r = 7; r <= (sd.maxR || 60); r++){
    var u = cellVal(sd, r, 1); if (!scrUnit(u)) continue;
    if (+cellVal(sd, r, pb) > base) out.mid++; else out.reg++;
  }
  return out;
}
function screenDiagram(kinds){
  var one = function(rw, midB){
    var W = 360, dk = 226, top = 34, ink = '#1F1B17', ch = '#E8590C', o = '';
    // with a middle Post B the rail to wall drawing gets wider so both glass panels have room
    var xA = rw ? (midB ? 84 : 140) : null, wallR = 318, wallL = rw ? null : 26;   // rail to wall: drawn narrower, closer to a real screen's shape
    // the top rail and Post C run right to the wall (their clips screw to it); Post B stands about 2 1/2" off the wall
    var G = 16, wfR = wallR, wfL = rw ? null : wallL + 14, xr = wfR - 5, xl = rw ? null : wfL + 5;
    var xB = wfR - G - 12, xBL = rw ? null : wfL + G, x0 = rw ? xA + 12 : xl;
    var lbl = function(x, y, t){ return '<circle cx="' + x + '" cy="' + y + '" r="13" fill="' + ink + '"/><text x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="15" font-weight="900" fill="#fff">' + t + '</text>'; };
    var note = function(x, y, t, a){ return '<text x="' + x + '" y="' + y + '" font-size="11" font-weight="700" fill="#6B6157"' + (a ? ' text-anchor="' + a + '"' : '') + '>' + t + '</text>'; };
    // the deck stops at its edge, where the railing stands (rail to wall); wall to wall it runs between the walls
    var dx0 = rw ? xA - 22 : wallL - 12, dx1 = wallR + 26;
    o += '<rect x="' + dx0 + '" y="' + dk + '" width="' + (dx1 - dx0) + '" height="10" fill="#D9D0C3"/>' + note(dx0 + 4, dk + 22, 'DECK');
    o += '<rect x="' + wallR + '" y="10" width="26" height="' + (dk - 10) + '" fill="url(#hatch)" stroke="#9A9087"/>' + note(wallR + 13, 8, 'WALL', 'middle');
    if (!rw) o += '<rect x="' + (wallL - 12) + '" y="10" width="26" height="' + (dk - 10) + '" fill="url(#hatch)" stroke="#9A9087"/>' + note(wallL + 1, 8, 'WALL', 'middle');
    // the railing runs at right angles to the screen, so here it's seen end-on: its top rail and a post, tight to Post A
    if (rw) o += '<rect x="' + (xA - 20) + '" y="110" width="20" height="10" rx="2" fill="#B9AFA4" stroke="#8C8279"/><rect x="' + (xA - 14) + '" y="120" width="8" height="' + (dk - 120) + '" fill="#CFC6BB" stroke="#9A9087"/>' +
      note(xA - 64, 90, 'RAILING') + note(xA - 64, 102, '(end view)');   // about 42" on the 72" screen
    // top rail over the uprights, Post C up off the deck (clearance underneath), Post B standing on C, Post A down to the deck
    var tr = 9, yC = dk - 28, xL = rw ? xA : xl;
    o += '<rect x="' + xL + '" y="' + top + '" width="' + (xr - xL) + '" height="' + tr + '" rx="2" fill="#8C8279"/>';
    o += '<rect x="' + x0 + '" y="' + yC + '" width="' + (xr - x0) + '" height="12" fill="' + ink + '"/>';
    o += '<rect x="' + xB + '" y="' + (top + tr) + '" width="12" height="' + (yC - top - tr) + '" fill="' + ink + '"/>';
    if (rw) o += '<rect x="' + xA + '" y="' + (top + tr) + '" width="12" height="' + (dk - top - tr) + '" fill="' + ink + '"/>';
    else o += '<rect x="' + xBL + '" y="' + (top + tr) + '" width="12" height="' + (yC - top - tr) + '" fill="' + ink + '"/>';
    // clearance mark near the start of Post C, clear of the C and F markers
    var mx = rw ? xA + 22 : xBL + 56;
    o += '<g stroke="#6B6157" stroke-width="1.2"><line x1="' + mx + '" y1="' + (yC + 14) + '" x2="' + mx + '" y2="' + (dk - 1) + '"/><line x1="' + (mx - 5) + '" y1="' + (yC + 14) + '" x2="' + (mx + 5) + '" y2="' + (yC + 14) + '"/><line x1="' + (mx - 5) + '" y1="' + (dk - 1) + '" x2="' + (mx + 5) + '" y2="' + (dk - 1) + '"/></g><text x="' + (mx + 8) + '" y="' + (dk - 4) + '" font-size="10" font-weight="700" fill="#6B6157">CLEARANCE</text>';
    // clips: a tongue inside the end of the rail or Post C, and a plate screwed to the wall face.
    // top rail sleeve clip: plate goes DOWN (no screws above the rail) · screen foot: plate goes UP (no screws below)
    // each clip: a short plate (about 2") with one screw through it into the wall, seen from the side here
    var clip = function(y, h, py, ph, sy, wf, dir){ var fc = '#2F5D50', end = wf - dir * 5, a = dir > 0 ? end - 14 : end, sx = dir > 0 ? wf - 7 : wf + 7;
      return '<rect x="' + a + '" y="' + y + '" width="14" height="' + h + '" fill="#2F5D50" fill-opacity=".55" stroke="' + fc + '" stroke-width="1.2"/>' +
        '<rect x="' + (dir > 0 ? wf - 5 : wf) + '" y="' + py + '" width="5" height="' + ph + '" fill="' + fc + '"/>' +
        '<line x1="' + sx + '" y1="' + sy + '" x2="' + (wf + dir * 9) + '" y2="' + sy + '" stroke="' + ink + '" stroke-width="1.6"/><rect x="' + (sx - 1.5) + '" y="' + (sy - 3) + '" width="3" height="6" fill="' + ink + '"/>'; };
    // top rail sleeve clip: plate runs 2" DOWN from the rail · screen foot: plate runs 2" UP from Post C
    var clips = function(wf, dir){ return clip(top + 2, 5, top, tr + 6, top + tr + 3, wf, dir) + clip(yC + 3, 6, yC - 6, 18, yC - 3, wf, dir); };
    // the 2 1/2" from Post B to the wall
    var gap = function(a, b){ var y = 162; return '<g stroke="#6B6157" stroke-width="1.2"><line x1="' + a + '" y1="' + y + '" x2="' + b + '" y2="' + y + '"/><line x1="' + a + '" y1="' + (y - 4) + '" x2="' + a + '" y2="' + (y + 4) + '"/><line x1="' + b + '" y1="' + (y - 4) + '" x2="' + b + '" y2="' + (y + 4) + '"/></g><text x="' + ((a + b) / 2) + '" y="' + (y - 6) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#6B6157">2½"</text>'; };
    o += clips(wfR, 1) + gap(xB + 12, wfR); if (!rw) o += clips(wfL, -1) + gap(wfL, xBL);
    var fl = function(x, y, t){ return '<circle cx="' + x + '" cy="' + y + '" r="9" fill="#2F5D50"/><text x="' + x + '" y="' + (y + 4) + '" text-anchor="middle" font-size="11" font-weight="900" fill="#fff">' + t + '</text>'; };
    var gx0 = rw ? xA + 12 : xBL + 12, gx1 = xB, mid = 120, xM = midB ? Math.round((gx0 + gx1) / 2 - 6) : null;
    var panel = function(a, b){
      return '<rect x="' + a + '" y="' + (top + tr + 2) + '" width="' + (b - a) + '" height="' + (mid - top - tr - 4) + '" fill="#CFE3EE" stroke="#9DBBCB"/>' +
        '<rect x="' + a + '" y="' + mid + '" width="' + (b - a) + '" height="9" fill="' + ch + '"/>' +                                       // double channel
        '<rect x="' + a + '" y="' + (mid + 11) + '" width="' + (b - a) + '" height="' + (yC - mid - 20) + '" fill="#CFE3EE" stroke="#9DBBCB"/>' +
        '<rect x="' + a + '" y="' + (yC - 8) + '" width="' + (b - a) + '" height="8" fill="' + ch + '"/>'; };                               // bottom channel
    if (midB) o += panel(gx0, xM) + panel(xM + 12, gx1) + '<rect x="' + xM + '" y="' + (top + tr) + '" width="12" height="' + (yC - top - tr) + '" fill="' + ink + '"/>';
    else o += panel(gx0, gx1);
    o += fl(xB - 12, top + 22, 'T') + fl(xB - 2, yC + 22, 'F'); if (!rw) o += fl(xBL + 24, top + 22, 'T') + fl(xBL + 14, yC + 22, 'F');
    var cx = midB ? (gx0 + xM) / 2 : (gx0 + gx1) / 2;
    o += '<text x="' + cx + '" y="' + (top - 5) + '" text-anchor="middle" font-size="11" font-weight="800" fill="#6B6157">TOP RAIL</text>';
    var cfs = midB ? 9 : 11;   // narrower panels either side of a middle Post B
    o += '<text x="' + cx + '" y="' + (mid - 4) + '" text-anchor="middle" font-size="' + cfs + '" font-weight="800" fill="' + ch + '">DOUBLE CHANNEL</text>';
    o += '<text x="' + cx + '" y="' + (yC - 12) + '" text-anchor="middle" font-size="' + cfs + '" font-weight="800" fill="' + ch + '">BOTTOM CHANNEL</text>';
    if (rw) o += lbl(xA + 6, 72, 'A');
    o += lbl(xB + 6, 72, 'B') + lbl(midB ? (xM + 12 + gx1) / 2 : cx + 46, yC + 6, 'C');   // C label sits on the post
    if (!rw) o += lbl(xBL + 6, 72, 'B');
    if (midB) o += lbl(xM + 6, 72, 'B');
    return '<figure class="scrfig"><svg viewBox="0 0 360 250" role="img" aria-label="' + (rw ? 'Rail to wall' : 'Wall to wall') + ' privacy screen' + (midB ? ' with a middle Post B' : '') + ': which piece is Post A, B and C"><defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#EFE9E1"/><line x1="0" y1="0" x2="0" y2="6" stroke="#B9AFA4" stroke-width="2"/></pattern></defs>' + o + '</svg>' +
      '<figcaption><b>' + (rw ? 'Rail to wall' : 'Wall to wall') + (midB ? ' · middle Post B' : '') + '</b>' + (rw ? '<span><i>A</i> upright at the deck edge, against the railing</span>' : '') + '<span><i>B</i> upright standing on Post C' + (rw ? ' at the wall' : ', one at each wall') + (midB ? ', plus one in the middle with a glass panel and channels on each side' : '') + '</span><span><i>C</i> along the bottom, up off the deck; the bottom channel fastens to it</span><span><i>&#8593;</i>top rail runs over the uprights; top rail and Post C run right to the wall, Post B stands 2½" off it</span><span><i style="background:#2F5D50">T</i>top rail sleeve clip</span><span><i style="background:#2F5D50">F</i>screen foot</span></figcaption></figure>';
  };
  // short rail to wall: too short for glass channel, so no Post A, no Post C and no channels. One wide Post B (6x2, 4x2 … from the sheet)
  // between two top rails, one along the top and one along the bottom; both run to the wall on clips like the others
  var short = function(size){
    var dk = 226, top = 34, tr = 9, ink = '#1F1B17', o = '', wallR = 262, xr = wallR - 5, yC = dk - 28, BW = /^[46]x/.test(size || '6x2') ? 24 : 12, xB = wallR - 16 - BW, xA = xB;   // same 2 1/2" gap to the wall as the other drawings
    var lbl = function(x, y, t){ return '<circle cx="' + x + '" cy="' + y + '" r="13" fill="' + ink + '"/><text x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="15" font-weight="900" fill="#fff">' + t + '</text>'; };
    var note = function(x, y, t, a, col){ return '<text x="' + x + '" y="' + y + '" font-size="11" font-weight="800" fill="' + (col || '#6B6157') + '"' + (a ? ' text-anchor="' + a + '"' : '') + '>' + t + '</text>'; };
    var fl = function(x, y, t){ return '<circle cx="' + x + '" cy="' + y + '" r="9" fill="#2F5D50"/><text x="' + x + '" y="' + (y + 4) + '" text-anchor="middle" font-size="11" font-weight="900" fill="#fff">' + t + '</text>'; };
    o += '<rect x="' + (xB - 20) + '" y="' + dk + '" width="' + (wallR + 26 - xB + 20) + '" height="10" fill="#D9D0C3"/>' + note(xB - 20, dk + 22, 'DECK');
    o += '<rect x="' + wallR + '" y="10" width="26" height="' + (dk - 10) + '" fill="url(#hatch)" stroke="#9A9087"/>' + note(wallR + 13, 8, 'WALL', 'middle');
    o += '<rect x="' + (xB - 20) + '" y="110" width="20" height="10" rx="2" fill="#B9AFA4" stroke="#8C8279"/><rect x="' + (xB - 14) + '" y="120" width="8" height="' + (dk - 120) + '" fill="#CFC6BB" stroke="#9A9087"/>' +
      note(xB - 32, 112, 'RAILING', 'end') + note(xB - 32, 124, '(end view)', 'end');
    // the two top rails: one on top, one along the bottom up off the deck (clearance underneath)
    o += '<rect x="' + xB + '" y="' + top + '" width="' + (xr - xB) + '" height="' + tr + '" rx="2" fill="#8C8279"/>';
    o += '<rect x="' + xB + '" y="' + yC + '" width="' + (xr - xB) + '" height="' + tr + '" rx="2" fill="#8C8279"/>';
    // the wide Post B between them, 2 1/2" off the wall
    o += '<rect x="' + xB + '" y="' + (top + tr) + '" width="' + BW + '" height="' + (yC - top - tr) + '" fill="' + ink + '"/>';
    var mx = xB + BW / 2;
    o += '<g stroke="#6B6157" stroke-width="1.2"><line x1="' + mx + '" y1="' + (yC + tr + 2) + '" x2="' + mx + '" y2="' + (dk - 1) + '"/><line x1="' + (mx - 5) + '" y1="' + (yC + tr + 2) + '" x2="' + (mx + 5) + '" y2="' + (yC + tr + 2) + '"/><line x1="' + (mx - 5) + '" y1="' + (dk - 1) + '" x2="' + (mx + 5) + '" y2="' + (dk - 1) + '"/></g>' + note(xB - 22, dk - 4, 'CLEARANCE', 'end');
    // clips at the wall: top rail sleeve clip plate down, the bottom rail's clip plate up
    var clip = function(y, h, py, ph, sy){ var fc = '#2F5D50', wf = wallR, end = wf - 5, a = end - 14, sx = wf - 7;
      return '<rect x="' + a + '" y="' + y + '" width="14" height="' + h + '" fill="#2F5D50" fill-opacity=".55" stroke="' + fc + '" stroke-width="1.2"/><rect x="' + (wf - 5) + '" y="' + py + '" width="5" height="' + ph + '" fill="' + fc + '"/>' +
        '<line x1="' + sx + '" y1="' + sy + '" x2="' + (wf + 9) + '" y2="' + sy + '" stroke="' + ink + '" stroke-width="1.6"/><rect x="' + (sx - 1.5) + '" y="' + (sy - 3) + '" width="3" height="6" fill="' + ink + '"/>'; };
    o += clip(top + 2, 5, top, tr + 6, top + tr + 3) + clip(yC + 2, 5, yC - 6, tr + 6, yC - 3);
    var gy = 162, ga = xB + BW, gb = wallR;
    o += '<g stroke="#6B6157" stroke-width="1.2"><line x1="' + ga + '" y1="' + gy + '" x2="' + gb + '" y2="' + gy + '"/><line x1="' + ga + '" y1="' + (gy - 4) + '" x2="' + ga + '" y2="' + (gy + 4) + '"/><line x1="' + gb + '" y1="' + (gy - 4) + '" x2="' + gb + '" y2="' + (gy + 4) + '"/></g><text x="' + (xB - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" font-weight="800" fill="#6B6157">2½" to wall</text>';
    o += fl(xB - 14, top + 24, 'T') + fl(xB - 14, yC - 14, 'T');
    o += note(wallR - 2, top - 5, 'TOP RAIL', 'end') + note(xB - 30, yC - 5, 'TOP RAIL', 'end') + note(xB - 30, yC + 7, '(BOTTOM)', 'end');
    o += '<text x="' + (xB - 8) + '" y="' + 96 + '" text-anchor="end" font-size="22" font-weight="900" fill="' + ink + '">B</text>';
    return '<figure class="scrfig"><svg viewBox="0 0 360 250" role="img" aria-label="Short rail to wall privacy screen: one wide Post B between two top rails"><defs><pattern id="hatch2" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#EFE9E1"/><line x1="0" y1="0" x2="0" y2="6" stroke="#B9AFA4" stroke-width="2"/></pattern></defs>' + o.replace(/url\(#hatch\)/g, 'url(#hatch2)') + '</svg>' +
      '<figcaption><b>Short rail to wall</b><span><i>B</i>one post (' + esc(size || '6x2') + ' on this job), up against the railing, between the two top rails</span><span><i>&#8593;</i>two top rails from Post B to the wall: one along the top, one along the bottom up off the deck, both on clips at the wall</span><span><i>&#8212;</i>for a very small gap between the railing and the wall: no Post A, no Post C, no channels</span><span><i style="background:#2F5D50">T</i>top rail sleeve clip</span></figcaption></figure>';
  };
  var regRW = kinds.indexOf('Rail to Wall') >= 0 && !(kinds.short && !kinds.short.reg);
  var mRW = kinds.midRW || { mid: 0, reg: 1 }, mWW = kinds.midWW || { mid: 0, reg: 1 }, hasWW = kinds.indexOf('Wall to Wall') >= 0;
  return '<div class="scrfigs">' + (regRW && (mRW.reg - (kinds.short ? kinds.short.short : 0) > 0 || !mRW.mid) ? one(true) : '') + (regRW && mRW.mid ? one(true, true) : '') +
    (kinds.short && kinds.short.short ? short(kinds.short.size) : '') + (hasWW && (mWW.reg || !mWW.mid) ? one(false) : '') + (hasWW && mWW.mid ? one(false, true) : '') + '</div>';
}
// privacy screens: one Posts tab for the whole job, every post length with how many and which units, like the Post Sheet
function screenPosts(list){
  var rows = [], fake = { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 5 }, put = function(r, c, v){ fake.cells[r + ':' + c] = { v: v }; };
  list.forEach(function(it){
    if (!SCREEN_RE.test(it.sh.name)) return;
    var sd = it.sd, H = 6, typ = it.sh.name === 'Rail to Wall' ? 'R–W' : 'W–W';
    for (var c = 1; c <= (sd.maxC || 30); c++){
      var h = String(cellVal(sd, H, c) || '').trim(); if (!/^post [a-z]$/i.test(h)) continue;
      for (var r = H + 1; r <= (sd.maxR || 60); r++){
        var u = cellVal(sd, r, 1), len = cellVal(sd, r, c), n = +cellVal(sd, r, c + 1) || 1, label = h.replace(/^post/i, 'Post');
        if (!scrUnit(u) || len == null || len === '') continue;
        // short rail-to-wall screens (no channels, 2 top rails): the sheet puts a post size ("4x2 Post") in Post A. No Post A is cut;
        // the one post cut is Post B, in that wider size
        if (/^post a$/i.test(h) && /\d+\s*x\s*\d+/.test(String(len))) continue;
        if (/^post b$/i.test(h)){
          for (var c2 = 1; c2 <= (sd.maxC || 30); c2++) if (/^post a$/i.test(String(cellVal(sd, H, c2) || '').trim())){
            var wide = String(cellVal(sd, r, c2) || '').match(/(\d+)\s*x\s*(\d+)/); if (wide) label = 'Post B · ' + wide[1] + 'x' + wide[2] + ' wide';
          }
        }
        if (!(+len > 0)) continue;
        var key = label + '|' + (+len), row = rows.filter(function(x){ return x.key === key; })[0];
        if (!row){ row = { key: key, post: label, len: +len, qty: 0, units: [] }; rows.push(row); }
        var ul = String(u) + (list.filter(function(x){ return SCREEN_RE.test(x.sh.name); }).length > 1 ? ' ' + typ : '');
        row.qty += n; if (row.units.indexOf(ul) < 0) row.units.push(ul);
      }
    }
  });
  if (!rows.length) return null;
  var many = list.filter(function(x){ return SCREEN_RE.test(x.sh.name); }).length > 1, all = {};
  list.forEach(function(it){ if (!SCREEN_RE.test(it.sh.name)) return; var t = it.sh.name === 'Rail to Wall' ? 'R–W' : 'W–W', a = [];
    for (var r = 7; r <= (it.sd.maxR || 60); r++){ var u = cellVal(it.sd, r, 1); if (scrUnit(u)) a.push(String(u) + (many ? ' ' + t : '')); } all[t] = a; });
  rows.forEach(function(x){
    var parts = []; Object.keys(all).forEach(function(t){ var a = all[t], mine = x.units.filter(function(u){ return a.indexOf(u) >= 0; });
      if (!mine.length) return; parts.push(mine.length === a.length && a.length > 1 ? 'All ' + (many ? t + ' ' : '') + 'units (' + a.length + ')' : mine.join(', ')); });
    x.unitText = parts.join(' · ');
  });
  rows.sort(function(a, b){ return a.post < b.post ? -1 : a.post > b.post ? 1 : b.len - a.len; });
  ['Post', 'Qty', 'Length', '✓', 'For units'].forEach(function(t, i){ put(1, i + 1, t); });
  var map = {}; rows.forEach(function(x, i){ map[x.key] = i + 2; });
  rows.forEach(function(x, i){ put(i + 2, 1, x.post); put(i + 2, 2, String(x.qty)); put(i + 2, 3, fmt16(x.len)); put(i + 2, 5, x.unitText || x.units.join(', ')); });
  fake.maxR = rows.length + 1;
  var kinds = list.filter(function(x){ return SCREEN_RE.test(x.sh.name); }).map(function(x){ return x.sh.name; });
  return { kinds: kinds, sh: { name: 'SCREEN POSTS', pa: "'SCREEN POSTS'!$A$1:$E$" + fake.maxR, state: 'visible' }, sd: fake, label: 'Posts', virt: 1, map: map };
}
function itemKeys(item){ var L = item.L; return Object.keys(L.chk).filter(function(k){ return !L.chk[k].opt && (!item.gtab || gateRowOk(item, k.split(':')[0])); }).map(function(k){ return 'c' + k; }).concat(Object.keys(L.rowTap).map(function(r){ return 'r' + r; })); }
// measurements: big whole numbers with a small stacked fraction, like reading a tape
function measure(t){
  // several pieces on one line (1@ 19 1/2, 1@ 36 1/4): one piece per line, each kept whole, so a fraction never wraps away from its number
  var ps = String(t == null ? '' : t).split(/\s*,\s*(?=\d+\s*@)/);
  if (ps.length > 1) return ps.map(function(p){ return '<span class="pc">' + measure1(p) + '</span>'; }).join('');
  return measure1(t);
}
function measure1(t){
  return esc(t).replace(/(\d+)\s*\/\s*(\d+)/g, '<span class="fr"><sup>$1</sup><span class="sl">/</span><sub>$2</sub></span>')
    .replace(/(\d+)\s+(<span class="fr">)/g, '<span class="mw">$1 $2').replace(/(<span class="mw">[^]*?<\/sub><\/span>)/g, '$1</span>')
    .replace(/@\s*/g, '<span class="at">@</span>');
}
// units as entered in the field (INPUT tab), for the layout drawings
// a remake: only the rows (and boxes) of the chosen rail tags are kept
function remakeTrim(L, tags){
  if (L.hdr == null) return;
  var keep = function(r){ return r <= L.hdr || tags.indexOf(L.txt(r, L.cols[0]).trim()) >= 0; };
  L.rows = L.rows.filter(keep);
  Object.keys(L.chk).forEach(function(k){ if (!keep(+k.split(':')[0])) delete L.chk[k]; });
  Object.keys(L.rowTap || {}).forEach(function(r){ if (!keep(+r)) delete L.rowTap[r]; });
}
function remakeDone(rm){
  if (!remakes.some(function(x){ return x.id === rm.id; })) return;
  var before = remakes, last = cur && cur.lastKey, d = rmDone(); d[rm.id] = Date.now(); lsSet('shop-rm-done', d);
  remakes = rmApply(remakes); lsSet('shop-remakes', remakes);
  // a few seconds to take back a wrong last tap before it leaves the other tablets
  toastUndo('✓ Remake ' + rm.tags.join(', ') + ' done', function(){
    var q = rmDone(); delete q[rm.id]; lsSet('shop-rm-done', q); remakes = before; lsSet('shop-remakes', remakes);
    if (cur && cur.f.id === 'rm' + rm.id && last){ setTick(last, false); saveProg(); renderCur(); } else renderList(false); });
}
function unitOf(tag){ return String(tag == null ? '' : tag).trim().replace(/\.\d+$/, ''); }
function readUnits(sd){
  var mount = String(cellVal(sd, 7, 2) || 'Fascia'), out = {};
  for (var r = 20; r <= 119; r++){
    var tag = cellVal(sd, r, 1); if (tag == null || tag === '') continue;
    var g = function(c){ var v = cellVal(sd, r, c); return v == null ? '' : v; };
    var u = unitOf(tag); if (!out[u]) out[u] = { unit: u, mount: mount, secs: [] };
    out[u].secs.push({ tag: String(tag), l: String(g(2)), r: String(g(3)), fl: g(4), fr: g(5), len: g(6), mids: g(9), al: g(17), ar: g(18), ns: String(g(19)) });
  }
  return out;
}
// block height from INPUT: B13 is the block height (38 5/16 standard), D13 an override, D14 the list when units differ
var STD_BLOCK = 38.3125;
function fmt16(v){ var n = Math.round(v * 16), w = Math.floor(n / 16), f = n % 16, g = 16; while (f && f % 2 === 0){ f /= 2; g /= 2; } return w + (f ? ' ' + f + '/' + g : ''); }
// base plate codes in plain words: Cen = centred on the plate, Off = offset (post not centred), Rev = reverse offset.
// Plates: 4x4 for 2x2 posts. (3x2 posts are left out for now.)
function bpDesc(code){
  var c = String(code || '').trim(), size = '4x4';
  // base plate codes only (E-Off-L, Mid-Cen, EC-Cen…); fascia bracket codes (SFL, ECR, FCL…) and 3x2 posts are left alone
  if (!/^(E|EC|IC|Mid|Joint|T|W|6EP)-/i.test(c)) return '';
  var how = /-Rev-/i.test(c) ? 'reverse offset' : /-Off-/i.test(c) ? 'offset' : /-Cen\b/i.test(c) ? 'centred' : '';
  return size + ' plate' + (how ? ' · ' + how : '');
}
// a small top-down picture of the plate, the post on it, and which way the rail leaves (drawn to the shop drawings:
// 4" plate, 2" post, bolt holes 3/8" in; offset = post 1/4" from the outer edge, plate reaching in under the rail; Rev = flipped)
// corners: EC turns right with the run, IC turns left; joints run straight through. side = which end of the rail the code is on (L / R), when known
function bpIcon(code, side){
  var c = String(code || '').trim(), m = /^E-(Cen|Off|Rev)-(L|R)$/i.exec(c), mid = /^(Mid|Joint)-Cen$/i.test(c), cen = /-Cen$/i.test(c), cor = /^(EC|IC)-Cen$/i.exec(c);
  if (!m && !mid && !cen) return '';
  var X0 = 18, W = 64, P = 32, px = X0 + (W - P) / 2, rails = [];
  if (m){
    var k = m[1].toLowerCase(), left = m[2].toUpperCase() === 'L';   // L: rail runs off to the right of the post
    if (k === 'off') px = left ? X0 + 4 : X0 + W - 4 - P;
    if (k === 'rev') px = left ? X0 + W - 4 - P : X0 + 4;
    rails.push(left ? [px + P, 100] : [0, px]);
  } else if (mid) rails.push([0, px], [px + P, 100]);
  else if (cor){
    var right = cor[1].toUpperCase() === 'EC';
    // the run reads left to right: on a rail's R end the run arrives from the left and turns; on its L end it arrived from below (EC) or above (IC) and leaves to the right
    if (side === 'L') rails.push([px + P, 100], right ? ['v', 16 + P, 80] : ['v', -16, 16]);
    else rails.push([0, px], right ? ['v', 16 + P, 80] : ['v', -16, 16]);
  }
  var h = '<svg class="bpi' + (cor ? ' tall' : '') + '" viewBox="' + (cor ? '0 -16 100 96' : '0 0 100 64') + '" aria-hidden="true"><rect x="' + X0 + '" y="0.5" width="' + W + '" height="63" rx="3" fill="#E9E5DC" stroke="#5F5E5A" stroke-width="1.5"/>';
  [[X0 + 6, 6], [X0 + W - 6, 6], [X0 + 6, 58], [X0 + W - 6, 58]].forEach(function(o){ h += '<circle cx="' + o[0] + '" cy="' + o[1] + '" r="3" fill="none" stroke="#5F5E5A" stroke-width="1.3"/>'; });
  rails.forEach(function(r){ h += r[0] === 'v' ? '<line x1="50" y1="' + r[1] + '" x2="50" y2="' + r[2] + '" stroke="#2F5D50" stroke-width="8"/>' : '<line x1="' + r[0] + '" y1="32" x2="' + r[1] + '" y2="32" stroke="#2F5D50" stroke-width="8"/>'; });
  return h + '<rect x="' + px + '" y="16" width="' + P + '" height="' + P + '" fill="#1F1B17"/></svg>';
}
function topWords(t){ return isTop() ? String(t).replace(/bracketing/gi, function(w){ return w === w.toUpperCase() ? 'BASE PLATES' : 'Base plates'; }).replace(/^bracket code$/i, 'Base plate') : t; }
function isTop(){ return !!(cur && /^top/i.test(String(cur.mount || '').trim())); }
function readBlock(sd){
  var b13 = cellVal(sd, 13, 2), d13 = cellVal(sd, 13, 4), d14 = cellVal(sd, 14, 4);
  var num = function(v){ return typeof v === 'number' ? v : (v != null && String(v).trim() !== '' && !isNaN(+v) ? +v : null); };
  var list = d14 != null ? String(d14).trim() : '';
  if (list && !/^38\s+5\/16$/.test(list)) return { custom: true, text: list };
  var o = num(d13); if (o != null && Math.abs(o - STD_BLOCK) > 0.001) return { custom: true, text: fmt16(o) + '"' };
  var b = num(b13); if (b != null && Math.abs(b - STD_BLOCK) > 0.001) return { custom: true, text: fmt16(b) + '"' };
  return { custom: false };
}
function topRailsDone(){
  var it = cutItem(); if (!it) return false;
  var ks = Object.keys(it.L.chk).filter(function(k){ return /top rail/i.test(it.L.chk[k].head); }).map(function(k){ return it.sh.name + '|c' + k; });
  return ks.length > 0 && ks.every(function(k){ return cur.done[k]; });
}
// which kind of work a tick is: rail tags, blocking and bracketing are assembly; everything else is cutting
function tickKind(key){
  var sn = key.split('|')[0], rest = key.slice(sn.length + 1), it = cur.items.filter(function(x){ return x.sh.name === sn; })[0];
  if (!it || rest.charAt(0) !== 'c') return 'cut';
  var k = rest.slice(1), ck = it.L.chk[k];
  if (sn === 'CUT SHEET') return ck && /rail tag/i.test(ck.head) ? 'asm' : 'cut';
  if (SCREEN_RE.test(sn)) return ck && ck.head === 'Assembled' ? 'asm' : 'cut';
  if (sn === 'POST SHEET'){ var sc = sheetSections(it).filter(function(s){ return s.keys.indexOf(key) >= 0; })[0]; return sc && /^(block|bracket)/i.test(sc.label) ? 'asm' : 'cut'; }
  return 'cut';
}
function stamp(kind){ var a = kind === 'asm' ? (cur.tla = cur.tla || []) : (cur.tl = cur.tl || []); a.push(Date.now()); }
// Cut Sheet keys by column: Top rail + Channel boxes (cutting) and Rail tag boxes (assembly)
// mech screen jobs have no Cut Sheet: Cutting complete = every channel cut, post, bracket and angle box (not the per-post Post list);
// Assembly complete = every panel box on the Cuts tab. Signing off assembly sends the job to the weld tablet (weld-on brackets).
function mechItems(){ return cur ? cur.items.filter(function(x){ return /^MECH /.test(x.sh.name); }) : []; }
function mechKeys(kind){ var out = [];
  mechItems().forEach(function(it){ Object.keys(it.L.chk).forEach(function(k){ var h = it.L.chk[k].head || '', asm = it.sh.name === 'MECH CUTS' && /^panel$/i.test(h);
    if (it.sh.name === 'MECH POSTS' && /^bracket$/i.test(h)) return;
    if (asm === (kind === 'asm')) out.push(it.sh.name + '|c' + k); }); });
  return out; }
function screenItems(){ return cur ? cur.items.filter(function(x){ return SCREEN_RE.test(x.sh.name) || x.virt; }) : []; }
function cutKeys(kind){
  var it = cutItem();
  // security gates: every Gate cuts box is cutting; Assembly complete (the gate built) is offered once cutting is signed off
  if (!it && gateJob()){ var gi = cur.items.filter(function(x){ return x.sh.name === 'GATE CUTS'; })[0]; return Object.keys(gi.L.chk).map(function(k){ return 'GATE CUTS|c' + k; }); }
  if (!it && mechItems().length) return mechKeys(kind);
  if (!it && scrOnly()) return scrOnlyKeys(kind);
  if (!it){
    var out = []; screenItems().forEach(function(si){ Object.keys(si.L.chk).forEach(function(k){ var asm = si.L.chk[k].head === 'Assembled'; if (asm === (kind === 'asm')) out.push(si.sh.name + '|c' + k); }); });
    return out;
  }
  // pickets are tracked on their own tab and don't hold up Cutting complete
  return Object.keys(it.L.chk).filter(function(k){ var h = it.L.chk[k].head; return kind === 'asm' ? /rail tag/i.test(h) : /top rail|channel/i.test(h); }).map(function(k){ return it.sh.name + '|c' + k; });
}
// welding: one box per rail tag on the Cut Sheet, kept by tag ('W|201.1') in the weld record
function weldRows(it){
  if (!it || !WELD_BOXES) return [];
  var L = it.L, seen = {}, out = [];
  Object.keys(L.chk).forEach(function(k){
    var ck = L.chk[k]; if (!/rail tag/i.test(ck.head)) return;
    var r = +k.split(':')[0], tag = L.txt(r, ck.left); if (!tag || seen[tag]) return;
    seen[tag] = 1; out.push({ row: r, tag: tag, key: 'W|' + tag });
  });
  return out.sort(function(a, b){ return a.row - b.row; });
}
function weldKeys(){ return weldRows(cutItem()).map(function(x){ return x.key; }); }
function weldAll(){ if (!WELD_BOXES) return true; var ks = weldKeys(); return ks.length > 0 && ks.every(function(k){ return cur.w.done[k]; }); }
function allDone(keys){ return keys.length > 0 && keys.every(function(k){ return cur.done[k]; }); }
function postsCutDone(){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'POST SHEET'; })[0], sc = it && sheetSections(it).filter(function(s){ return s.label === 'Posts cut'; })[0];
  return !!(sc && sc.keys.every(function(k){ return cur.done[k]; }));
}
function blockCheck(was){
  if (!was && postsCutDone() && cur.block && cur.block.custom)
    alertBox('<b class="big">Custom block height</b>This job’s blocks are <b>' + esc(cur.block.text) + '</b>. Mount the blocks at this height.');
}
function alertBox(html){
  var m = el('modal'), no = el('modalNo'), yes = el('modalYes'), t = el('modalText');
  t.innerHTML = html; el('modalInput').hidden = true; no.hidden = true; var yt = yes.textContent; yes.textContent = 'Got it'; m.classList.add('alert'); m.hidden = false;
  yes.onclick = function(){ m.hidden = true; no.hidden = false; yes.textContent = yt; m.classList.remove('alert'); };
}
// the sort bar sits in the Cut Sheet itself, just above the Rail tag / ✓ / Top rail heading row
function sortBarHtml(){
  var sbtn = function(o){ return '<button type="button" class="sbtn' + ((cur.sort || '') === o[0] ? ' on' : '') + '" data-sort="' + o[0] + '" aria-pressed="' + ((cur.sort || '') === o[0]) + '">' + o[1] + '</button>'; };
  // one compact line: Unit Order · Top rail [Longest|Shortest] · Channel [Longest|Shortest] · Optimal Cut
  var seg = function(lab, a, b){ return '<span class="sseg"><span class="sgl">' + lab + '</span>' + sbtn(a) + sbtn(b) + '</span>'; };
  var ci = cutItem(), noTR = isFenceJob() && !(ci && ci.L.cols.some(function(c){ return /^top rail$/i.test(ci.L.txt(ci.L.hdr, c)); }));
  return '<div class="sortbar' + (isFenceJob() ? ' fsort' : '') + '"><span class="slab">Sort</span>' + sbtn(['', 'Unit Order']) + (noTR ? '' : seg('Top rail', ['long', 'Longest'], ['short', 'Shortest'])) +
    seg('Channel', ['clong', 'Longest'], ['cshort', 'Shortest']) + sbtn(['opt', 'Optimal Cut']) + pkHtml() + '</div>';
}
// fence jobs: one job-wide "Pickets Cut" YES / NO beside the sort buttons, so Ian can see if the pickets are done.
// It's synced like a tick but isn't needed for Cutting / Assembly complete (Ian sometimes cuts them as he welds).
var PK_KEY = 'FENCE|pickets';
function isFenceJob(){ var it = cur && cutItem(); return !!(it && it.L && it.L.fence); }
function pkHtml(){
  if (!isFenceJob()) return '';
  var on = !!cur.done[PK_KEY], b = function(v, t){ var sel = (v === '1') === on; return '<button type="button" class="sbtn' + (sel ? ' on' + (v === '1' ? '' : ' pkno') : '') + '" data-pk="' + v + '" aria-pressed="' + sel + '">' + t + '</button>'; };
  return '<span class="sseg pkseg"><span class="sgl">Pickets Cut</span>' + b('1', 'YES') + b('0', 'NO') + '</span>';
}
// Optimal Cut: packs top rails onto 25' (300") sticks with a 1/8" kerf per cut, filling each stick as full as it can
// (exact best fill per stick, in 1/16ths), most-full sticks first. Returns [{ rows, used, off }] plus any piece too long for a stick.
var STICK = 300, KERF = 0.125;
function packSticks(items){
  // same rule as the cost sheet's STICK CALC: every piece takes its length + 1/8" kerf, out of a 300" stick
  var U = 16, cap = STICK * U, left = items.filter(function(it){ return it.len > 0 && it.len <= STICK; }), out = [];
  var tooLong = items.filter(function(it){ return it.len > STICK; });
  while (left.length){
    var w = left.map(function(it){ return Math.ceil((it.len + KERF) * U - 1e-6); });
    // reach[t] = the piece that first made total t (pieces taken once each); prev[t] = the total before it
    var reach = new Int16Array(cap + 1).fill(-1), prev = new Int32Array(cap + 1).fill(-1); reach[0] = 9999;
    for (var i = 0; i < left.length; i++) for (var t = cap; t >= w[i]; t--) if (reach[t] < 0 && reach[t - w[i]] >= 0 && reach[t - w[i]] !== i){ reach[t] = i; prev[t] = t - w[i]; }
    var tot = cap; while (tot > 0 && reach[tot] < 0) tot--;
    var pick = []; for (var x = tot; x > 0; x = prev[x]) pick.push(reach[x]);
    if (!pick.length) pick = [0];
    var picked = pick.map(function(i){ return left[i]; }).sort(function(a, b){ return b.len - a.len || a.row - b.row; });
    out.push(stickOf(picked));
    left = left.filter(function(it, i){ return pick.indexOf(i) < 0; });
  }
  // never more sticks than the cost sheet's first-fit count: if first-fit somehow does better, use its layout
  var ffd = [], fit = items.filter(function(it){ return it.len > 0 && it.len <= STICK; }).slice().sort(function(a, b){ return b.len - a.len || a.row - b.row; });
  fit.forEach(function(it){ var need = it.len + KERF, bin = ffd.filter(function(b){ return b.room >= need - 1e-9; })[0]; if (!bin){ bin = { room: STICK, items: [] }; ffd.push(bin); } bin.room -= need; bin.items.push(it); });
  if (ffd.length < out.length) out = ffd.map(function(b){ return stickOf(b.items); });
  return { sticks: out, tooLong: tooLong };
}
function stickOf(items){
  var used = items.reduce(function(a, it){ return a + it.len; }, 0) + KERF * Math.max(0, items.length - 1);
  return { items: items, used: used, off: Math.max(0, STICK - used - (STICK - used > 0 ? KERF : 0)) };
}
function fmtIn(x){
  var w = Math.floor(x + 1e-9), n = Math.round((x - w) * 16); if (n === 16){ w++; n = 0; }
  if (!n) return w + '"'; var d = 16; while (n % 2 === 0){ n /= 2; d /= 2; } return (w ? w + ' ' : '') + n + '/' + d + '"';
}
// unit layouts start closed, except on the weld tablet for top mount jobs (where the base plate orientation matters)
function layOpen(unit){ return cur.open[unit] == null ? (WELD && isTop()) : !!cur.open[unit]; }
function layoutRow(unit, ncols){
  var u = cur && cur.units[unit]; if (!u) return '';
  var on = layOpen(unit);
  var h = '<tr class="unitbar"><td colspan="' + ncols + '"><div class="ubrow"><button type="button" class="laybtn" data-unit="' + esc(unit) + '" aria-expanded="' + on + '"><span class="lb' + (on ? ' on' : '') + '">' + (on ? '✓' : '') + '</span>Unit ' + esc(unit) + ' layout</button>' + (unit !== 'Fence' ? '<button type="button" class="laybtn l3d" data-u3d="' + esc(unit) + '"><span class="lb3">3D</span>See it in 3D</button>' : '') + '</div></td></tr>';
  if (on){ var svg = ''; try { svg = LAY.svg(u); } catch (e) { svg = '<div class="legend">Couldn’t draw this unit.</div>'; } h += '<tr class="layrow"><td colspan="' + ncols + '"><div class="layout">' + svg + '</div></td></tr>'; }
  return h;
}
// numbered sections on a sheet (1 · Post cutting, 2 · Blocking, 3 · Bracketing): each heading gets one box that ticks that section only.
// A section stops at the first blank row or the next numbered heading; Post cutting also stops at anything about blocking or bracketing.
var SEC_RE = /^\d+\s*[·.\-]\s*[A-Za-z]/;
function sheetSections(item){
  if (!item) return [];
  var L = item.L, out = [], curS = null;
  var rowTxt = function(r){ return L.cols.map(function(c){ return L.txt(r, c); }).join(' ').trim(); };
  L.rows.forEach(function(r){
    var t0 = L.txt(r, L.cols[0]), t = rowTxt(r);
    if (SEC_RE.test(t0)){ var name = t0.replace(/^\d+\s*[·.\-]\s*/, '').trim(); curS = { row: r, name: name, post: /post cutting/i.test(name), end: Infinity }; out.push(curS); return; }
    if (!curS || curS.end !== Infinity) return;
    var hdr = L.cols.some(function(c){ return L.txt(r, c) === '✓'; });
    if (!t || (curS.post && !hdr && /block|bracket/i.test(t))) curS.end = r;
  });
  return out.map(function(sc){
    var keys = Object.keys(L.chk).filter(function(k){ var r = +k.split(':')[0]; return r > sc.row && r < sc.end; }).map(function(k){ return item.sh.name + '|c' + k; });
    var nm = sc.name.toLowerCase(), label = sc.post ? 'Posts cut' : (nm.charAt(0).toUpperCase() + nm.slice(1) + ' done');
    return { row: sc.row, keys: keys, label: label };
  }).filter(function(sc){ return sc.keys.length; });
}
// ---------- Assembly tab (Shop Cuts): one row per rail with its end codes and length; the box is the Cuts sheet's rail-tag box ----------
function addAsmTab(items){
  var i = -1; items.forEach(function(it, k){ if (i < 0 && it.sh.name === 'CUT SHEET' && it.L && !it.L.fence && !it.mech) i = k; }); if (i < 0) return;
  var ct = items[i]; if (items[i + 1] && items[i + 1].pickets) i++; if (!Object.keys(ct.L.chk).some(function(k){ return /rail tag/i.test(ct.L.chk[k].head || ''); })) return;
  items.splice(i + 1, 0, { sh: { name: 'ASSEMBLY', state: 'visible', pa: '' }, sd: { cells: {}, hr: {}, hc: {}, w: {}, merges: [], maxR: 0, maxC: 0 }, label: 'Assembly', asmTab: 1, virt: 1,
    L: { rows: [], cols: [], chk: {}, rowTap: {}, txt: function(){ return ''; }, hdr: null } });
}
function asmKeys(){
  var ct = cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (!ct) return [];
  return Object.keys(ct.L.chk).filter(function(k){ return /rail tag/i.test(ct.L.chk[k].head || ''); }).map(function(k){ var r = +k.split(':')[0];
    return { key: 'CUT SHEET|c' + k, r: r, tag: String(ct.L.txt(r, ct.L.cols[0]) || '').trim(), it: ct }; }).filter(function(x){ return x.tag; }).sort(function(a, b){ return a.r - b.r; });
}
// the Cuts tab's sort order for the rail rows (Unit Order, top rail or channel longest/shortest, Optimal Cut), for the Assembly tab to follow
function cutSortRows(it){
  var L = it.L, sd = it.sd; if (!cur.sort || L.hdr == null) return null;
  var byCh = /^c/.test(cur.sort), shortFirst = /short$/.test(cur.sort);
  var sortC = L.cols.filter(function(c){ return (byCh ? /channel/i : /top rail/i).test(L.txt(L.hdr, c)); })[0]; if (sortC == null) return null;
  var isRail = function(r){ return r > L.hdr && /^\S+\.\d+$/.test(L.txt(r, L.cols[0])); };
  var len = function(r){ var x = sd.cells[r + ':' + sortC], v = x ? x.v : null;
    if (!byCh){ if (typeof v === 'number') return v; var m = /(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?/.exec(String(v == null ? '' : v)); return m ? +m[1] + (m[2] ? m[2] / m[3] : 0) : -1; }
    var t = String(v == null ? '' : v), re = /\d+\s*@\s*(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?/g, mm, best = -1;
    while ((mm = re.exec(t))) best = Math.max(best, +mm[1] + (mm[2] ? mm[2] / mm[3] : 0)); if (best < 0 && typeof v === 'number') best = v; return best; };
  if (cur.sort === 'opt'){ var pk = packSticks(L.rows.filter(isRail).map(function(r){ return { row: r, len: len(r) }; })), out = [];
    pk.sticks.forEach(function(st){ st.items.forEach(function(x){ out.push(x.row); }); }); pk.tooLong.forEach(function(x){ out.push(x.row); });
    L.rows.filter(isRail).forEach(function(r){ if (out.indexOf(r) < 0) out.push(r); }); return out; }
  return L.rows.filter(isRail).sort(function(a, b){ var la = len(a), lb = len(b); if (la < 0 || lb < 0) return (lb - la) || a - b; return shortFirst ? la - lb || a - b : lb - la || a - b; });
}
function asmHtml(){
  var ks = asmKeys(), sec = {}; Object.keys(cur.units || {}).forEach(function(u){ cur.units[u].secs.forEach(function(x){ sec[x.tag] = x; }); });
  var lenTxt = function(v){ var n = cpNum(v); return n ? fmt16(n) : String(v || ''); };
  // what each end gets, in the cut sheet's own words (Open, Cap, Cor, InCor, Joint…), from its Left and Right columns (Matt, 18 Dec)
  var ct = ks.length ? ks[0].it : null, lc = null, rc = null;
  if (ct && ct.L.hdr != null) ct.L.cols.forEach(function(c){ var t = String(ct.L.txt(ct.L.hdr, c) || '').trim(); if (/^left$/i.test(t)) lc = c; if (/^right$/i.test(t)) rc = c; });
  // Left / Right show the post on each end (DFL, SFR, CJ…) from the cut sheet's L Post / R Post columns (Matt, 23 Dec); no post shows the end in grey
  var lpc = null, rpc = null; if (ct && ct.L.hdr != null) ct.L.cols.forEach(function(c){ var t = String(ct.L.txt(ct.L.hdr, c) || '').trim(); if (/^l(eft)?\.?\s*post$/i.test(t)) lpc = c; if (/^r(ight)?\.?\s*post$/i.test(t)) rpc = c; });
  // the job's colour, from the cut sheet header (Colour · Carbon Black)
  var colour = ''; if (ct && ct.sd) for (var cr = 1; cr <= (ct.L.hdr || 10) && !colour; cr++) for (var cc = 1; cc <= 14; cc++){ if (!/^colou?r$/i.test(String(cellVal(ct.sd, cr, cc) || '').trim())) continue; for (var cc2 = cc + 1; cc2 <= cc + 4; cc2++){ var cv0 = String(cellVal(ct.sd, cr, cc2) || '').trim(); if (cv0){ colour = cv0; break; } } break; }
  var cpF = cur.items.filter(function(x){ return x.cpFake; })[0], cpR = {}; if (cpF) customRails(cpF.sd).forEach(function(rl){ cpR[String(rl.tag)] = rl; });
  // same sort as the Cuts tab (Matt, 18 Dec): the bar is shared, so picking a sort here sorts Cuts too
  // the Top rail and Channels cut columns, so Assembly shows the same cut lengths as the Cuts tab (Matt, 21 Dec)
  var trc = null, chc = null; if (ct) Object.keys(ct.L.chk).forEach(function(k){ var hd = ct.L.chk[k].head, c = ct.L.chk[k].left; if (trc == null && /top rail/i.test(hd)) trc = c; if (chc == null && /channel/i.test(hd)) chc = c; });
  // channel length without the count (they're almost always all the same in a rail); different lengths are all listed
  var chLen = function(t){ var out = []; String(t || '').split(/[,;\n]+/).forEach(function(pt){ pt = pt.split(/·|hole/i)[0].replace(/^\s*\d+\s*[@x×]\s*/i, '').trim(); if (pt && out.indexOf(pt) < 0) out.push(pt); }); return out; };
  // red text notes on the cut sheet show on Assembly too (Matt, 22 Dec): above the table, or under the rail when the note is on that rail's row
  var redTop = [], redRail = {}, railRow = {}; ks.forEach(function(x){ railRow[x.r] = 1; });
  if (ct && ct.sd && cur.book) Object.keys(ct.sd.cells).sort(function(a, b){ var p = a.split(':'), q = b.split(':'); return p[0] - q[0] || p[1] - q[1]; }).forEach(function(k){
    var cell = ct.sd.cells[k], xf = cell && cur.book.st.xfs[cell.s], f = xf && cur.book.st.fonts[xf.font], m = f && /^FF([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/i.exec(f.rgb || '');
    if (!m || parseInt(m[1], 16) < 0x99 || parseInt(m[2], 16) > 0x60 || parseInt(m[3], 16) > 0x60) return;
    var t = String(show(cur.book, cell) || '').trim(), r = +k.split(':')[0]; if (!/[a-z]{3}/i.test(t)) return;
    if (railRow[r]) (redRail[r] = redRail[r] || []).push(t); else redTop.push(t); });
  var so = ct ? cutSortRows(ct) : null; if (so) ks.sort(function(a, b){ var i = so.indexOf(a.r), j = so.indexOf(b.r); return (i < 0 ? 1e6 : i) - (j < 0 ? 1e6 : j) || a.r - b.r; });
  var ANC = 6 + (lpc != null ? 1 : 0) + (rpc != null ? 1 : 0);
  var h = (colour ? '<div class="asmcol">Colour <b>' + esc(colour) + '</b></div>' : '') + redTop.map(function(t){ return '<div class="asmnote">' + esc(t) + '</div>'; }).join('') + '<table class="sheet asmtab"><tr class="sortrow"><td colspan="' + ANC + '">' + sortBarHtml() + '</td></tr><tr class="hdr"><td class="c b">Rail</td><td class="c b">' + (lpc != null ? 'Left post' : 'Left') + '</td>' + (lpc != null ? '<td class="c b">Setback</td>' : '') + '<td class="c b">' + (rpc != null ? 'Right post' : 'Right') + '</td>' + (rpc != null ? '<td class="c b">Setback</td>' : '') + '<td class="c b">Top rail</td><td class="c b">Channel</td><td class="c b">Assembled</td></tr>';
  ks.forEach(function(x, i){ var s2 = sec[x.tag] || {}, on = !!cur.done[x.key];
    var le = lc ? String(ct.L.txt(x.r, lc) || '').trim() : '', re = rc ? String(ct.L.txt(x.r, rc) || '').trim() : '';
    if (!le && !re){ le = s2.l || ''; re = s2.r || ''; }
    var trv = trc != null ? String(ct.L.txt(x.r, trc) || '').trim() : '', chv = chc != null ? chLen(ct.L.txt(x.r, chc)) : [];
    // a number in Left/Right is a measurement the cut sheet gives for that end (a W wall gap, an F end's 1 3/4): show it with the rail's own end code (Matt, 18 Dec)
    var postCell = function(pc, endTxt){ if (pc == null) return esc(endTxt || '—'); var v = String(ct.L.txt(x.r, pc) || '').trim(); if (/^see custom/i.test(v)) v = 'Custom';
      if (v && v !== '—' && v !== '-') return esc(v); return '<span class="asmnop">No post</span>'; };
    var wl = function(t, code){ t = String(t || '').replace(/\s+/g, ' ').trim(); if (!(/^\d+(\.\d+)?$/.test(t) || /^\d+\s+\d+\/\d+$/.test(t) || /^\d+\/\d+$/.test(t))) return t; return fmt16(cpNum(t)); }; le = wl(le, s2.l); re = wl(re, s2.r);   // just the number, no F or Wall (Matt, 23 Dec)   // F ends: bracket code with the post setback, F 1 3/4 (Matt, 18 Dec)   // a wall end shows its gap (2.25)
    h += '<tr' + (i % 2 ? ' class="alt"' : '') + '><td class="c b asmtag">' + esc(x.tag) + '</td><td class="c b">' + postCell(lpc, le) + '</td>' + (lpc != null ? '<td class="c b asmsb">' + (/^\d/.test(le) ? measure(le) : esc(le || '—')) + '</td>' : '') + '<td class="c b">' + postCell(rpc, re) + '</td>' + (rpc != null ? '<td class="c b asmsb">' + (/^\d/.test(re) ? measure(re) : esc(re || '—')) + '</td>' : '') + '<td class="c b">' + (trv ? measure(lenTxt(trv)) : '—') + '</td><td class="c b">' + (chv.length ? chv.map(function(v){ return measure(lenTxt(v)); }).join('<br>') : '—') + '</td>' +
      '<td class="chk' + (on ? ' on' : '') + '" data-key="' + esc(x.key) + '"><span class="box" role="checkbox" aria-checked="' + on + '" aria-label="Assembled">✓</span></td></tr>';
    if (redRail[x.r]) h += '<tr class="asmrn"><td colspan="' + ANC + '">' + redRail[x.r].map(esc).join('<br>') + '</td></tr>';
    // the custom posts box folds to one line once the rail is ticked assembled (Matt, 18 Dec); tap the line to open it again
    if (cpR[x.tag]){ var rw = cpInlineRow(cpR[x.tag], ANC, cur.done, true); if (on){ var n = cpR[x.tag].posts.length; rw = rw.replace('<div class="cpinw"><div class="cpinh">Custom posts · rail ' + esc(x.tag) + '</div>', '<details class="cpinw cpfold"><summary class="cpinh">Custom posts · rail ' + esc(x.tag) + ' · ' + n + ' post' + (n === 1 ? '' : 's') + '</summary>').replace('</table></div></td></tr>', '</table></details></td></tr>'); } h += rw; } });
  return h + '</table>';
}
// a rail's custom posts as a small table under its row on the Cuts tab: cut, blocks and bracket, ticked with the same keys as the Posts tab
function cpInlineRow(rl, nc, done, look){
  var fas = cur.items.some(function(x){ return x.cpFake && x.sd.maxC >= 10; }), cp = 'CUSTOM POST CUT|c';
  var box = function(k){ var on = !!done[k]; if (look) return ''; return '<td class="chk' + (on ? ' on' : '') + '" data-key="' + esc(k) + '"><span class="box" role="checkbox" aria-checked="' + on + '" aria-label="Done">✓</span></td>'; };
  // blocks: a Left column and a Right column, the 2nd block (higher up the post) under the 1st, tagged 2nd (Matt, 18 Dec)
  var side = function(a, b){ if (!a && !b) return '<span class="blkno">—</span>'; return '<div class="blkc">' + (a ? '<div>' + measure(fmt16(a)) + '</div>' : '<div><span class="blkno">—</span></div>') + (b ? '<div class="b2"><small>2nd</small>' + measure(fmt16(b)) + '</div>' : '') + '</div>'; };
  var h = '<tr class="cpin"><td colspan="' + nc + '"><div class="cpinw"><div class="cpinh">Custom posts · rail ' + esc(rl.tag) + '</div><table class="cpint"><tr><th>Post</th><th>Type</th><th>Post cut</th>' + (look ? '' : '<th>✓</th>') + '<th>Left block</th><th>Right block</th>' + (look ? '' : '<th>✓</th>') + (fas ? '<th>Bracket</th>' + (look ? '' : '<th>✓</th>') : '') + '</tr>';
  rl.posts.forEach(function(p){ h += '<tr><td><b>' + esc(p.n) + '</b><small>' + esc(p.pos) + '</small></td><td><b>' + esc(p.type) + '</b></td><td><b>' + (p.cut ? measure(fmt16(p.cut)) : '—') + '</b></td>' + box(cp + p.row + ':5') +
    '<td>' + side(p.bl, p.bl2) + '</td><td>' + side(p.br, p.br2) + '</td>' + box(cp + p.row + ':8') + (fas ? '<td><b>' + esc(fasBracket(p.type, p.so, p.dfsf, p.bht).label + (p.so ? ' · ' + fmtIn(p.so) + ' standoff' : '') + (p.bkTop ? ' · top ' + fmtIn(p.bkTop) + ' down' : '')) + '</b></td>' + box(cp + p.row + ':10') : '') + '</tr>'; });
  return h + '</table></div></td></tr>';
}
function renderSheet(book, item, done){
  var L = item.L, sd = item.sd, sh = item.sh, pre = sh.name + '|';
  if (item.asmTab) return asmHtml();
  if (item.pickets) return pkTabHtml(item, done);
  if (item.gates) return gateDrawHtml(item);
  // Shop Cuts with an Assembly tab: the rail-tag box moves there, so the Cuts table drops that column (Matt, 18 Dec)
  var asmHide = !WELD && sh.name === 'CUT SHEET' && cur && cur.items.some(function(x){ return x.asmTab; });
  if (asmHide){ var ac = {}; Object.keys(L.chk).forEach(function(k){ if (/rail tag/i.test(L.chk[k].head || '')) ac[+k.split(':')[1]] = 1; }); L = Object.assign({}, L, { cols: L.cols.filter(function(c){ return !ac[c]; }) }); }
  // custom posts listed right under their rail on the Cuts tab, with the same boxes as the Posts tab (Matt, 18 Dec)
  var cpIn = {}; if (!WELD && sh.name === 'CUT SHEET' && cur){ var cpF = cur.items.filter(function(x){ return x.cpFake; })[0], scT = item.scrTags || [];
    if (cpF) customRails(cpF.sd).forEach(function(rl){ if (scT.indexOf(String(rl.tag)) < 0) cpIn[String(rl.tag)] = rl; }); }
  if (sh.name === 'GATE CUTS'){ var gh = gateCutsHtml(item, done); if (gh) return gh; }
  var vis = {}; L.rows.forEach(function(r, i){ vis['r' + r] = i; }); L.cols.forEach(function(c, i){ vis['c' + c] = i; });
  var skip = {}, span = {};
  sd.merges.forEach(function(m){
    if (vis['r' + m.r1] == null || vis['c' + m.c1] == null) return;
    var rs = L.rows.filter(function(r){ return r >= m.r1 && r <= m.r2; }).length, cs = L.cols.filter(function(c){ return c >= m.c1 && c <= m.c2; }).length;
    span[m.r1 + ':' + m.c1] = { rs: rs, cs: cs };
    L.rows.forEach(function(r){ L.cols.forEach(function(c){ if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && !(r === m.r1 && c === m.c1)) skip[r + ':' + c] = 1; }); });
  });
  var scr = SCREEN_RE.test(sh.name) && L.hdr != null;
  var rmk = cur && cur.f.remake && sh.name === 'CUT SHEET' ? cur.f.remake : null;
  var h = (rmk ? '<div class="rmbanner"><b>↻ Remake · ' + esc(rmk.tags.join(', ')) + '</b>' + (rmk.note ? '<span>' + esc(rmk.note) + '</span>' : '') + '</div>' : '') + (scr ? screenHead(item) : '') + (L.fence ? fenceHead(book, item) : '') + (WELD && isTop() && /^(CUT SHEET|POST SHEET)$/.test(sh.name) ? '<div class="bpnote"><b>Top mount · weld-on base plates</b><span class="bpkey"><i>Cen</i> centred on the plate · <i>Off</i> offset: post at the outer end, plate reaches in under the rail · <i>Rev</i> reverse offset: plate sticks out past the end · <i>L / R</i> left / right end of the rail · <i>EC</i> corner turns right with the run, <i>IC</i> turns left · 4x4 plates for 2x2 posts</span>' + (sh.name === 'POST SHEET' ? 'Post lengths are in section 1. The plates to weld, and how many of each, are under Base plates. The Cuts tab shows which plate goes on each rail end.' : 'The L Post and R Post columns show which base plate goes on each end of the rail. The Posts tab has the post lengths and the plate totals.') + '</div>' : '') + '<table class="sheet' + (L.fence ? ' fence' : '') + (sh.name === 'CUT SHEET' && !L.fence ? ' railcut' : '') + (item.mech ? ' mechcut' : '') + (sh.name === 'MECH POSTS' ? ' mechpost' : '') + '">';
  var isCut = sh.name === 'CUT SHEET' && cur && Object.keys(cur.units || {}).length, lastUnit = null;
  var hiSheet = /^(COVER|POST SHEET)$/.test(sh.name);
  // Cut Sheet: a black line between the float lengths (Left / Right) and the posts (L Post …), so the two groups read apart
  var divC = sh.name === 'CUT SHEET' && L.hdr != null ? L.cols.filter(function(c){ return /^l\s*post$/i.test(L.txt(L.hdr, c).trim()); })[0] : null;
  var secs = {}; sheetSections(item).forEach(function(sc){ secs[sc.row] = sc; });
  // floating rails (Non-Sub = Yes on INPUT): rail tag in bold red, same as the Excel cut sheet
  var floatTag = {}; if (sh.name === 'CUT SHEET' && cur) Object.keys(cur.units || {}).forEach(function(u){ cur.units[u].secs.forEach(function(s){ if (/^yes$/i.test(String(s.ns).trim())) floatTag[String(s.tag).trim()] = 1; }); });
  // Shop Welds: a Weld box in front of every rail tag; the shop's own boxes are shown small and can't be changed here
  var wmap = {}, wcol = false; if (WELD && sh.name === 'CUT SHEET' && cur) weldRows(item).forEach(function(x){ wmap[x.row] = x.key; wcol = true; });
  var tapBox = sh.name === 'SLEEVES' && Object.keys(L.rowTap || {}).length > 0;   // Angles (sleeve cut list): a visible box at the end of each row
  var NC = L.cols.length + (wcol ? 1 : 0) + (tapBox ? 1 : 0);
  // Shop Welds, top mount jobs: the base plate codes stand out (L Post / R Post on the Cut Sheet, the plate list on the Post Sheet)
  var bpC = {}, bpFrom = Infinity, bpTo = Infinity;
  if (WELD && isTop()){
    if (sh.name === 'CUT SHEET' && L.hdr != null) L.cols.forEach(function(c){ if (/^[lr]\s*post$/i.test(L.txt(L.hdr, c).trim())) bpC[c] = L.txt(L.hdr, c).trim().charAt(0).toUpperCase(); });
    if (sh.name === 'POST SHEET') L.rows.forEach(function(r){ var t0 = L.txt(r, L.cols[0]); if (SEC_RE.test(t0)){ bpFrom = /bracket|plate/i.test(t0) ? r : Infinity; bpTo = Infinity; } else if (r > bpFrom && bpTo === Infinity && !t0) bpTo = r; });
  }
  // sorted by top rail: rail rows reordered, every unit layout moved to the bottom in unit order
  var order = L.rows, sorted = false, unitsInOrder = [], stickHead = {};
  if (isCut && L.hdr != null){
    L.rows.forEach(function(r){ var tg = L.txt(r, L.cols[0]); if (r > L.hdr && /^\S+\.\d+$/.test(tg)){ var un = unitOf(tg); if (unitsInOrder.indexOf(un) < 0) unitsInOrder.push(un); } });
    var byCh = /^c/.test(cur.sort || ''), shortFirst = /short$/.test(cur.sort || '');
    var sortC = L.cols.filter(function(c){ return (byCh ? /channel/i : /top rail/i).test(L.txt(L.hdr, c)); })[0];
    if (cur.sort && sortC != null){
      var isRail = function(r){ return r > L.hdr && /^\S+\.\d+$/.test(L.txt(r, L.cols[0])); };
      // top rail: the one length; channels ("2@ 45 3/16" or "1@ 4, 3@ 39 5/16, …"): the longest piece on the line
      var len = function(r){
        var x = sd.cells[r + ':' + sortC], v = x ? x.v : null;
        if (!byCh){ if (typeof v === 'number') return v; var m = /(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?/.exec(String(v == null ? '' : v)); return m ? +m[1] + (m[2] ? m[2] / m[3] : 0) : -1; }
        var t = String(v == null ? '' : v), re = /\d+\s*@\s*(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?/g, mm, best = -1;
        while ((mm = re.exec(t))) best = Math.max(best, +mm[1] + (mm[2] ? mm[2] / mm[3] : 0));
        if (best < 0 && typeof v === 'number') best = v;
        return best;
      };
      var rails;
      if (cur.sort === 'opt'){
        var pk = packSticks(L.rows.filter(isRail).map(function(r){ return { row: r, len: len(r) }; }));
        rails = []; var nS = pk.sticks.length;
        pk.sticks.forEach(function(st, i){
          stickHead[st.items[0].row] = '<span class="sk">Stick ' + (i + 1) + ' of ' + nS + '</span>' + st.items.length + ' cut' + (st.items.length === 1 ? '' : 's') + ' · ' + (st.off < 1 / 16 ? 'no offcut' : 'offcut ' + fmtIn(Math.floor(st.off * 16) / 16));
          st.items.forEach(function(it){ rails.push(it.row); });
        });
        if (pk.tooLong.length){ stickHead[pk.tooLong[0].row] = '<span class="sk warn">Longer than 25\'</span>' + pk.tooLong.length + ' piece' + (pk.tooLong.length === 1 ? '' : 's') + ' · check with the office'; pk.tooLong.forEach(function(it){ rails.push(it.row); }); }
        L.rows.filter(isRail).forEach(function(r){ if (rails.indexOf(r) < 0) rails.push(r); });   // no top rail length: at the end
      } else rails = L.rows.filter(isRail).sort(function(a, b){ var la = len(a), lb = len(b); if (la < 0 || lb < 0) return (lb - la) || a - b; return shortFirst ? la - lb || a - b : lb - la || a - b; });
      order = L.rows.filter(function(r){ return r <= L.hdr; }).concat(rails, L.rows.filter(function(r){ return r > L.hdr && !isRail(r); }));
      sorted = true;
    }
  }
  // Posts tab: custom post cutting goes right under post cutting, custom blocking under blocking, custom bracketing under bracketing
  var cpP = sh.name === 'POST SHEET' && !item.fence ? customPostRows(L.cols.length) : null, cpK = '';
  var cpKind = function(t){ return /block/i.test(t) ? 'block' : /bracket/i.test(t) ? 'bracket' : /cut/i.test(t) ? 'cut' : ''; };
  var cpOut = function(){ if (cpP && cpK && cpP[cpK]){ h += cpP[cpK]; cpP[cpK] = ''; } };
  order.forEach(function(r){
    if (cpP){ var t0 = String(L.txt(r, L.cols[0]) || '');
      if (/^custom posts$/i.test(t0.trim())) return;
      if (/^\d+\s*[·.\-]\s*[A-Za-z]/.test(t0)){ cpOut(); cpK = cpKind(t0); } }
    if ((scr || L.fence) && r < L.hdr) return;   // privacy screens: the top block is shown as the summary above the table
    if (isCut && !sorted && L.hdr != null && r > L.hdr){
      var tg = L.txt(r, L.cols[0]), un = /^\S+\.\d+$/.test(tg) ? unitOf(tg) : null;
      if (un && un !== lastUnit){ h += layoutRow(un, NC); lastUnit = un; }
    }
    if (L.scrRow && L.scrRow[r]){ h += '<tr class="scrrail">' + (wcol ? '<td></td>' : '') + '<td class="c b scrtag">' + esc(L.txt(r, L.cols[0])) + '</td><td colspan="' + (L.cols.length - 1) + '" class="scrnote"><b>SCREEN</b> · cut on the Screens tab, posts on the Custom posts tab</td></tr>'; return; }
    var rc = L.cols.filter(function(c){ return L.chk[r + ':' + c] && !L.chk[r + ':' + c].opt; });
    var main = L.vchk ? [] : rc.filter(function(c){ return /top rail|channel/i.test(L.chk[r + ':' + c].head); });
    var need = (main.length ? main : rc).map(function(c){ return pre + 'c' + r + ':' + c; });
    var rowDone = (need.length && need.every(function(k){ return done[k]; })) || (L.rowTap[r] && done[pre + 'r' + r]);
    if (WELD && sh.name === 'CUT SHEET') rowDone = !!(wmap[r] && cur.w.done[wmap[r]]);
    var tick = {}; rc.forEach(function(c){ var ck = L.chk[r + ':' + c]; if (done[pre + 'c' + r + ':' + c]){ tick[ck.left] = 1; if (ck.left2 != null) tick[ck.left2] = 1; } });
    var trc = [rowDone ? 'rowdone' : '', L.rowTap[r] ? 'tap' : '', need.length || L.rowTap[r] ? 'data' : '', r === L.hdr ? 'hdr' : (L.cols.some(function(c){ return L.txt(r, c) === '✓'; }) ? 'subhdr' : ''), /^\d+\s*[·.\-]\s*[A-Za-z]/.test(L.txt(r, L.cols[0])) ? 'sechead' : (L.hdr != null && r < L.hdr ? 'info' : '')].filter(Boolean).join(' ');
    var big = !!(need.length || L.rowTap[r]);
    if (stickHead[r]) h += '<tr class="stickrow"><td colspan="' + NC + '">' + stickHead[r] + '</td></tr>';
    if (L.colsTop && r === L.hdr){ var t0 = h.lastIndexOf('<table'); h += '</table>' + h.slice(t0, h.indexOf('>', t0) + 1); }   // info block keeps its own column widths
    if (isCut && r === L.hdr && !WELD) h += '<tr class="sortrow"><td colspan="' + NC + '">' + sortBarHtml() + '</td></tr>';
    if (isCut && r === L.hdr && WELD && L.fence) h += '<tr class="sortrow"><td colspan="' + NC + '"><div class="sortbar"><span class="sgl">Pickets Cut</span><b class="pkro' + (cur.done[PK_KEY] ? ' on' : '') + '">' + (cur.done[PK_KEY] ? 'YES' : 'NO') + '</b></div></td></tr>';
    h += '<tr' + (trc ? ' class="' + trc + '"' : '') + (L.rowTap[r] ? ' data-row="' + pre + 'r' + r + '"' : '') + '>';
    if (wcol) h += r === L.hdr ? '<td class="wh">Weld</td>' : wmap[r] ? '<td class="chk wchk' + (cur.w.done[wmap[r]] ? ' on' : '') + '" data-wkey="' + esc(wmap[r]) + '"><span class="box" role="checkbox" aria-checked="' + !!cur.w.done[wmap[r]] + '" aria-label="Welded">✓</span></td>' : '<td class="wpad"></td>';
    var hiNext = null;
    ((L.colsTop && r < L.hdr) ? L.colsTop : L.cols).forEach(function(c){
      var k = r + ':' + c; if (skip[k]) return;
      if (secs[r] && c === L.cols[L.cols.length - 1]){ var sc = secs[r], sa = sc.keys.every(function(kk){ return done[kk]; }); var sp0 = span[k], at0 = sp0 ? (sp0.rs > 1 ? ' rowspan="' + sp0.rs + '"' : '') + (sp0.cs > 1 ? ' colspan="' + sp0.cs + '"' : '') : ''; h += '<td class="postsall"' + at0 + '><button type="button" class="pcut' + (sa ? ' on' : '') + '" data-act="secall" data-sec="' + r + '" aria-pressed="' + sa + '"><span class="box">✓</span>' + esc(topWords(sc.label)) + '</button></td>'; return; }
      var cell = sd.cells[k], t = sh.name === 'POST SHEET' ? topWords(show(book, cell)) : show(book, cell), sp = span[k], xf = cell && book.st.xfs[cell.s], f = xf && book.st.fonts[xf.font];
      // top mount: a centred plate's method reads WELD-ON Centered (the cut sheet says just "WELD-ON plate" for Mid-Cen)
      if (sh.name === 'POST SHEET' && /^cj$/i.test(t.trim())) t = 'Joints';
      if (L.fence && r === L.hdr) t = t.replace(/^1st space \(cut end to hole edge\)$/i, '1st space (to hole edge)').replace(/^picket cut$/i, 'Picket Length');
      if (L.fence && r > L.hdr && /^step$/i.test(L.txt(L.hdr, c))) t = t.replace(/\bLow\b/, 'Down').replace(/\bHigh\b/, 'Up');   // fence steps read Up / Down   // the template's bracket code CJ reads as Joints on the tablet
      if (sh.name === 'POST SHEET' && /^MIDS$/.test(t.trim())) t = 'Mids';     // and MIDS (in capitals in the template) reads as Mids
      if (sh.name === 'POST SHEET' && isTop() && /^weld-on plate$/i.test(t.trim()) && /^(Mid|EC|IC|Joint|E)-Cen(-[LR])?$/i.test(L.txt(r, L.cols[0]).trim())) t = 'WELD-ON Centered';
      var attr = sp ? (sp.rs > 1 ? ' rowspan="' + sp.rs + '"' : '') + (sp.cs > 1 ? ' colspan="' + sp.cs + '"' : '') : '';
      if (L.vchk && L.vchk[c] && !L.chk[k]){ h += r === L.hdr ? '<td class="c b vhd' + (L.div && L.div[c] ? ' divl' : '') + '">' + esc((L.vhead && L.vhead[c]) || '✓') + '</td>' : '<td></td>'; return; }
      if (L.chk[k]){ var key = pre + 'c' + k; h += '<td class="chk' + (done[key] ? ' on' : '') + (WELD ? ' ro' : '') + '" data-key="' + esc(key) + '"' + attr + (cell && /background:/.test(cell.css || '') ? ' style="' + esc(cell.css) + '"' : '') + '><span class="box" role="checkbox" aria-checked="' + !!done[key] + '" aria-label="Done">✓</span></td>'; return; }
      var cls = [], blkParts = null;
      // Cover and Post Sheet: post height and block height stand out (label + the value beside it)
      if (hiSheet && (L.hdr == null || r < L.hdr)){
        if (hiNext){
          cls.push('hival');
          if (hiNext === 'block' && !t.trim()) t = cur && cur.block && cur.block.custom ? cur.block.text : '38 5/16 (standard)';
          // red only when the block height shown isn't the standard 38 5/16
          if (hiNext === 'block' && !/^38\s+(5\/16|10\/32)\b/.test(t.trim())) cls.push('hicustom');
          // two block heights (a secondary channel, e.g. "3, 38 5/16"): each in its own box so they don't read as one number
          if (hiNext === 'block' && /,/.test(t)) blkParts = t.split(/\s*,\s*/).filter(Boolean);
          hiNext = null;
        } else if (/^\s*(post|block|bracket)\s*(height|ht)\.?\s*$/i.test(t)){ cls.push('hilab'); hiNext = /block/i.test(t) ? 'block' : 'post'; }   // bracket height joins the yellow block too
      }
      if (tick[c]) cls.push('cut');
      if (divC != null && c === divC && r >= L.hdr) cls.push('divl');
      if (L.div && L.div[c] && r >= L.hdr) cls.push('divl');
      if (L.pnar && L.pnar[c]) cls.push('pnar');
      if (sh.name === 'CUT SHEET' && r > L.hdr && t.length >= 8 && !/\d/.test(t)) cls.push('longtxt');   // e.g. SEE CUSTOM: smaller and wraps
      if (item.virt && r === L.hdr) cls.push('b', 'c');
      if (c === L.cols[0] && L.hdr != null && r > L.hdr && floatTag[t.trim()]) cls.push('floatrail');
      if (((bpC[c] && r > L.hdr) || (r > bpFrom && r < bpTo && c === L.cols[0] && !L.cols.some(function(cc){ return L.txt(r, cc) === '✓'; }))) && bpDesc(t)) cls.push('bp');
      if (f && f.b) cls.push('b');
      if (cell && cell.b) cls.push('b'); if (cell && cell.c) cls.push('c'); if (cell && cell.cls) cls.push(cell.cls);
      if (cell && typeof cell.v === 'number') cls.push('num');
      if (xf && xf.h === 'center') cls.push('c');
      if ((xf && xf.wrap) || t.length > 22) cls.push('wrapcell');
      if (L.narrow && r === L.hdr) cls.push('nar');
      var style = (cell ? (cell.css || '') + ((L.fence || scr) && r > L.hdr ? '' : fillCss(book, cell.s)) : '') + (f && f.rgb && /^FF[0-9A-F]{6}$/i.test(f.rgb) && f.rgb.slice(2).toUpperCase() !== '000000' ? 'color:#' + f.rgb.slice(2) + ';' : '');
      if (blkParts){ h += '<td class="' + cls.join(' ') + ' blksplit"' + attr + '><span class="blkw">' + blkParts.map(function(x){ return '<span class="blkp">' + measure(x) + '</span>'; }).join('') + '</span></td>'; return; }
      var bd = cls.indexOf('bp') >= 0 ? bpDesc(t) : '';
      h += '<td' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') + (style ? ' style="' + style + '"' : '') + attr + '>' + (bd ? '<span class="bpw">' + bpIcon(t, bpC[c] || '') + '<span>' + (big ? measure(t) : esc(t)) + '<small class="bpd">' + esc(bd) + '</small></span></span>' : (big ? measure(t) : esc(t))) + '</td>';
    });
    if (tapBox) h += L.rowTap[r] ? '<td class="chk' + (rowDone ? ' on' : '') + '" data-key="' + pre + 'r' + r + '"><span class="box" role="checkbox" aria-checked="' + !!rowDone + '" aria-label="Cut">✓</span></td>' : r === L.hdr ? '<td class="c b">✓</td>' : '<td></td>';
    h += '</tr>';
  });
  if (cpP){ cpOut(); h += (cpP.cut || '') + (cpP.block || '') + (cpP.bracket || ''); }   // any part whose section the sheet doesn't have
  if (sorted && unitsInOrder.length){
    // collapsed under one tick box while sorted
    var on = !!cur.showLays;
    h += '<tr class="unitbar laysec"><td colspan="' + NC + '"><button type="button" class="laybtn" data-act="laysall" aria-expanded="' + on + '"><span class="lb' + (on ? ' on' : '') + '">' + (on ? '✓' : '') + '</span>Show unit layouts (' + unitsInOrder.length + ')</button></td></tr>';
    if (on) unitsInOrder.forEach(function(un){ h += layoutRow(un, NC); });
  }
  // privacy screens: the Post A / B / C drawing sits under the cut list (and under the post list)
  var kinds = scr || item.virt ? cur && cur.items.filter(function(x){ return SCREEN_RE.test(x.sh.name); }).map(function(x){ return x.sh.name; }) : null;
  if (kinds && kinds.length){
    kinds = scr ? [sh.name] : kinds;
    var rw = cur.items.filter(function(x){ return x.sh.name === 'Rail to Wall' && kinds.indexOf('Rail to Wall') >= 0; })[0];
    if (rw) kinds.short = screenShort(rw.sd);
    if (rw) kinds.midRW = screenMid(rw.sd, 1);
    var ww = cur.items.filter(function(x){ return x.sh.name === 'Wall to Wall' && kinds.indexOf('Wall to Wall') >= 0; })[0];
    if (ww) kinds.midWW = screenMid(ww.sd, 2);
  }
  // custom rails: drawn under the Custom posts table, and under the Cuts table too
  // screen rails are drawn on the Screens tab, the other custom rails on the Cuts tab; the Custom posts tab draws them all
  var cpIt = (sh.name === 'CUT SHEET' || item.railScr) && cur ? cur.items.filter(function(x){ return x.sh.name === 'CUSTOM POST CUT'; })[0] : null;
  var scrT = (cur && (cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0] || {}).scrTags) || [];
  var cps = sh.name === 'CUSTOM POST CUT' ? customRails(sd) : cpIt ? customRails(cpIt.sd).filter(function(rl){ return (scrT.indexOf(String(rl.tag)) >= 0) === !!item.railScr; }) : [];
  // a privacy screen rail's custom posts: listed under the screens table (the Custom posts tab is gone in Shop Cuts)
  if (!WELD && item.railScr && cur){ var cpF2 = cur.items.filter(function(x){ return x.cpFake; })[0], scT2 = (cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0] || {}).scrTags || [];
    if (cpF2){ var ins = customRails(cpF2.sd).filter(function(rl){ return scT2.indexOf(String(rl.tag)) >= 0; }).map(function(rl){ return cpInlineRow(rl, 1, done); }).join(''); if (ins) h += '</table><table class="cpwrap">' + ins; } }
  return h + '</table>' + ((kinds && kinds.length) || cps.length ? '<button type="button" class="diagtog"></button>' : '') + (kinds && kinds.length ? '<div class="scrbelow">' + screenDiagram(kinds) + '</div>' : '') + (cps.length ? '<div class="cpbelow">' + cps.map(customDiagram).join('') + '</div>' : '');
}

// ---------- custom posts: a side view of each custom rail, drawn from CUSTOM POST CUT + the rail's CUT SHEET line ----------
function cpNum(v){ if (typeof v === 'number') return v; var t = String(v == null ? '' : v).trim(), m = /^(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?$/.exec(t); if (m) return +m[1] + (m[2] ? m[2] / m[3] : 0); if (/^[—-]$/.test(t)) return 0; return null; }
// the rebuilt Custom posts tab shows a 2nd block under the first in the same cell ("24\n2nd 30 1/2"): read both back
// a block cell can hold two blocks ("38 5/16, 74 15/16": a block stacked above another, Elijah South Exterior)
function blk1(v){ if (typeof v === 'string' && /\n2nd |,/.test(v)){ var a = v.split(/\s*(?:\n2nd |,)\s*/); return [cpNum(a[0]), cpNum(a[1])]; } return [cpNum(v), 0]; }
function customRails(sd){
  var hdr = null, col = {}, rails = [], r, c, t = function(r, c){ var x = cellVal(sd, r, c); return x == null ? '' : String(x).trim(); };
  for (r = 1; r <= (sd.maxR || 80) && hdr == null; r++) if (/^post\s*#$/i.test(t(r, 1))) hdr = r;
  if (hdr == null) return rails;
  for (c = 1; c <= Math.max(20, sd.maxC || 0); c++){ var h = t(hdr, c).toLowerCase(); if (h && col[h] == null) col[h] = c; }
  var get = function(r, k){ return col[k] ? cellVal(sd, r, col[k]) : null; };
  for (r = hdr + 1; r <= (sd.maxR || 80); r++){
    var a = t(r, 1), m = /^(?:Rail\s+)?(.+?)\s*·/.exec(a);   // a rail tag can be words too ("Common LH.2")
    if (m){ rails.push({ tag: m[1], posts: [] }); continue; }
    if (/^post\s*\d+/i.test(a) && rails.length) rails[rails.length - 1].posts.push({
      row: r, n: a, pos: String(get(r, 'position') || ''), type: String(get(r, 'type') || '').trim(), mount: String(get(r, 'mount') || '').trim(),
      cut: cpNum(get(r, 'post cut')), bht: cpNum(get(r, 'bracket ht')) || (col.bracket && sd.cells && sd.cells[r + ':' + col.bracket] && sd.cells[r + ':' + col.bracket].bht) || 0, dfsf: String(get(r, 'df / sf') || get(r, 'df/sf') || (col.bracket && sd.cells && sd.cells[r + ':' + col.bracket] && sd.cells[r + ':' + col.bracket].dfsf) || '').trim().toUpperCase(), so: cpNum(get(r, 'standoff')) || (col.bracket && sd.cells && sd.cells[r + ':' + col.bracket] && sd.cells[r + ':' + col.bracket].so) || 0, bkTop: cpNum(get(r, 'bracket from top')) || (col.bracket && sd.cells && sd.cells[r + ':' + col.bracket] && sd.cells[r + ':' + col.bracket].bk) || 0, bl: blk1(get(r, 'block l'))[0], br: blk1(get(r, 'block r'))[0], bl2: cpNum(get(r, '2nd block l')) || blk1(get(r, 'block l'))[1], br2: cpNum(get(r, '2nd block r')) || blk1(get(r, 'block r'))[1]
    });
  }
  // a 3x2 privacy screen: its two end posts are 3x2 (the mids stay 2x2), so their type reads "3x2 DFL" etc.
  rails.forEach(function(rl){ if (!/3x2/i.test(SCR_PROF[rl.tag] || '')) return; var n = rl.posts.length;
    rl.posts.forEach(function(p, i){ if ((i === 0 || i === n - 1 || /end/i.test(p.pos)) && !/3x2/i.test(p.type)) p.type = '3x2 ' + p.type; }); });
  return rails.filter(function(x){ return x.posts.length; });
}
var SCR_PROF = {};
// the rail's line on the CUT SHEET: channel pieces (L→R), top rail and the end labels
function cutLine(tag){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (!it) return null;
  var sd = it.sd, t = function(r, c){ var x = cellVal(sd, r, c); return x == null ? '' : String(x).trim(); }, hdr = null, col = {}, r, c;
  for (r = 1; r <= (sd.maxR || 200) && hdr == null; r++) if (/^rail\s*tag$/i.test(t(r, 1))) hdr = r;
  if (hdr == null) return null;
  for (c = 1; c <= (sd.maxC || 30); c++){ var h = t(hdr, c).toLowerCase(); if (h && !col[h]) col[h] = c; }
  for (r = hdr + 1; r <= (sd.maxR || 200); r++) if (t(r, 1) === String(tag)){
    var chK = Object.keys(col).filter(function(k){ return /^(glass\s+)?channels?/.test(k); })[0], pcs = [], re = /(\d+)\s*@\s*(\d+(?:\.\d+)?)(?:\s+(\d+)\s*\/\s*(\d+))?/g, mm, txt = chK ? t(r, col[chK]) : '';
    while ((mm = re.exec(txt))) for (var i = 0; i < +mm[1]; i++) pcs.push(+mm[2] + (mm[3] ? mm[3] / mm[4] : 0));
    return { ch: pcs, top: cpNum(cellVal(sd, r, col['top rail'])), left: col.left ? t(r, col.left) : '', right: col.right ? t(r, col.right) : '' };
  }
  return null;
}
// Posts tab: the custom posts, each part right after the sheet's own section (cutting, blocking, bracketing), ticked on the Custom posts tab
function customPostRows(NC){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'CUSTOM POST CUT'; })[0]; if (!it) return null;
  var P = []; customRails(it.sd).forEach(function(rl){ rl.posts.forEach(function(p){ P.push(Object.assign({ rail: rl.tag }, p)); }); });
  if (!P.length) return null;
  var fas = /fascia/i.test(String((cur && cur.mount) || cutInfo(/^mount$/i) || ''));
  // each post's boxes on the Custom posts tab (that tab's ✓ columns: 5 cut, 8 blocked, 10 bracket)
  var key = function(p, c){ return it.cpFake && it.L && it.L.chk[p.row + ':' + c] ? 'CUSTOM POST CUT|c' + p.row + ':' + c : null; };
  var group = function(keyf){ var out = []; P.forEach(function(p){ var k = keyf(p), g = out.filter(function(x){ return x.k === k; })[0]; if (!g){ g = { k: k, p: p, n: 0, rails: [], ps: [] }; out.push(g); } g.n++; g.ps.push(p); if (g.rails.indexOf(p.rail) < 0) g.rails.push(p.rail); }); return out; };
  var blk = function(p){ var l = p.bl || 0, r = p.br || 0, l2 = p.bl2 || 0, r2 = p.br2 || 0; if (!l2 && !r2){ if (l && r && Math.abs(l - r) < 1 / 64) return fmt16(l); if (l && !r) return fmt16(l) + ' (L)'; if (r && !l) return fmt16(r) + ' (R)'; }
    return [l && 'L ' + fmt16(l), r && 'R ' + fmt16(r), l2 && '2nd L ' + fmt16(l2), r2 && '2nd R ' + fmt16(r2)].filter(Boolean).join(' · ') || '—'; };
  // several blocks on one post: one block per line, each with its side, so none run together (Matt, 17 Dec)
  var blkHtml = function(p){ var t = blk(p); if (t.indexOf(' · ') < 0) return '<b>' + measure(t) + '</b>';
    return '<div class="cpblks">' + t.split(' · ').map(function(x){ var m = /^(2nd [LR]|[LR]) (.*)$/.exec(x); return '<div><span class="cpside">' + ({ L: 'Left', R: 'Right', '2nd L': '2nd left', '2nd R': '2nd right' })[m[1]] + '</span><b>' + measure(m[2]) + '</b></div>'; }).join('') + '</div>'; };
  var last = NC - 3, tail = function(x){ return '<td class="c"' + (last > 1 ? ' colspan="' + last + '"' : '') + '>' + x + '</td>'; };
  var head = function(t, lab){ return '<tr class="subhdr"><td class="c">' + t + '</td><td class="c">Qty</td><td class="c">✓</td>' + tail(lab) + '</tr>'; };
  var box = function(g, c){ var ks = g.ps.map(function(p){ return key(p, c); }).filter(Boolean); if (!ks.length) return '<td class="c"></td>';
    var on = ks.every(function(k){ return cur.done[k]; }); return '<td class="chk' + (on ? ' on' : '') + '" data-cpkeys="' + esc(ks.join(',')) + '"><span class="box" role="checkbox" aria-checked="' + on + '" aria-label="Done">✓</span></td>'; };
  var row = function(g, i, val, c){ var z = i % 2 ? ' style="background:#FFF2CC"' : '', done = g.ps.every(function(p){ var k = key(p, c); return k && cur.done[k]; });
    return '<tr class="cprow data' + (done ? ' rowdone' : '') + '"' + z + '><td class="c b cptype">' + esc(g.p.type || 'Post') + '<small>' + esc((g.rails.length > 1 ? 'Rails ' : 'Rail ') + g.rails.join(', ')) + '</small></td><td class="num c b">' + g.n + '</td>' + box(g, c) + tail(val) + '</tr>'; };
  var sec = function(t){ return '<tr class="sechead"><td class="c">' + t + '</td><td class="c"></td><td class="c"></td>' + tail('<span class="cpnote">Also ticks on the Custom posts tab</span>') + '</tr>'; };
  var parts = {};
  parts.cut = sec('1b · CUSTOM POST CUTTING') + head('Post type', 'Cut length') + group(function(p){ return p.type + '|' + p.cut; }).map(function(g, i){ return row(g, i, '<b>' + measure(g.p.cut ? fmt16(g.p.cut) : '—') + '</b>', 5); }).join('');
  var h = sec('2b · CUSTOM POST BLOCKING') + head('Post type', 'Block height') + group(function(p){ return p.type + '|' + blk(p); }).map(function(g, i){ return row(g, i, blkHtml(g.p), 8); }).join('');
  parts.block = h; h = '';
  if (fas) h += sec('3b · CUSTOM POST BRACKETING') + head('Post type', 'Bracket') + group(function(p){ return p.type + '|' + fasBracket(p.type, p.so, p.dfsf, p.bht).label + '|' + (p.so || '') + '|' + (p.bkTop || ''); }).map(function(g, i){ var b = fasBracket(g.p.type, g.p.so, g.p.dfsf, g.p.bht);
    return row(g, i, '<b class="cpbr' + (b.weld ? ' weld' : '') + '">' + esc(b.label) + '</b>' + (b.fam !== 'none' && cpSo(g.p) ? '<small class="cpso">' + esc(cpSo(g.p).replace(/ \(job\)$/, '')) + (g.p.so ? '' : '<i>(job)</i>') + '</small>' : '') + (g.p.bkTop ? '<small class="cpbktop">top ' + esc(fmtIn(g.p.bkTop)) + ' down from the post top</small>' : ''), 10); }).join('');
  parts.bracket = h;
  return parts;
}
// fascia brackets by post code (SPEC_EndTypes bracket_family, Fascia): df double flange, sf single flange, fc FC 5x3 angle flange.
// 3x2 posts and FC angles are WELD-ON; the standard 2" bracket is screw-on.
var FAS_BR = { E: 'df', F: 'sf', I6: 'sf', M: 'df', EC: 'df', IC: 'sf', FC: 'fc', CJ: 'df', '3X2E': 'df', '3X2FE': 'fc', '3X2IE': 'sf', '3X2M': 'df', W: 'df', T: 'df', FA: 'sf', I6A: 'sf' };
// the POST SHEET's info block (Method, Post height…): the value beside a label
function postInfo(re){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'POST SHEET'; })[0]; if (!it) return '';
  for (var r = 1; r <= 12; r++){ var a = cellVal(it.sd, r, 1); if (re.test(String(a == null ? '' : a).trim())){ for (var c = 2; c <= 6; c++){ var x = cellVal(it.sd, r, c); if (x != null && String(x).trim() !== '') return x; } } }
  return '';
}
// a weld-on job (POST SHEET Method WELD-ON, e.g. a 2" standoff: L 2x3 angles): its custom posts are welded too, not screwed (Elijah Float End Run, 24 Dec)
// a custom post's standoff: its own from the Standoff column, else the job's (POST SHEET Standoff) (Matt, 24 Dec)
function cpSo(p){ var j = cpNum(postInfo(/^standoff:?$/i)); return p.so ? fmtIn(p.so) + ' standoff' : j ? fmtIn(j) + ' standoff (job)' : ''; }
function jobWeld(){ return /weld-?on/i.test(String(postInfo(/^method$/i))); }
function fasBracket(type, so, dfsf, bht){
  var k = String(type || '').toUpperCase().replace(/-[LR]$/, '').replace(/\s+/g, ''), fam = FAS_BR[k] || (/M$/.test(k) ? 'df' : 'df');
  // custom post types name the bracket outright (SFR / SFL single flange, DFR / DFL double flange) or add a suffix (IC-Cen, EC-Cen, E-Off-R, Joint-Cen) (Matt, 17 Dec)
  if (!FAS_BR[k]){ var k2 = k.replace(/-(CEN|OFF)(-?[LR])?$/, '').replace(/^JOINT$/, 'CJ');
    if (/^SF/.test(k)) fam = 'sf'; else if (/^DF/.test(k)) fam = 'df'; else if (/^FC/.test(k)) fam = 'fc'; else if (FAS_BR[k2]) fam = FAS_BR[k2]; }
  // the DF / SF column on Custom Post Cut sets the flange outright (E2E v3: a mid set to SF)
  if (fam !== 'fc' && /^(DF|SF)$/.test(dfsf || '')) fam = dfsf.toLowerCase();
  var weld = /^3X2/.test(k) || fam === 'fc';
  if (/^3X2/.test(k) && !FAS_BR[k]) return { fam: 'df', weld: true, label: 'L 2x3 angle · weld-on' };   // 3x2 screen end posts
  if (/^FL/.test(k)) return { fam: 'none', weld: false, label: 'No bracket · floats' };   // a floating post hangs past the deck edge
  // a 1/4" or 3/8" standoff is a plate, not a bracket. A blank custom standoff takes the job's.
  var sov = so || cpNum(postInfo(/^standoff:?$/i)) || 0;
  if (fam !== 'fc' && sov > 0 && sov <= .375 + 1e-6) return { fam: fam, weld: false, plate: true, label: (bht ? (bht >= 4.9 ? '5x5' : '4x4') : sov < .3 ? '4x4' : '5x5') + ' plate' };   // usually 1/4" = 4x4, 3/8" = 5x5 (3/8 thick) (Matt, 24 Dec); a Bracket ht typed on that post (4 / 4 1/2 or 5) decides
  if (fam !== 'fc' && jobWeld()) return { fam: fam, weld: true, label: (fam === 'sf' ? 'Single' : 'Double') + ' L 2x3 angle · weld-on' };
  return { fam: fam, weld: weld, label: (fam === 'fc' ? 'FC 5x3 angle flange' : fam === 'sf' ? 'Single flange' : 'Double flange') + ' · ' + (weld ? 'weld-on' : 'screw-on') };
}
// the post a rail shares with the rail before (dir -1) or after (+1) it on the CUT SHEET: from the Custom posts tab, or for a standard rail
// the POST SHEET's cut and block for that end code (CJ → Joints, E → Ends, M → Mids, corners → Corners)
function railNeighbourPost(tag, dir){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (!it) return null;
  var sd = it.sd, t = function(r, c){ var x = cellVal(sd, r, c); return x == null ? '' : String(x).trim(); }, hdr = null, col = {}, tags = [], rows = {}, r, c;
  for (r = 1; r <= (sd.maxR || 200) && hdr == null; r++) if (/^rail\s*tag$/i.test(t(r, 1))) hdr = r;
  if (hdr == null) return null;
  for (c = 1; c <= (sd.maxC || 30); c++){ var h = t(hdr, c).toLowerCase(); if (h && !col[h]) col[h] = c; }
  for (r = hdr + 1; r <= (sd.maxR || 200); r++){ var g = t(r, 1); if (/^\S+\.\S+$/.test(g) && !rows[g]){ tags.push(g); rows[g] = r; } }
  var i = tags.indexOf(String(tag)), nb = tags[i + dir]; if (i < 0 || !nb) return null;
  var cp = cur.items.filter(function(x){ return x.sh.name === 'CUSTOM POST CUT'; })[0], rl = cp ? customRails(cp.sd).filter(function(x){ return x.tag === nb; })[0] : null;
  if (rl && rl.posts.length){ var q = rl.posts[dir < 0 ? rl.posts.length - 1 : 0]; return Object.assign({}, q, { ghost: nb, row: null }); }
  var code = t(rows[nb], col[dir < 0 ? 'r post' : 'l post'] || 0).toUpperCase(); if (!code || /custom|—/i.test(code)) return null;
  var cat = /^CJ|JOINT/.test(code) ? 'joints' : /^(3X2)?E$|^E-/.test(code) ? 'ends' : /^M/.test(code) ? 'mids' : 'corners';
  var ps = cur.items.filter(function(x){ return x.sh.name === 'POST SHEET'; })[0]; if (!ps) return null;
  var sec = 0, cut = 0, blk = 0; for (r = 1; r <= (ps.sd.maxR || 80); r++){ var a = String(cellVal(ps.sd, r, 1) == null ? '' : cellVal(ps.sd, r, 1)).trim();
    if (/^\d+\s*·/.test(a)) sec = /block/i.test(a) ? 2 : /cut/i.test(a) ? 1 : 0;
    else if (a.toLowerCase() === cat){ if (sec === 1 && !cut) cut = cpNum(cellVal(ps.sd, r, 4)); if (sec === 2 && !blk) blk = cpNum(cellVal(ps.sd, r, 4)); } }
  return { n: 'Post', pos: '', type: code, mount: '', cut: cut || 0, bl: blk || 0, br: blk || 0, ghost: nb, row: null };
}
function cutInfo(re){
  var it = cur && cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (!it) return '';
  for (var r = 1; r <= 12; r++) for (var c = 1; c <= 10; c++) if (re.test(String(cellVal(it.sd, r, c) == null ? '' : cellVal(it.sd, r, c)).trim())){
    for (var c2 = c + 1; c2 <= c + 5; c2++){ var x = cellVal(it.sd, r, c2); if (x != null && String(x).trim() !== '') return x; } }
  return '';
}
// "Hide diagrams": a button above the drawings under a sheet hides them on this tablet, tap again to show (Matt, 24 Dec)
function diagApply(){ var off = false; try { off = localStorage.getItem(UI + 'nodiag') === '1'; } catch (e) {} document.body.classList.toggle('nodiag', off); }
document.addEventListener('click', function(e){ var b = e.target && e.target.closest && e.target.closest('.diagtog'); if (!b) return; var off = !document.body.classList.contains('nodiag');
  try { localStorage.setItem(UI + 'nodiag', off ? '1' : '0'); } catch (x) {} diagApply(); });
diagApply();
function customDiagram(rail){
  var ctI = cur && cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0], scrRail = !!(ctI && ctI.scrTags && ctI.scrTags.indexOf(String(rail.tag)) >= 0);
  var P = rail.posts, ln = cutLine(rail.tag) || { ch: [], left: '', right: '' }, ink = '#0F1E29', mut = '#5B6B78', s = 8, pw = 2 * s;
  // glass jobs (the cut sheet's info block says Channel: Glass, e.g. Rivercrest 513 Remake) are drawn with glass panes, not pickets (Matt, 17 Dec)
  var glassJob = false; if (ctI){ var gsd = ctI.sd; for (var gr = 1; gr <= 12 && !glassJob; gr++) for (var gc = 1; gc <= 10; gc++){ var gv = cellVal(gsd, gr, gc); if (/^(channel|rail type)$/i.test(String(gv == null ? '' : gv).trim()) && /glass/i.test(String(cellVal(gsd, gr, gc + 1) || '') + String(cellVal(gsd, gr, gc + 2) || ''))){ glassJob = true; break; } } }
  // fascia jobs are drawn from outside, facing the fascia and its brackets. L and R are always named standing on the deck,
  // so from out here the rail is mirrored: the left end is on the right, and each post's left block is on its right side.
  var outside = /fascia/i.test(String((cur && cur.mount) || cutInfo(/^mount$/i) || ''));
  // a rail that starts (or ends) on the next rail's post (CJO / Open end) lists one post fewer than it has channels: draw that post too, greyed, named by its rail
  if (ln.ch && ln.ch.length && ln.ch.length === P.length){ var gd = /open/i.test(ln.left) || !/open/i.test(ln.right) ? -1 : 1, gp = railNeighbourPost(rail.tag, gd); if (gp) P = gd < 0 ? [gp].concat(P) : P.concat([gp]); }
  if (outside){
    P = P.slice().reverse().map(function(p){ return Object.assign({}, p, { bl: p.br, br: p.bl }); });
    ln = { ch: (ln.ch || []).slice().reverse(), top: ln.top, left: ln.right, right: ln.left };
  }
  var isFl = function(p){ return !scrRail && /^fl\b|float/i.test(p.type); };   // a screen's posts stand on the deck like any other (no float notes)
  var cuts = P.filter(function(p){ return !isFl(p) && p.cut; }).map(function(p){ return p.cut; }).sort();
  var ref = scrRail && ctI.scrPH ? ctI.scrPH : cuts.length ? cuts[Math.floor(cuts.length / 2)] : cpNum(postInfo(/^post height$/i)) || 40.5;   // a screen's posts stand at the screen post height
  var gaps = P.slice(1).map(function(p, i){ return ln.ch.length === P.length - 1 ? ln.ch[i] : null; });
  // channel gaps drawn in proportion to each other: the shortest gets just enough room for its label, capped so long rails still fit
  var known = gaps.filter(function(g){ return g; }), gmin = known.length ? Math.min.apply(null, known) : 12, gsum = known.reduce(function(a, b){ return a + b; }, 0) || 12;
  // one scale both ways, so posts, pickets and the top rail keep their true shapes; long rails shrink to fit
  s = Math.min(8, 1100 / (gsum + 3 * P.length)); var hs = s;   // the same scale on every rail (6 px to the inch), so a short rail draws short
  var gpx = gaps.map(function(g){ return known.length === gaps.length ? Math.max(12, g * hs) : 12 * hs; });
  pw = 2 * s;
  // post width in this view: 3x2 posts are 3" wide from here, the rest 2"
  var PW = P.map(function(p){ return (/^3x2|\b3x2\b/i.test(p.type) ? 3 : 2) * s; });
  var x0 = 96, xs = [x0]; gpx.forEach(function(g, i){ xs.push(xs[i] + PW[i] + g); });
  // fascia mount: no base plates; each post gets the standard fascia bracket (5" tall, flanges either side of the post) on the deck edge
  var fas = /fascia/i.test(String((cur && cur.mount) || cutInfo(/^mount$/i) || '')), bh = +cutInfo(/^bracket height$/i) || 0, BR = 5;
  var th = 2.5 * s, W = xs[xs.length - 1] + PW[P.length - 1] + 96, up = xs.map(function(x, i){ return i > 0 && x - xs[i - 1] < 76; }), yT = 50 + th + 8 + (up.some(Boolean) ? 30 : 0), deck = yT + ref * s, ov = '';
  up.forEach(function(u, i){ if (u && up[i - 1]) up[i] = false; });   // only every other crowded post moves up
  var maxB = Math.max.apply(null, P.map(function(p){ return yT + (p.cut || ref) * s; }).concat(deck + 12));
  var H = maxB + 80, o = '', tx = function(x, y, t, a, sz, w, f){ return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || 'middle') + '" font-size="' + (sz || 12) + '" font-weight="' + (w || 700) + '" fill="' + (f || mut) + '">' + esc(t) + '</text>'; };
  // the deck: stops short of a float post (it hangs past the edge), with the edge face shown
  var dL = x0 - 40, dR = W - 30;
  if (isFl(P[0]) && P.length > 1) dL = xs[0] + PW[0] + Math.min(gpx[0] * .25, 36);
  if (isFl(P[P.length - 1]) && P.length > 1) dR = xs[P.length - 1] - Math.min(gpx[gpx.length - 1] * .25, 36);
  // fascia: the deck's top is just above the brackets and its edge runs down behind the posts past the brackets
  if (fas && /FE\b|^FC/i.test(P[0].type)) dL = xs[0] + PW[0] / 2;
  if (fas && P.length > 1 && /FE\b|^FC/i.test(P[P.length - 1].type)) dR = xs[P.length - 1] + PW[P.length - 1] / 2;
  // the bracket sits the same distance down from the post top on every post (top rail and fascia line up), so a longer post hangs past it (Matt, 24 Dec)
  var jobPH = cpNum(postInfo(/^post height$/i)) || 0;
  var bhT = bh || BR;   // bracket height: the top of the bracket, measured up from the post bottom
  if (fas){ deck = yT + (ref - bhT - .5) * s; o += '<rect x="' + dL + '" y="' + deck + '" width="' + (dR - dL) + '" height="' + ((bhT + .5) * s + 3) + '" fill="url(#cphatch)" stroke="#9AA8B4"/>' + tx(dR - 6, deck + 14, 'FASCIA', 'end', 10); }
  else o += '<rect x="' + dL + '" y="' + deck + '" width="' + (dR - dL) + '" height="12" fill="#C9D3DC"/>';
  if (isFl(P[0])) o += '<rect x="' + (dL - 6) + '" y="' + deck + '" width="6" height="40" fill="url(#cphatch)" stroke="#9AA8B4"/>';
  if (!fas) o += tx(dR - 6, deck + 26, 'DECK', 'end', 11);
  if (isFl(P[P.length - 1])) o += '<rect x="' + dR + '" y="' + deck + '" width="6" height="40" fill="url(#cphatch)" stroke="#9AA8B4"/>';
  // pickets / infill between the posts, the bottom channel sitting on the blocks
  P.slice(1).forEach(function(p, i){
    var a = xs[i] + PW[i], b = xs[i + 1], bl = P[i].br || P[i].bl || p.bl || p.br || 0, by = yT + bl * s, ym = (yT + by) / 2;
    // pickets to scale: 3/4" wide, as few as keep every gap under 4" (a 3" section gets none)
    var G = gaps[i] != null ? gaps[i] : (b - a) / hs, np = Math.max(0, Math.ceil((G - 4) / 4.75)), pk = .75 * (b - a) / G, sp = (b - a - np * pk) / (np + 1);
    // a screen: glass, no pickets. The double channel runs across dd down from the post top, between the upper and lower panes
    var dd = scrRail && ctI.scrDD && ctI.scrDD * s < by - yT - 20 ? yT + ctI.scrDD * s : null;
    if (scrRail || glassJob){ var pane = function(y0, y1){ return '<rect x="' + (a + 3) + '" y="' + y0 + '" width="' + Math.max(0, b - a - 6) + '" height="' + Math.max(0, y1 - y0) + '" fill="#CFE6F2" stroke="#8DBBD3" stroke-width="2"/>'; };
      if (dd){ o += pane(yT + 2, dd - 5) + pane(dd + 5, by - 9) + '<rect x="' + a + '" y="' + (dd - 4) + '" width="' + (b - a) + '" height="8" fill="#7048E8"/>';
        ov += '<rect x="' + ((a + b) / 2 - 24) + '" y="' + (dd - 30) + '" width="48" height="22" rx="11" fill="#fff" stroke="#7048E8" stroke-width="2"/>' + tx((a + b) / 2, dd - 14, gaps[i] != null ? fmtIn(gaps[i]) : '', 'middle', 13, 900, ink);
        if (i === 0) ov += tx(a + 6, dd + 20, fmtIn(ctI.scrDD) + ' down', 'start', 12, 800, '#5A37C9').replace('<text ', '<text paint-order="stroke" stroke="#fff" stroke-width="4" '); }
      else o += pane(yT + 2, by - 9); }
    else for (var k = 0; k < np; k++){ var px0 = a + sp * (k + 1) + pk * k; o += '<rect x="' + px0 + '" y="' + yT + '" width="' + pk + '" height="' + (by - 7 - yT) + '" fill="#9AA8B4"/>'; }
    o += '<rect x="' + a + '" y="' + (by - 7) + '" width="' + (b - a) + '" height="7" fill="#E8590C"/>';
    if (b - a < 130){ var bv = [P[i].br, p.bl].filter(function(v){ return v; }).map(fmtIn).filter(function(v, k, arr){ return arr.indexOf(v) === k; });
      if (bv.length) ov += tx((a + b) / 2, by - 14, bv.join(' / '), 'middle', 12, 800, '#16445F').replace('<text ', '<text paint-order="stroke" stroke="#fff" stroke-width="4" '); }
    if (gaps[i] != null) ov += '<rect x="' + ((a + b) / 2 - 24) + '" y="' + (ym - 14) + '" width="48" height="24" rx="12" fill="#fff" stroke="#E8590C" stroke-width="2"/>' + tx((a + b) / 2, ym + 3, fmtIn(gaps[i]), 'middle', 14, 900, ink);
  });
  // top rail across the posts, end labels outside
  var xr0 = xs[0] - 4, xr1 = xs[xs.length - 1] + PW[P.length - 1] + 4;
  o += '<rect x="' + xr0 + '" y="' + (yT - th) + '" width="' + (xr1 - xr0) + '" height="' + th + '" rx="2" fill="#7D8C99"/>';
  if (ln.top) o += tx((xr0 + xr1) / 2, yT - th - 8, 'Top rail ' + fmtIn(ln.top), 'middle', 13, 800, ink);
  if (ln.left) o += tx(xr0 - 6, yT - th / 2 + 4, ln.left, 'end', 12, 800, ink);
  if (ln.right) o += tx(xr1 + 6, yT - th / 2 + 4, ln.right, 'start', 12, 800, ink);
  // posts: cut length to scale from the top, blocks drawn on the side the sheet gives them
  var cutLabs = [], noteLabs = [];
  P.forEach(function(p, i){
    var x = xs[i], cut = p.cut || ref, yb = yT + cut * s, fl = isFl(p), pw = PW[i], sfl = scrRail && /^fl\b|float/i.test(p.type);   // a floating screen post: no base plate
    o += '<rect x="' + x + '" y="' + yT + '" width="' + pw + '" height="' + (cut * s) + '" fill="' + (p.ghost ? '#8D9BA7' : ink) + '"/>';
    if (fas && !fl){ // fascia bracket, 5" tall, its top bh up from the post bottom: double flange (both sides), single flange (channel side),
      // or an FC 5x3 angle on a fascia end (one 3" leg along the fascia toward the channel; the other leg wraps the corner). Weld-on ones show a weld line.
      var bt = (p.bkTop ? yT + p.bkTop * s : jobPH ? yT + (Math.min(jobPH, cut) - bhT) * s : yb - bhT * s), hr = .22 * s, bk = fasBracket(p.type, p.so, p.dfsf, p.bht), inw = i === 0 ? 1 : i === P.length - 1 ? -1 : 1;
      var flg = function(fx, fw){ return '<rect x="' + fx + '" y="' + bt + '" width="' + fw + '" height="' + (BR * s) + '" rx="2" fill="#8A9BA8" stroke="#5B6B78" stroke-width="1.5"/>' + [.5, 4.5].map(function(hy){ return '<circle cx="' + (fx + fw / 2) + '" cy="' + (bt + hy * s) + '" r="' + hr + '" fill="#fff" stroke="#3B4A56"/>'; }).join(''); };
      var sides = bk.fam === 'df' ? [-1, 1] : [inw], fw = (bk.fam === 'fc' ? 3 : 1.41) * s;
      sides.forEach(function(sd0){ o += flg(sd0 < 0 ? x - fw : x + pw, fw); if (bk.weld) o += '<line x1="' + (sd0 < 0 ? x : x + pw) + '" y1="' + (bt + 2) + '" x2="' + (sd0 < 0 ? x : x + pw) + '" y2="' + (bt + BR * s - 2) + '" stroke="#E8590C" stroke-width="3" stroke-dasharray="3 2"/>'; });
      if (bk.fam === 'fc') o += '<rect x="' + (inw > 0 ? x - 3 : x + pw) + '" y="' + bt + '" width="3" height="' + (BR * s) + '" fill="#5B6B78"/>';   // the corner leg, seen edge-on
      if (!bk.weld) o += '<rect x="' + x + '" y="' + bt + '" width="' + pw + '" height="' + (BR * s) + '" fill="none" stroke="#8A9BA8" stroke-width="2"/>';
      if (bk.fam === 'fc') ov += tx(x + pw / 2 + inw * (pw / 2 + fw + 6), bt + BR * s / 2 + 4, 'FC weld-on', inw > 0 ? 'start' : 'end', 11, 800, '#3B4A56').replace('<text ', '<text paint-order="stroke" stroke="#fff" stroke-width="4" ');
    }
    else if (!fl && !sfl){ // end offset plates always run in under the channel; a reverse offset (Rev) runs out the other way.
      // mid plates (Centered / Offset L / Offset R → M, M-Off-L, M-Off-R): the letter is the side the POST sits on, so Offset L's plate runs right
      var inward = i === 0 ? 1 : i === P.length - 1 ? -1 : 0, isEnd = inward !== 0,
          off = isEnd ? (/rev/i.test(p.type) ? -inward : /off/i.test(p.type) ? inward : 0) : (/off-?l\b/i.test(p.type) ? 1 : /off-?r\b/i.test(p.type) ? -1 : 0), pl = 2 * pw, px = x + pw / 2 - pl / 2 + off * (pl / 2 - pw / 2);
      o += '<rect x="' + px + '" y="' + (yb - 4) + '" width="' + pl + '" height="4" fill="#3B5566"/>'; }
    var blk = function(v, side){ if (!v) return ''; var by = yT + v * s, bx = side < 0 ? x - 5 : x + pw, g = side < 0 ? gpx[i - 1] : gpx[i];
      if (g != null && g < 130) return '<rect x="' + bx + '" y="' + by + '" width="5" height="9" fill="#2289BB"/>';
      return '<rect x="' + bx + '" y="' + by + '" width="5" height="9" fill="#2289BB"/>' + tx(side < 0 ? x - 7 : x + pw + 7, by - (side < 0 ? 32 : 14), fmtIn(v), side < 0 ? 'end' : 'start', 12, 800, '#16445F').replace('<text ', '<text paint-order="stroke" stroke="#fff" stroke-width="4" '); };
    o += (i > 0 ? blk(p.bl, -1) : '') + (i < P.length - 1 ? blk(p.br, 1) : '');   // end posts: only the block facing the channel (nothing hangs off the outside)
    var lu = up[i] ? 30 : 0;
    o += tx(x + pw / 2, yT - th - 42 - lu, p.ghost ? 'Rail ' + p.ghost + '’s' : p.n.replace(/^post\s*/i, 'Post '), 'middle', 13, 900, p.ghost ? mut : ink) + tx(x + pw / 2, yT - th - 28 - lu, p.type, 'middle', 12, 800, '#2289BB');
    var ly = Math.max(yb, fas ? yb : deck + 12) + 18, lxc = x + pw / 2;
    while (cutLabs.some(function(q){ return Math.abs(q.x - lxc) < 72 && Math.abs(q.y - ly) < 30; })) ly += 15;   // posts close together: the next cut length drops below, clear of the float note
    cutLabs.push({ x: lxc, y: ly });
    o += tx(x + pw / 2, ly, fmtIn(cut), 'middle', 14, 900, ink);
    var ny = ly + 15; while ((fl || sfl) && noteLabs.some(function(q){ return Math.abs(q.x - lxc) < 160 && Math.abs(q.y - ny) < 14; })) ny += 15;   // close posts: float notes stack instead of overlapping
    if (fl || sfl) noteLabs.push({ x: lxc, y: ny });
    if (sfl) o += tx(x + pw / 2, ny, 'FLOAT · no base plate', 'middle', 12, 900, '#C62828');
    if (fl) o += tx(x + pw / 2, ny, 'float · no bracket', 'middle', 11, 700);
  });
  o += ov;   // channel bubbles and shared block labels sit over the posts in narrow sections
  var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + Math.round(W) + '" xmlns="http://www.w3.org/2000/svg" font-family="Lexend,sans-serif"><defs><pattern id="cphatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#9AA8B4" stroke-width="2"/></pattern></defs>' + o + '</svg>';
  var caps = '<b>Rail ' + esc(rail.tag) + (scrRail ? ' · screen' : '') + ' · side view</b>' + (outside ? '<span>Seen from outside, facing the fascia, so the left end (standing on the deck) is on the right. Drawn to scale.</span>' : '<span>Seen from the deck side, left end on the left. Drawn to scale.</span>') + '' +
    '<span><i class="k pst"></i>Post, cut length under it</span><span><i class="k blk"></i>Block, height from the post top</span><span><i class="k chn"></i>Bottom channel, length in the bubble</span>' + (fas ? '<span><i class="k brk"></i>Fascia bracket, 5&quot; tall' + (bh && jobPH ? ', its top ' + esc(fmtIn(jobPH - bh)) + ' down from the post top' : bh ? ', ' + esc(fmtIn(bh)) + ' from the post bottom to its top' : '') + '</span><span><i class="k wld"></i>Weld line (weld-on bracket)</span>' : '') + (scrRail ? (ctI.scrDD ? '<span><i class="k dbl"></i>Double channel, ' + esc(fmtIn(ctI.scrDD)) + ' down from the post top</span>' : '') + '<span><i class="k gls"></i>Glass (privacy screen)</span>' : glassJob ? '<span><i class="k gls"></i>Glass</span>' : '<span><i class="k pkt"></i>Pickets, 3/4&quot; wide, gaps under 4&quot;</span>') + '';
  return '<figure class="cpfig">' + svg + '<figcaption>' + caps + '</figcaption></figure>';
}
// ---------- a job ----------
var cur = null;   // { f, book, items, tab, done, t }
function progKey(id){ return PROG + id; }
function loadProg(id){ return lsGet(progKey(id)) || { t: 0, done: {} }; }
// tick times are packed small (the backend keeps under 8.5k per job): whole minutes, same-minute ticks merged, each stored as the gap from the one before
function packTl(tl){ var m = (tl || []).map(function(t){ return Math.floor(t / 60000); }).sort(function(a, b){ return a - b; }).filter(function(v, i, a){ return !i || v !== a[i - 1]; });
  return m.map(function(v, i){ return (i ? v - m[i - 1] : v).toString(36); }).join('.'); }
function unpackTl(s){ if (!s) return []; var a = String(s).split('.'), v = 0; return a.map(function(x, i){ v = i ? v + parseInt(x, 36) : parseInt(x, 36); return v * 60000; }); }
function progTl(p){ return p ? (p.tlp != null ? unpackTl(p.tlp) : (p.tl || [])) : []; }
var syncTimer = null;
// ---------- progress shared between tablets ----------
// Every tick and untick remembers the second it happened. When two copies meet they merge box by box and the latest change wins,
// so one tablet never wipes out another's ticks. Stored compactly (the backend keeps under 8.5k per job): seconds relative to a base, in base 36 (format 2).
function nowSec(){ return Math.floor(Date.now() / 1000); }
// short box names in storage: 'CUT SHEET|c9:2' is saved as 'C9:2', 'POST SHEET|c13:3' as 'P13:3'
var KEYS_SHORT = [['CUT SHEET|c', 'C'], ['POST SHEET|c', 'P']];
function kShort(k){ for (var i = 0; i < KEYS_SHORT.length; i++) if (k.indexOf(KEYS_SHORT[i][0]) === 0) return KEYS_SHORT[i][1] + k.slice(KEYS_SHORT[i][0].length); return k; }
function kLong(k){ if (k.indexOf('|') >= 0) return k; for (var i = 0; i < KEYS_SHORT.length; i++) if (k.charAt(0) === KEYS_SHORT[i][1] && /^\d/.test(k.charAt(1))) return KEYS_SHORT[i][0] + k.slice(1); return k; }
function decodeProg(p){
  p = p || {}; if (p.z) p = Object.assign({}, p, { done: unpackBig(p.z.d), un: unpackBig(p.z.u) }); var b = p.db, d = {}, u = {}, sc = p.v >= 2 ? 1 : 60;
  Object.keys(p.done || {}).forEach(function(k0){ var k = kLong(k0); d[k] = b == null ? 1 : Math.max(1, (b + parseInt(p.done[k0], 36)) * sc); });   // older saves stored 1: no time (counts as oldest), any later change wins
  Object.keys(p.un || {}).forEach(function(k0){ var k = kLong(k0); u[k] = b == null ? 1 : Math.max(1, (b + parseInt(p.un[k0], 36)) * sc); });
  return { t: p.t || 0, tot: p.tot || 0, name: p.name, done: d, un: u, tl: progTl(p), tla: unpackTl(p.tlap), fin: p.fin || null, asm: p.asm || null, finX: p.finX || 0, asmX: p.asmX || 0 };
}
function encodeProg(s){
  var ts = []; [s.done, s.un].forEach(function(o){ Object.keys(o).forEach(function(k){ ts.push(o[k]); }); });
  var b = ts.length ? Math.min.apply(null, ts) : 0, rel = function(o){ var r = {}; Object.keys(o).forEach(function(k){ r[kShort(k)] = (o[k] - b).toString(36); }); return r; };
  return { v: 2, t: s.t, tot: s.tot || 0, name: s.name, db: b, done: rel(s.done), un: rel(s.un), tlp: packTl(s.tl), tlap: packTl(s.tla), fin: s.fin || null, asm: s.asm || null, finX: s.finX || 0, asmX: s.asmX || 0 };
}
function mergeProg(a, b){
  var m = { t: Math.max(a.t || 0, b.t || 0), tot: Math.max(a.tot || 0, b.tot || 0), name: a.name || b.name, done: {}, un: {} }, keys = {};
  [a.done, a.un, b.done, b.un].forEach(function(o){ Object.keys(o).forEach(function(k){ keys[k] = 1; }); });
  Object.keys(keys).forEach(function(k){
    var tick = Math.max(a.done[k] != null ? a.done[k] : -1, b.done[k] != null ? b.done[k] : -1), un = Math.max(a.un[k] != null ? a.un[k] : -1, b.un[k] != null ? b.un[k] : -1);
    if (tick >= 0 && tick >= un) m.done[k] = tick; else if (un >= 0) m.un[k] = un;
  });
  var uniq = function(x, y){ var seen = {}; return x.concat(y).filter(function(t){ var q = Math.floor(t / 60000); if (seen[q]) return false; seen[q] = 1; return true; }); };
  m.tl = uniq(a.tl, b.tl); m.tla = uniq(a.tla, b.tla);
  // sign-offs: the latest of a sign-off or an undo wins
  ['fin', 'asm'].forEach(function(s){
    var x = s + 'X', best = null, bestT = -1;
    [a, b].forEach(function(o){ if (o[s] && o[s].at > bestT){ best = o[s]; bestT = o[s].at; } });
    var undo = Math.max(a[x] || 0, b[x] || 0);
    m[s] = undo > bestT ? null : best; m[x] = undo;
  });
  return m;
}
function curState(){ return { t: cur.t || 0, tot: cur.tot || 0, name: cur.f.name, done: cur.done, un: cur.un || {}, tl: cur.tl || [], tla: cur.tla || [], fin: cur.fin || null, asm: cur.asm || null, finX: cur.finX || 0, asmX: cur.asmX || 0 }; }
function applyState(s){ cur.t = s.t; cur.done = s.done; cur.un = s.un; cur.tl = s.tl; cur.tla = s.tla; cur.fin = s.fin; cur.asm = s.asm; cur.finX = s.finX; cur.asmX = s.asmX; }
function after(s, k){ return Math.max(nowSec(), ((s.done || {})[k] || 0) + 1, ((s.un || {})[k] || 0) + 1); }   // always later than the change before it, even when this tablet's clock is slow
function setTick(key, on){ var m = after(cur, key); cur.un = cur.un || {}; if (on){ cur.done[key] = m; delete cur.un[key]; } else { delete cur.done[key]; cur.un[key] = m; } }
function wLoad(id){ return decodeProg(lsGet(WPROG + id)); }
function wSave(id, w){ lsSet(WPROG + id, encodeProg(w)); }
function writeWSum(id, w, n){ var old = lsGet(WSUM + id) || {}, nn = n != null ? n : (old.n || w.tot || 0), d = Object.keys(w.done).length; lsSet(WSUM + id, { d: nn ? Math.min(d, nn) : d, n: nn, fin: w.fin || null }); }
function setWTick(key, on){ var w = cur.w, m = after(w, key); if (on){ w.done[key] = m; delete w.un[key]; w.tl.push(Date.now()); } else { delete w.done[key]; w.un[key] = m; } }
function saveW(){
  if (!cur) return;
  cur.w.t = Date.now(); cur.w.name = cur.f.name; cur.w.tot = weldKeys().length;
  wSave(cur.f.id, cur.w); writeWSum(cur.f.id, cur.w, cur.w.tot); markUnsent(WPROG + cur.f.id, wId(cur.f.id), cur.f.name);
  clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 800);
}
function writeSum(id, s, total){ var old = lsGet(SUM + id) || {}; lsSet(SUM + id, { done: s.dn != null ? s.dn : old.done, total: total != null ? total : old.total, fin: s.fin || null, asm: s.asm || null }); }
function saveLocal(){
  if (!cur) return;
  var tot = 0, dn = 0; cur.items.forEach(function(it){ var ks = itemKeys(it); tot += ks.length; ks.forEach(function(k){ if (cur.done[it.sh.name + '|' + k]) dn++; }); });
  cur.tot = tot; lsSet(progKey(cur.f.id), encodeProg(curState()));
  writeSum(cur.f.id, { dn: dn, fin: cur.fin, asm: cur.asm }, tot);
}
function saveProg(){
  if (!cur) return;
  cur.t = Date.now(); saveLocal(); markUnsent(progKey(cur.f.id), cur.f.id, cur.f.name);
  if (cur.f.remake && cur.tot && cutKeys('cut').concat(cutKeys('asm')).every(function(k){ return cur.done[k]; })) remakeDone(cur.f.remake);
  clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 800);
}
// pull the backend copy, merge, show any changes from the other tablet, push back what the backend is missing
var syncing = false, syncAgain = false;
function typingName(){ var a = document.activeElement; return !!(a && a.tagName === 'INPUT' && a.closest('#fin')); }
function syncNow(){
  if (!cur) return;
  if (syncing){ syncAgain = true; return; }
  syncing = true; var id = cur.f.id, changed = false;
  var live = function(){ return cur && cur.f.id === id; };
  // sending is save.js's job (it also covers jobs that aren't open); this brings the other tablets' changes in and hands over anything missing
  // the shop's record (cutting + assembly): Shop Cuts merges both ways; Shop Welds only reads it
  var main = pApi('progget', { id: id }).then(function(r){
    if (!live()) return;
    var remote = decodeProg(r.prog ? JSON.parse(r.prog) : null), mine = curState(), m = mergeProg(mine, remote);
    if (recSig(m) !== recSig(mine)){ applyState(m); saveLocal(); changed = true; }
    if (!WELD && recSig(m) !== recSig(remote)) markMissing(progKey(id), id, m.name);
  }).catch(function(){});
  // the weld record: Shop Welds merges both ways; Shop Cuts only reads it, once the job is assembled
  var wanted = WELD || cur.asm || cur.w.fin || Object.keys(cur.w.done).length;
  var weld = !wanted ? Promise.resolve() : pApi('progget', { id: wId(id) }).then(function(r){
    if (!live()) return;
    var remote = decodeProg(r.prog ? JSON.parse(r.prog) : null), mine = cur.w, m = mergeProg(mine, remote);
    if (recSig(m) !== recSig(mine)){ cur.w = m; wSave(id, m); writeWSum(id, m); changed = true; }
    if (WELD && recSig(m) !== recSig(remote)) markMissing(WPROG + id, wId(id), m.name);
  }).catch(function(){});
  Promise.all([main, weld]).then(function(){
    if (changed && live() && !typingName()){ var y = window.scrollY; renderCur(); window.scrollTo(0, y); }   // not while a name is being typed in: it would be wiped
    syncing = false; if (syncAgain){ syncAgain = false; syncNow(); }
  });
}
// live: an open job checks for the other tablet's ticks every 30 seconds, and straight away when the app comes back to the front
setInterval(function(){ if (cur && !document.hidden && !el('job').hidden) syncNow(); }, 30000);
document.addEventListener('visibilitychange', function(){ if (!document.hidden){ if (cur && !el('job').hidden) syncNow(); else if (!el('list').hidden) loadList(); } });
// the job list re-checks Drive every minute while it's on screen (new jobs, priority changes from the office)
setInterval(function(){ if (!document.hidden && !el('list').hidden && el('modal').hidden) loadList(); }, 60000);
// the job list: pull every job's progress so the counts and sign-offs match the other tablet
function pullW(id){
  return pApi('progget', { id: wId(id) }).then(function(r){
    wChecked[id] = 1; if (!r.prog) return;
    var m = mergeProg(wLoad(id), decodeProg(JSON.parse(r.prog)));
    wSave(id, m); writeWSum(id, m);
  });
}
function mgrDone(){ return (doneJobs || []).filter(function(d){ return d.doneAt >= WELD_START && !wLoad(d.id).fin; }); }
function pullAll(then){
  var mgrOn = !el('mgr').hidden;
  return Promise.all(jobs.concat(WELD ? [] : remakes.map(remakeJob)).map(function(f){
    return pApi('progget', { id: f.id }).then(function(r){
      var m = decodeProg(lsGet(progKey(f.id))), remote = r.prog ? decodeProg(JSON.parse(r.prog)) : null;
      if (remote){
        m = mergeProg(m, remote);
        lsSet(progKey(f.id), encodeProg(m));
        var old = lsGet(SUM + f.id) || {}, dn = Object.keys(m.done).length, tot = m.tot || old.total;
        writeSum(f.id, { dn: tot ? Math.min(dn, tot) : dn, fin: m.fin, asm: m.asm }, tot || undefined);
      }
      // send up anything this tablet has that the backend is missing: a sign-off or ticks whose save didn't get through
      // (e.g. Back tapped right after signing off), so the other tablet and Shop Welds see it too
      if (!WELD && (m.fin || m.asm || Object.keys(m.done).length) && (!remote || recSig(m) !== recSig(remote))) markMissing(progKey(f.id), f.id, m.name || f.name);
      // weld progress: always on the weld tablet and the manager screen; on the shop tablets only once a job is assembled
      if (WELD || mgrOn || m.asm) return pullW(f.id);
    }).catch(function(){});
  }).concat(lateCand().map(function(f){ return pullW(f.id).catch(function(){}); }), !mgrOn ? [] : mgrDone().map(function(d){
    // manager screen: jobs completed since welding started that this device hasn't got the records for yet (asked for once each)
    return pullW(d.id).then(function(){ if (lsGet(progKey(d.id))) return; return pApi('progget', { id: d.id }).then(function(r){ if (r.prog) lsSet(progKey(d.id), encodeProg(decodeProg(JSON.parse(r.prog)))); }); }).catch(function(){});
  }))).then(function(){ if (!el('list').hidden) renderList(false); else if (!el('mgr').hidden) renderMgr(); catchUpCompleted(); prefetch(); if (then) then(); });
}
function counts(it){
  if (it.asmTab) return { d: 0, n: 0 };   // its boxes are the Cuts tab's rail-tag keys, already counted there
  if (WELD){ if (it.sh.name !== 'CUT SHEET') return { d: 0, n: 0 }; var wk = weldRows(it); return { d: wk.filter(function(x){ return cur.w.done[x.key]; }).length, n: wk.length }; }
  var ks = itemKeys(it), d = ks.filter(function(k){ return cur.done[it.sh.name + '|' + k]; }).length; return { d: d, n: ks.length }; }
// tab badge: on the Screens and Custom posts tabs count whole screens / posts (a row is done when all its boxes are), not boxes
// tab badges count things, not boxes: the Posts tab counts posts, every other tab counts rows (rails, units, panels, screens)
function tabCounts(it){
  if (it.asmTab){ var ak = asmKeys(); return { n: ak.length, d: ak.filter(function(x){ return cur.done[x.key]; }).length }; }
  if (!WELD && it.sh.name === 'CUT SHEET' && cur.items.some(function(x){ return x.asmTab; })){   // Cuts: cut boxes only, assembly has its own tab
    var ck = Object.keys(it.L.chk).filter(function(k){ return !/rail tag/i.test(it.L.chk[k].head || ''); }), rws = {}; if (ck.length){ ck.forEach(function(k){ var r = k.split(':')[0]; (rws[r] = rws[r] || []).push(it.sh.name + '|c' + k); });
    var rk = Object.keys(rws); return { n: rk.length, d: rk.filter(function(r){ return rws[r].every(function(k){ return cur.done[k]; }); }).length }; } }
  if (WELD || it.view) return counts(it);
  var keys = Object.keys(it.L.chk).filter(function(k){ return !it.gtab || gateRowOk(it, k.split(':')[0]); });
  if (it.label === 'Posts' && (keys.length || cur.items.some(function(x){ return x.cpFake; }))) return postCounts(it, keys);
  if (!keys.length) return counts(it);
  var rows = {}; keys.forEach(function(k){ var r = k.split(':')[0]; (rows[r] = rows[r] || []).push(it.sh.name + '|c' + k); });
  var rs = Object.keys(rows); return { n: rs.length, d: rs.filter(function(r){ return rows[r].every(function(k){ return cur.done[k]; }); }).length };
}
// Posts: each section (cutting, blocking, bracketing…) has a ✓ header row; a row's Qty says how many posts it is (1 if there's no Qty column).
// Total = the posts in the cutting sections; done = the posts that are through every section (the least-finished section decides).
function postCounts(it, keys){
  var L = it.L, T = function(r, c){ return String(L.txt(r, c) || '').trim(); }, secs = {};
  keys.forEach(function(k){ var p = k.split(':'), r = +p[0], c = +p[1], h = r - 1;
    while (h > 0 && T(h, c) !== '✓') h--;
    var sc = secs[h] = secs[h] || { tot: 0, dn: 0, h: h, title: '' };
    if (!sc.qc){ sc.qc = -1; for (var q = 1; q <= (it.sd.maxC || 30); q++) if (/^qty$/i.test(T(h, q))){ sc.qc = q; break; }
      for (var t = h - 1; t > 0 && t >= h - 3 && !sc.title; t--) sc.title = T(t, 1); }
    var n = sc.qc > 0 ? cpNum(T(r, sc.qc)) : 1; if (sc.qc > 0 && !(n > 0)) return; if (!(n > 0)) n = 1;   // Qty 0 rows aren't posts
    sc.tot += n; if (cur.done[it.sh.name + '|c' + k]) sc.dn += n; });
  var list = Object.keys(secs).map(function(h){ return secs[h]; }).filter(function(sc){ return sc.tot > 0; }).sort(function(a, b){ return a.h - b.h; });
  // custom posts (sections 1b · 2b · 3b on this tab tick the Custom posts tab's boxes): one post per row there, done when all its boxes are ticked
  var cpI = cur.items.filter(function(x){ return x.cpFake; })[0], cpN = 0, cpD = 0;
  if (cpI){ var rows = {}; Object.keys(cpI.L.chk).forEach(function(k){ var r = k.split(':')[0]; (rows[r] = rows[r] || []).push(cpI.sh.name + '|c' + k); });
    Object.keys(rows).forEach(function(r){ cpN++; if (rows[r].every(function(k){ return cur.done[k]; })) cpD++; }); }
  if (cpI) list = list.filter(function(sc){ return !/custom post/i.test(sc.title); });   // those rows are the Custom posts tab's posts, counted above
  if (!list.length) return cpN ? { n: cpN, d: cpD } : counts(it);
  // the posts themselves: the first section plus any custom posts section; blocking / bracketing / weld-on sections only track progress
  var tot = list.filter(function(sc, i){ return i === 0 || (/custom posts?$/i.test(sc.title.replace(/^\d+\s*·\s*/, '')) && !/block|bracket/i.test(sc.title)); }).reduce(function(t, sc){ return t + sc.tot; }, 0) || list[0].tot;
  var f = Math.min.apply(null, list.map(function(sc){ return sc.tot ? sc.dn / sc.tot : 1; }));
  var tot2 = tot - list.filter(function(sc, i){ return i > 0 && /custom posts?$/i.test(sc.title.replace(/^\d+\s*·\s*/, '')); }).reduce(function(t, sc){ return t + sc.tot; }, 0);
  return { n: tot2 + cpN, d: Math.floor(tot2 * f + 1e-9) + cpD };
}
function renderTabs(){
  el('tabs').innerHTML = cur.items.map(function(it, k){
    if (cutsGone(it)) return '';
    if (!WELD && it.cpFake) return '';   // Shop Cuts: custom posts are listed on the Cuts tab under their rail
    var c = tabCounts(it);
    return '<button type="button" class="tab' + (k === cur.tab ? ' on' : '') + (c.n && c.d === c.n ? ' full' : '') + '" data-tab="' + k + '" role="tab" aria-selected="' + (k === cur.tab) + '">' + esc(WELD && WELD_BOXES && it.sh.name === 'CUT SHEET' ? 'Welds' : it.label) + (c.n ? '<small>' + c.d + '/' + c.n + '</small>' : '') + '</button>';
  }).join('');
  var tot = 0, dn = 0; cur.items.forEach(function(it){ var c = counts(it); tot += c.n; dn += c.d; });
  el('jobBar').style.width = (WELD && !WELD_BOXES ? (cur.w.fin ? 100 : 0) : tot ? Math.round(dn / tot * 100) : 0) + '%';
  el('jobSub').textContent = WELD && !WELD_BOXES ? (cur.w.fin ? 'Welded · ' + cur.w.fin.by : asmOK() ? 'Ready to weld' : 'Still in the shop') : WELD ? (tot ? dn + ' of ' + tot + ' welded' : 'Nothing to weld on this job') : (tot ? dn + ' of ' + tot + ' ticked' : 'Ready to fab');
}
// screens whose posts float (FL types on the Custom posts tab): say so up top on the Screens and Custom posts tabs, so nobody welds base plates on
function floatBanner(it){
  if (!it || !/^(SCREENS|CUSTOM POST CUT)$/.test(it.sh.name)) return '';
  var ct = cur.items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0], cp = cur.items.filter(function(x){ return x.cpFake; })[0];
  if (!ct || !ct.scrTags || !cp) return '';
  var tags = []; customRails(cp.sd).forEach(function(rl){ if (ct.scrTags.indexOf(String(rl.tag)) >= 0 && rl.posts.length && rl.posts.every(function(p){ return /^fl\b|float/i.test(p.type); })) tags.push(rl.tag); });
  return tags.length ? '<div class="jobnote fltnote"><b>Floating</b><span>Screen ' + tags.map(esc).join(', ') + ': the posts float. No base plates. Don’t weld plates on.</span></div>' : '';
}
function renderCur(){
  if (!WELD && cur.items[cur.tab] && cur.items[cur.tab].cpFake){ var ci = cur.items.map(function(x){ return x.sh.name; }).indexOf('CUT SHEET'); if (ci >= 0) cur.tab = ci; }
  if (cutsGone(cur.items[cur.tab])){ var si = cur.items.map(function(x){ return x.sh.name; }).indexOf('SCREENS'); cur.tab = si >= 0 ? si : 0; }
  var it = cur.items[cur.tab];
  if (!it){ el('sheet').innerHTML = '<p class="empty" style="padding:24px;font-size:19px;font-weight:700">Nothing for the shop in this file. It has no cut sheet, post sheet or screen units the app can read. Ask Matt to check it.</p>'; return; }
  el('sheet').innerHTML = noteBanner(cur.f.src || cur.f.id) + floatBanner(it) + renderSheet(cur.book, it, cur.done);
  fitSheet();
  var c = counts(it);
  renderFin(); if (cur.f.hold) el('fin').hidden = true;
  if (cur.f.hold) el('legend').innerHTML = '<span class="holdnote">' + LOCK + ' On hold: the office has this ready, but don’t start it yet. Look only, nothing ticks.</span>';
  else if (WELD && !WELD_BOXES) el('legend').innerHTML = '<span>This tablet is for looking: the small boxes show what the shop has cut and assembled. When the whole job is welded, sign off Welding complete.</span>';
  else if (WELD) el('legend').innerHTML = c.n ? '<span>Tap a rail’s Weld box when it’s welded. Tap again to undo. The small boxes show what the shop has cut and assembled.</span>' : '<span>Here to look at. Welds are ticked on the Welds tab.</span>';
  else if (it.asmTab) el('legend').innerHTML = '<span>Tap a rail when it’s assembled. Tap again to undo.</span>';
  else el('legend').innerHTML = it.view ? '<span>' + (it.gates ? 'The gate as built, from the template. Nothing to tick here.' : 'Totals for the job. Nothing to tick here.') + '</span>' : (c.n ? '<span>Tap a box when it’s cut. Tap again to undo.</span>' : '');
  renderTabs();
}
// shrink a wide sheet to fit the screen (down to 75%), then scroll sideways if it still doesn't fit
function fitSheet(){
  var ts = [].slice.call(el('sheet').querySelectorAll('table.sheet')), w = el('sheet').parentNode; if (!ts.length) return;
  // a sheet can have more than one table (fence cuts, info blocks): size them all by the widest one
  ts.forEach(function(x){ x.style.zoom = 1; });
  var t = ts.reduce(function(a, b){ return b.scrollWidth > a.scrollWidth ? b : a; });
  var z = Math.min(1, (w.clientWidth - 4) / t.scrollWidth);
  ts.forEach(function(x){ x.style.zoom = Math.max(0.75, z); x.style.setProperty('--z', Math.max(0.75, z)); });
  // sticky offsets inside a zoomed table get zoomed too, so the headings' offset is divided back out
  t.style.setProperty('--z', Math.max(0.75, z));
  // when it fits, let the column headings stick to the top while scrolling down
  // measured after zooming (narrow phones can lay the table out wider once it's zoomed)
  var fits = t.scrollWidth * Math.max(0.75, z) <= w.clientWidth + 2 && t.getBoundingClientRect().width <= w.getBoundingClientRect().width + 2;
  w.style.overflowX = fits ? 'visible' : 'auto';
  // when it scrolls sideways the wrapper becomes the sticky box, and a heading near the top of a short table got pushed down over the rows: no sticking then
  ts.forEach(function(x){ x.classList.toggle('nostick', !fits); });
}
window.addEventListener('resize', function(){ if (cur) fitSheet(); });
// the job header + tabs tuck away while scrolling down the sheet and come straight back on the way up
(function(){
  var lastY = window.scrollY, ticking = false, top = el('jobtop');
  function setH(){ document.documentElement.style.setProperty('--toph', top.offsetHeight + 'px'); }
  function tuck(on){ if (document.body.classList.contains('tuck') !== on) document.body.classList.toggle('tuck', on); }
  function onScroll(){
    ticking = false;
    var y = window.scrollY, d = y - lastY;
    if (el('job').hidden || y < top.offsetHeight){ tuck(false); lastY = y; return; }
    if (d > 8){ tuck(true); lastY = y; }        // going down: hide
    else if (d < -4){ tuck(false); lastY = y; } // any move back up: show
  }
  window.addEventListener('scroll', function(){ if (!ticking){ ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  window.addEventListener('resize', setH);
  if (window.ResizeObserver) new ResizeObserver(setH).observe(top);
  setH();
})();
el('tabs').addEventListener('click', function(e){ var b = e.target.closest('[data-tab]'); if (!b) return; cur.tab = +b.getAttribute('data-tab'); lsSet(UI + 'tab:' + cur.f.id, cur.tab); renderCur(); window.scrollTo(0, 0); });
el('sheet').addEventListener('click', function(e){
  if (!cur) return;
  if (cur.f.hold && !e.target.closest('.laybtn,[data-sort],[data-act="laysall"]')){ if (e.target.closest('td.chk,td.wchk,tr[data-row],[data-pk],[data-act="secall"]')) msg('This job is on hold. Look only, don’t start it yet.', true); return; }
  var wt = e.target.closest('td.wchk');
  if (wt){ var wk = wt.getAttribute('data-wkey'); setWTick(wk, !cur.w.done[wk]); saveW(); var yw = window.scrollY; renderCur(); window.scrollTo(0, yw); return; }
  if (WELD && !e.target.closest('.laybtn')) return;   // the welder's tablet only ticks welds (and opens layouts)
  var cpb = e.target.closest('[data-cpkeys]');
  if (cpb && !WELD){ var ks = cpb.getAttribute('data-cpkeys').split(','), allOn = ks.every(function(k){ return cur.done[k]; });
    ks.forEach(function(k){ if (allOn) setTick(k, false); else if (!cur.done[k]){ setTick(k, true); stamp(tickKind(k)); } }); saveProg(); var yc = window.scrollY; renderCur(); window.scrollTo(0, yc); return; }
  var pkb = e.target.closest('[data-pk]');
  if (pkb && cur){ setTick(PK_KEY, pkb.getAttribute('data-pk') === '1'); saveProg(); var y2 = window.scrollY; renderCur(); window.scrollTo(0, y2); return; }
  var sbb = e.target.closest('[data-sort]');
  if (sbb){ cur.sort = sbb.getAttribute('data-sort'); lsSet('shop-sort:' + cur.f.id, cur.sort); msg(''); var y1 = window.scrollY; renderCur(); window.scrollTo(0, y1); return; }
  var pka = e.target.closest('[data-act="pkall"]');
  if (pka){ var pit = cur.items[cur.tab], pks = Object.keys(pit.L.chk).map(function(k){ return 'PICKETS|c' + k; }), pall = pks.every(function(k){ return cur.done[k]; });
    var pgo = function(){ var y = window.scrollY; if (pall) pks.forEach(function(k){ setTick(k, false); }); else { pks.forEach(function(k){ if (!cur.done[k]) setTick(k, true); }); stamp('cut'); } saveProg(); renderCur(); window.scrollTo(0, y); };
    if (pall) confirmBox('Untick every picket box?', pgo); else pgo(); return; }
  var pa = e.target.closest('[data-act="secall"]');
  if (pa){
    var sr = +pa.getAttribute('data-sec'), ps = sheetSections(cur.items[cur.tab]).filter(function(sc){ return sc.row === sr; })[0]; if (!ps) return;
    var all = ps.keys.every(function(k){ return cur.done[k]; }), was = postsCutDone();
    var go = function(){ var y = window.scrollY; if (all) ps.keys.forEach(function(k){ setTick(k, false); }); else { ps.keys.forEach(function(k){ if (!cur.done[k]) setTick(k, true); }); stamp(/^(block|bracket)/i.test(ps.label) ? 'asm' : 'cut'); } saveProg(); renderCur(); window.scrollTo(0, y); blockCheck(was); };
    if (all) confirmBox('Untick everything under “' + topWords(ps.label).replace(/ (cut|done)$/, '') + '”?', go); else go();
    return;
  }
  if (e.target.closest('[data-act="laysall"]')){ cur.showLays = !cur.showLays; var y2 = window.scrollY; renderCur(); window.scrollTo(0, y2); return; }
  var b3 = e.target.closest('[data-u3d]'); if (b3) return open3d(b3.getAttribute('data-u3d'));
  var lb = e.target.closest('.laybtn');
  if (lb){ var un = lb.getAttribute('data-unit'); cur.open[un] = !layOpen(un); var y0 = window.scrollY; renderCur(); window.scrollTo(0, y0); return; }
  var td = e.target.closest('td.chk'), tr = e.target.closest('tr[data-row]'), key = td ? td.getAttribute('data-key') : tr ? tr.getAttribute('data-row') : null;
  if (!key) return;
  var was = postsCutDone(), topWas = topRailsDone();
  cur.lastKey = key;
  if (cur.done[key]){ setTick(key, false); toastUndo('Check removed', function(){ if (!cur || cur.done[key]) return; setTick(key, true); saveProg(); var y3 = window.scrollY; renderCur(); window.scrollTo(0, y3); }); } else { setTick(key, true); stamp(tickKind(key)); }
  if (!topWas && topRailsDone() && (cur.sort === 'long' || cur.sort === 'short' || cur.sort === 'opt')){
    // every top rail is cut: he moves on to channels, so the list does too
    cur.sort = cur.sort === 'short' ? 'cshort' : 'clong'; lsSet('shop-sort:' + cur.f.id, cur.sort);
    saveProg(); renderCur(); window.scrollTo(0, 0);
    msg('All top rails are cut. Now sorted by ' + (cur.sort === 'clong' ? 'Longest' : 'Shortest') + ' Channel.', true);
    return;
  }
  saveProg(); var y = window.scrollY; renderCur(); window.scrollTo(0, y); blockCheck(was);
});
var openSeq = 0;   // two jobs tapped one after the other, or Back while one is loading: only the last tap counts
function openJob(f){
  msg(''); var seq = ++openSeq;
  var show = function(b64, note){
    return parseBook(b64).then(function(book){
      rememberInfo(f, book);
      if (book.raw){
        cur = null; el('list').hidden = false; el('job').hidden = true;
        msg('“' + f.name.replace(/\.xlsx$/i, '') + '” hasn’t been opened and saved in Excel yet, so its numbers aren’t worked out. Ask the office to open it in Excel, save it, then refresh.');
        return;
      }
      return shopSheets(book).then(function(items){
        items.forEach(function(it){ it.L = layout(book, it); });
        if (!WELD) addAsmTab(items);
        if (f.remake){ items = items.filter(function(it){ return it.sh.name === 'CUT SHEET'; }); items.forEach(function(it){ remakeTrim(it.L, f.remake.tags); }); }
        var p = loadProg(f.id), tab0 = lsGet(UI + 'tab:' + f.id);
        var cutsTab = items.map(function(it){ return it.sh.name; }).indexOf('CUT SHEET');
        if (seq !== openSeq) throw 'moved on';
        var ds = decodeProg(p); cur = { f: f, book: book, items: items, t: ds.t, done: ds.done, un: ds.un, tl: ds.tl, tla: ds.tla, fin: ds.fin, asm: ds.asm, finX: ds.finX, asmX: ds.asmX, w: wLoad(f.id), sort: WELD ? '' : (lsGet('shop-sort:' + f.id) || ''), tab: tab0 != null && tab0 < items.length && !WELD ? tab0 : (cutsTab >= 0 ? cutsTab : 0), units: {}, open: {} };
        var inSh = book.sheets.filter(function(s){ return s.name === 'INPUT'; })[0];
        if (inSh) return parseSheet(book, inSh).then(function(sd){
          cur.units = readUnits(sd); cur.block = readBlock(sd); cur.mount = cellVal(sd, 7, 2); cur.post = cellVal(sd, 10, 2);
          // top mount: the welder starts on the Post Sheet (post numbers and base plates)
          if (WELD && isTop()){ var pi = items.map(function(it){ return it.sh.name; }).indexOf('POST SHEET'); if (pi >= 0) cur.tab = pi; }
          return items;
        });
        return items;
      }).then(function(items){
        el('jobName').textContent = f.name.replace(/\.xlsx$/i, '');
        el('list').hidden = true; el('job').hidden = false; window.scrollTo(0, 0);
        renderCur(); saveLocal();
        try { localStorage.setItem(UI + 'open', f.id); } catch (e) {}
        msg(note || '', true);
        // pick up ticks made on the other tablet (merged, never overwritten)
        syncNow();
      });
    }).catch(function(e){ if (e === 'moved on' || seq !== openSeq) return; msg('Couldn’t read that cut sheet: ' + (e && e.message ? e.message : e)); });
  };
  var fid = f.src || f.id;   // a remake opens its job's file
  fileGet(fid).then(function(local){
    if (local && local.updated >= f.updated) return show(local.b64);
    msg('Opening ' + f.name.replace(/\.xlsx$/i, '') + '…', true);
    return jobFetch(f, fid).then(function(r){
      filePut({ id: fid, name: f.name, updated: f.updated, b64: r.b64 });
      return show(r.b64, local ? 'A newer version came in from the office.' : '');
    }, function(e){
      if (seq !== openSeq) return;
      if (local) return show(local.b64, 'No signal, so this is the copy saved on the tablet.');
      if (e.code === 'pin') return askPin('Enter the crew PIN once on this tablet.', function(){ openJob(f); });
      msg('Couldn’t open it (' + (e.message || 'no signal') + '). Open it once with signal and it stays on the tablet.');
    });
  });
}
// ---------- Job complete: appears on the Cut Sheet once every box there is ticked ----------
var SHOP_CREW = ['Dave', 'Jim'], WELD_CREW = ['Ian'], CREW = WELD ? WELD_CREW : SHOP_CREW;
var FIELD_CREW = [];   // field employees who sometimes help in the shop; names typed on the tablet are remembered too
function otherNames(){ var a = (WELD ? SHOP_CREW : WELD_CREW).concat(FIELD_CREW, lsGet('shop-others') || []), seen = {}; return a.filter(function(n){ var k = n.toLowerCase(); if (seen[k] || CREW.some(function(s){ return s.toLowerCase() === k; })) return false; seen[k] = 1; return true; }).sort(); }
function cutItem(){ return cur && cur.items.filter(function(it){ return it.sh.name === 'CUT SHEET' && !cutsGone(it); })[0]; }
// a job that's only privacy screens: every rail on the Cut Sheet is cut on the Screens tab, so the Cuts tab has nothing to tick and is hidden
function scrOnly(){ return !!(cur && cur.items.some(function(x){ return cutsGone(x); })); }
// screen-only railing job: Cutting complete = every Screens cut box + every custom post box; Assembly complete = each screen's Assembled box
function scrOnlyKeys(kind){ var out = [];
  cur.items.forEach(function(x){ if (x.sh.name !== 'SCREENS' && x.sh.name !== 'CUSTOM POST CUT') return;
    Object.keys(x.L.chk).forEach(function(k){ var asm = x.sh.name === 'SCREENS' && /^assembled$/i.test(x.L.chk[k].head || ''); if (asm === (kind === 'asm')) out.push(x.sh.name + '|c' + k); }); });
  return out; }
function cutsGone(it){ return !WELD && it && it.sh.name === 'CUT SHEET' && it.scrTags && it.scrTags.length > 0 && it.L && !Object.keys(it.L.chk).length; }
// two sign-offs on the Cut Sheet: Cutting complete once every Top rail and Channel box is ticked,
// Assembly complete once every Rail tag box is ticked
var STAGES = [
  { k: 'fin', kind: 'cut', title: 'Cutting complete', ask: 'Every top rail and channel is ticked. Who finished cutting?', un: 'Some top rail or channel boxes were unticked after cutting was signed off.' },
  { k: 'asm', kind: 'asm', title: 'Assembly complete', ask: 'Every rail tag is ticked. Who finished assembly?', un: 'Some rail tags were unticked after assembly was signed off.' }
];
var WSTAGE = { k: 'wld', title: 'Welding complete', ask: WELD_BOXES ? 'Every rail is ticked. Who finished welding?' : 'Tap your name when this whole job is welded.', un: 'Some rails were unticked after welding was signed off.' };
function asmOK(){ return !!(cur.asm || cur.f.late || isPreview()); }
function stageCard(st, all, rec){
  var k = st.k;
  if (rec){
    var at = new Date(rec.at);
    return '<div class="fin complete"><div class="fh"><span class="fbox on">✓</span><div><b>' + st.title + '</b><span>' + esc(rec.by) + ' · ' + esc(at.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + esc(at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + '</span></div></div>' +
      (!all ? '<p class="fnote">' + st.un + '</p>' : '') +
      '<div class="frow"><button type="button" class="btn" data-fin="undo" data-st="' + k + '">Undo ' + st.title.toLowerCase() + '</button></div></div>';
  }
  return '<div class="fin"><div class="fh"><span class="fbox"></span><div><b>' + st.title + '</b><span>' + st.ask + '</span></div></div>' +
    '<div class="frow">' + CREW.map(function(n){ return '<button type="button" class="btn pri big" data-fin="name" data-st="' + k + '" data-n="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') +
    '<button type="button" class="btn big" data-fin="other" data-st="' + k + '">Other…</button></div>' +
    '<div class="frow fother" id="other_' + k + '" hidden><select id="sel_' + k + '" aria-label="Who finished ' + st.title.toLowerCase() + '">' +
    otherNames().map(function(n){ return '<option>' + esc(n) + '</option>'; }).join('') + '<option value="__new">Someone else (type a name)</option></select>' +
    '<input id="new_' + k + '" type="text" placeholder="Name" autocomplete="off" aria-label="Name" maxlength="40" hidden><button type="button" class="btn pri big" data-fin="otherok" data-st="' + k + '">Done</button><button type="button" class="btn" data-fin="forget" data-st="' + k + '" hidden>Remove this name</button></div></div>';
}
function renderFin(){
  var box = el('fin'), ci = cutItem(), it = cur.items[cur.tab];
  var mech = !ci && mechItems().length > 0, so = !ci && !mech && scrOnly(), gate = !ci && gateJob();
  var onIt = ci ? (it === ci || !!(it && it.asmTab)) : gate ? !!(it && it.sh.name === 'GATE CUTS') : so ? !!(it && /^(SCREENS|CUSTOM POST CUT)$/.test(it.sh.name)) : mech ? !!(it && /^MECH (CUTS|POSTS)$/.test(it.sh.name)) : !!(it && (SCREEN_RE.test(it.sh.name) || it.virt));   // mech jobs: under the Cuts and Posts tabs   // screen jobs: under the Screens and Posts tabs
  if ((!WELD && !onIt) || cur.f.remake){ box.hidden = true; return; }   // remakes clear themselves when every box is ticked   // the weld tablet shows its sign-off under every tab
  var h = '', when = function(rec){ var at = new Date(rec.at); return esc(rec.by) + ' · ' + esc(at.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + esc(at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })); };
  if (WELD){
    var allW = weldAll();
    if (cur.w.fin || (allW && asmOK())) h = stageCard(WSTAGE, allW, cur.w.fin);
    else if (allW) h = '<div class="fin"><div class="fh"><span class="fbox"></span><div><b>Still in the shop</b><span>Welding complete can be signed off here once Assembly complete is signed off in Shop Cuts.</span></div></div></div>';
  } else {
    var SCR_ASK = { fin: ['Every top rail, channel and post is ticked. Who finished cutting?', 'Some cut boxes were unticked after cutting was signed off.'], asm: ['Every screen is ticked as assembled. Who finished assembly?', 'Some screens were unticked after assembly was signed off.'] };
    if (mech) SCR_ASK = { fin: ['Every channel, post, bracket and angle is ticked. Who finished cutting?', 'Some cut boxes were unticked after cutting was signed off.'], asm: ['Every panel is ticked as assembled. Who finished assembly? This sends the job to welding for the weld-on brackets.', 'Some panels were unticked after assembly was signed off.'] };
    if (gate) SCR_ASK = { fin: ['Every gate part is ticked. Who finished cutting?', 'Some gate parts were unticked after cutting was signed off.'], asm: ['Is the gate built and ready to weld? Who finished assembly? This sends it to welding.', 'Some gate parts were unticked after assembly was signed off.'] };
    if (so) SCR_ASK = { fin: ['Every screen cut and custom post is ticked. Who finished cutting?', 'Some cut boxes were unticked after cutting was signed off.'], asm: ['Every screen is ticked as assembled. Who finished assembly?', 'Some screens were unticked after assembly was signed off.'] };
    STAGES.forEach(function(st){ if (!ci) st = Object.assign({}, st, { ask: SCR_ASK[st.k][0], un: SCR_ASK[st.k][1] }); var all = allDone(cutKeys(st.kind)); if (gate && st.k === 'asm' && !cur.fin && !cur.asm) return; if (all || cur[st.k]) h += stageCard(st, all, cur[st.k]); });
    // welding is the last stage and is signed off on the weld tablet; here it only shows where the job is at
    if (cur.w.fin) h += '<div class="fin complete"><div class="fh"><span class="fbox on">✓</span><div><b>Welding complete</b><span>' + when(cur.w.fin) + '</span></div></div></div>';
    else if (cur.asm){ var wn = weldKeys().length, wd = Math.min(wn, Object.keys(cur.w.done).length); h += '<div class="fin"><div class="fh"><span class="fbox"></span><div><b>At welding</b><span>' + (wd ? wd + ' of ' + wn + ' rails welded. ' : '') + 'The job is on the weld tablet now. It moves to Completed when Welding complete is signed off there.</span></div></div></div>'; }
  }
  box.hidden = !h; box.innerHTML = h;
  (WELD ? [WSTAGE] : STAGES).forEach(function(st){
    var sel = el('sel_' + st.k), nw = el('new_' + st.k); if (!sel) return;
    var fg = document.querySelector('[data-fin="forget"][data-st="' + st.k + '"]');   // names typed in by mistake can come off the list
    var sync = function(){ if (fg) fg.hidden = (lsGet('shop-others') || []).indexOf(sel.value) < 0; nw.hidden = sel.value !== '__new'; if (!nw.hidden) setTimeout(function(){ nw.focus(); }, 50); };
    sel.onchange = sync; sync();
  });
}
function signOff(k, name){
  name = String(name || '').trim(); if (!name) return;
  if (!SHOP_CREW.concat(WELD_CREW, FIELD_CREW).some(function(n){ return n.toLowerCase() === name.toLowerCase(); })){
    var o = lsGet('shop-others') || []; if (!o.some(function(n){ return n.toLowerCase() === name.toLowerCase(); })){ o.push(name); lsSet('shop-others', o); }
  }
  var y = window.scrollY;
  // Welding complete is the last sign-off: it sends the hard copy and moves the job to Completed
  if (k === 'wld'){ cur.w.fin = { by: name, at: Date.now() }; saveW(); renderCur(); window.scrollTo(0, y); sendComplete(); return; }
  cur[k] = { by: name, at: Math.max(Date.now(), (cur[k + 'X'] || 0) + 1) }; saveProg(); renderCur(); window.scrollTo(0, y);
}
el('fin').addEventListener('click', function(e){
  var b = e.target.closest('[data-fin]'); if (!b || !cur) return;
  var a = b.getAttribute('data-fin'), k = b.getAttribute('data-st'), st = (WELD ? [WSTAGE] : STAGES).filter(function(s){ return s.k === k; })[0]; if (!st) return;
  if (a === 'name') signOff(k, b.getAttribute('data-n'));
  else if (a === 'other'){ var o = el('other_' + k); o.hidden = !o.hidden; }
  else if (a === 'forget'){ var fs = el('sel_' + k), gone = fs.value; confirmBox('Take “' + gone + '” off the list of names on this tablet?', function(){ lsSet('shop-others', (lsGet('shop-others') || []).filter(function(n){ return n !== gone; })); renderFin(); var o2 = el('other_' + k); if (o2) o2.hidden = false; }); }
  else if (a === 'otherok'){ var sel = el('sel_' + k); if (sel.value === '__new'){ var v = el('new_' + k).value.trim(); if (!v) return el('new_' + k).focus(); signOff(k, v); } else signOff(k, sel.value); }
  else if (a === 'undo') confirmBox('Undo ' + st.title.toLowerCase() + ' for ' + cur.f.name.replace(/\.xls[xm]$/i, '') + '?', function(){ if (k === 'wld'){ cur.w.fin = null; cur.w.finX = Date.now(); saveW(); renderCur(); unComplete(cur.f.id); } else { var was = cur[k]; cur[k] = null; cur[k + 'X'] = Math.max(Date.now(), ((was && was.at) || 0) + 1); saveProg(); renderCur(); } });
});
// ---------- completed jobs: PDF hard copy to Drive, file moved to Completed ----------
// queued on the tablet when there's no signal (or Apps Script isn't updated yet) and sent next time the list loads
function pending(){ return lsGet('shop-pending') || []; }
function sendComplete(){
  if (!cur || !cur.w.fin) return;
  lsSet('shop-uncomplete', uncList().filter(function(x){ return x !== cur.f.id; }));   // signed again: an earlier undo that hasn't gone through no longer counts
  var job = { id: cur.f.id, name: cur.f.name, by: cur.w.fin.by, at: cur.w.fin.at, html: printHtml() };
  lsSet('shop-pending', pending().filter(function(p){ return p.id !== job.id; }).concat([job]));
  flushPending(true);
}
function unComplete(id){
  lsSet('shop-pending', pending().filter(function(p){ return p.id !== id; }));
  lsSet('shop-uncomplete', uncList().filter(function(x){ return x !== id; }).concat([id])); uncFlush();
}
// catch-up (Shop Welds only): a job whose Welding complete was signed off on another weld tablet
// but is still in Ready To Fab gets its hard copy made here and is moved to Completed
var catching = {};
function catchUpCompleted(){
  if (!WELD) return;
  jobs.forEach(function(f){
    if (!wLoad(f.id).fin || catching[f.id] || pending().some(function(x){ return x.id === f.id; })) return;
    catching[f.id] = 1;
    fileGet(f.id).then(function(local){
      return local && local.b64 ? local.b64 : apiNew('fabopen2', 'fabopen', { id: f.id }).then(function(r){ filePut({ id: f.id, name: f.name, updated: f.updated, b64: r.b64 }); return r.b64; });
    }).then(function(b64){ return parseBook(b64); }).then(function(book){
      if (book.raw) return;
      return shopSheets(book).then(function(items){
        items.forEach(function(it){ it.L = layout(book, it); });
        var q = decodeProg(lsGet(progKey(f.id))), w = wLoad(f.id); if (!w.fin) return;
        lsSet('shop-pending', pending().filter(function(x){ return x.id !== f.id; }).concat([{ id: f.id, name: f.name, by: w.fin.by, at: w.fin.at, html: printHtml({ name: f.name, items: items, done: q.done, fin: q.fin, asm: q.asm, w: w }) }]));
        flushPending(false);
      });
    }).catch(function(){}).then(function(){ setTimeout(function(){ delete catching[f.id]; }, 60000); });
  });
}
var flushing = false;
function flushPending(say){
  var list = pending(); if (!list.length || flushing) return; flushing = true;
  var job = list[0];
  pApi('complete', { id: job.id, by: job.by, at: job.at, html: job.html }, 120000).then(function(r){
    lsSet('shop-pending', pending().filter(function(p){ return p.id !== job.id; }));
    if (say && !r.preview) msg('Job complete. The PDF is saved in “Shop Cuts Completed” on Drive, and the job moved to Completed.', true);
    flushing = false; if (pending().length) flushPending(false); else if (!el('list').hidden) loadList();
  }, function(e){
    flushing = false;
    if (say) msg('Job complete. The Drive copy will be saved next time there’s signal' + (e && /unknown request/i.test(e.message || '') ? ' (the office needs to update the Apps Script)' : '') + '.', true);
  });
}
// the hard copy: every tab as the shop saw it, with ticks and who signed off; layouts and fab times are left out
function printHtml(o){
  o = o || { name: cur.f.name, items: cur.items, done: cur.done, fin: cur.fin, asm: cur.asm, w: cur.w };
  var c = function(x){ return esc(x); }, when = function(r){ return r ? c(r.by) + ', ' + c(new Date(r.at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) : '—'; };
  var h = '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;font-size:10pt;color:#222">' +
    '<h1 style="font-size:18pt;margin:0 0 4pt">' + c(o.name.replace(/\.xls[xm]$/i, '')) + '</h1>' +
    '<p style="margin:0 0 2pt"><b>Cutting complete:</b> ' + when(o.fin) + '</p><p style="margin:0 0 2pt"><b>Assembly complete:</b> ' + when(o.asm) + '</p><p style="margin:0 0 10pt"><b>Welding complete:</b> ' + when(o.w && o.w.fin) + '</p>';
  o.items.forEach(function(it){
    var L = it.L, pre = it.sh.name + '|', wr = {}, wc = false;
    if (it.sh.name === 'CUT SHEET' && o.w) weldRows(it).forEach(function(x){ wr[x.row] = x.key; wc = true; });
    h += '<h2 style="font-size:13pt;margin:14pt 0 4pt">' + c(it.label) + '</h2><table style="border-collapse:collapse;width:100%;font-size:9pt">';
    L.rows.forEach(function(r){
      var rc = L.cols.filter(function(cc){ return L.chk[r + ':' + cc]; }), allOn = rc.length && rc.every(function(cc){ return o.done[pre + 'c' + r + ':' + cc]; });
      h += '<tr' + (allOn ? ' style="background:#DCEFD8"' : '') + '>';
      if (wc) h += '<td style="border:1px solid #ccc;padding:2pt 4pt;' + (r === L.hdr ? 'background:#E7DFCF;font-weight:bold;' : '') + '">' + (r === L.hdr ? 'Weld' : wr[r] ? (o.w.done[wr[r]] ? '<b style="color:#2E6B2A">&#10003;</b>' : '<span style="color:#999">&#9633;</span>') : '') + '</td>';
      L.cols.forEach(function(cc){
        var k = r + ':' + cc, t;
        if (L.chk[k]) t = o.done[pre + 'c' + k] ? '<b style="color:#2E6B2A">&#10003;</b>' : '<span style="color:#999">&#9633;</span>';
        else t = c(L.txt(r, cc));
        h += '<td style="border:1px solid #ccc;padding:2pt 4pt;' + (r === L.hdr ? 'background:#E7DFCF;font-weight:bold;' : '') + '">' + t + '</td>';
      });
      h += '</tr>';
    });
    h += '</table>';
  });
  return h + '<p style="color:#888;font-size:8pt;margin-top:12pt">Saved by ' + (WELD ? 'Shop Welds' : 'Shop Cuts') + ' ' + c(new Date().toLocaleString()) + '</p></body></html>';
}
function confirmBox(text, then){
  var m = el('modal'); el('modalText').textContent = text; el('modalInput').hidden = true; m.hidden = false;
  el('modalNo').onclick = function(){ m.hidden = true; };
  el('modalYes').onclick = function(){ m.hidden = true; then(); };
}

// ---------- fab time: worked out from when boxes were ticked; only shown in the manager view ----------
// The manager PIN is checked by the Crew Job Board backend (kept in its Script Properties), so it isn't in this public code.
var MGR_API = 'https://script.google.com/macros/s/AKfycbydlE5l182hcs9PaOOMDPzRwoBIiyzwkDopbVJihlxNc3EHLLZeaEkeKofZ7PnaWnXH/exec';
function checkMgrPin(pin){
  return fetch(MGR_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'checkPin', pin: pin }) })
    .then(function(r){ return r.json(); }).then(function(r){ return !!(r && r.ok); });
}
var GAP = 25 * 60000;   // a gap longer than this between ticks is a break, overnight or weekend, and isn't counted
function fabTime(p, kind){
  var asm = kind === 'asm', tl = asm ? unpackTl(p.tlap) : progTl(p), ts = tl.slice(), so = asm ? p.asm : p.fin; if (so) ts.push(so.at);
  ts.sort(function(a, b){ return a - b; });
  var act = 0, i; for (i = 1; i < ts.length; i++){ var g = ts[i] - ts[i - 1]; if (g <= GAP) act += g; }
  return { active: act, first: ts[0] || 0, last: ts[ts.length - 1] || 0, ticks: tl.length };
}
function hm(ms){ var m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? h + 'h ' + (m % 60 < 10 ? '0' : '') + (m % 60) + 'm' : m + 'm'; }
function day(t){ return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }); }
function renderMgr(){
  renderPrio();
  // jobs in Ready to Fab, plus any job this tablet has ticked that has since left the folder
  var list = jobs.map(function(f){ return { id: f.id, name: f.name }; }), ids = {};
  list.forEach(function(j){ ids[j.id] = 1; });
  try { for (var i = 0; i < localStorage.length; i++){ var k = localStorage.key(i); if (k.indexOf(PROG) !== 0) continue; var id = k.slice(PROG.length), pp = lsGet(k); if (!ids[id] && pp && pp.name && (pp.tlp || pp.tlap || (pp.tl || []).length || pp.fin || pp.asm)){ ids[id] = 1; list.push({ id: id, name: pp.name }); } } } catch (e) {}
  (doneJobs || []).forEach(function(d){ if (!ids[d.id] && (lsGet(WPROG + d.id) || lsGet(progKey(d.id)))){ ids[d.id] = 1; list.push({ id: d.id, name: d.name }); } });
  var rows = list.map(function(f){
    var p = loadProg(f.id), w = lsGet(WPROG + f.id) || {}, ft = fabTime(p, 'cut'), fa = fabTime(p, 'asm'), fw = fabTime(w, 'cut'), nm = esc(f.name.replace(/\.xls[xm]$/i, ''));
    var first = Math.min(ft.first || Infinity, fa.first || Infinity, fw.first || Infinity), last = Math.max(ft.last, fa.last, fw.last);
    if (!ft.ticks && !fa.ticks && !fw.ticks && !p.fin && !p.asm && !w.fin) return { k: 0, h: '<tr><td>' + nm + '</td><td class="mut">Not started</td><td></td><td></td><td></td><td></td><td></td></tr>' };
    var who = function(rec, t){ return rec ? '✓ ' + esc(rec.by) : (t.ticks ? '<span class="mut">In progress</span>' : ''); }, tm = function(rec, t){ return '<td class="num"><b>' + (t.ticks || rec ? hm(t.active) : '') + '</b></td>'; };
    return { k: w.fin ? 4 : p.asm ? 3 : p.fin ? 2 : 1, t: last, h: '<tr><td>' + nm + '</td><td>' + who(p.fin, ft) + '</td>' + tm(p.fin, ft) + '<td>' + who(p.asm, fa) + '</td>' + tm(p.asm, fa) + '<td>' + who(w.fin, fw) + '</td><td class="mut">' +
      (first < Infinity ? day(first) + (day(first) !== day(last) ? ' – ' + day(last) : '') : '') + '</td></tr>' };
  }).sort(function(a, b){ return b.k - a.k || (b.t || 0) - (a.t || 0); });
  el('mgrBody').innerHTML = rows.length ? rows.map(function(r){ return r.h; }).join('') : '<tr><td colspan="7" class="mut">No jobs in the list.</td></tr>';
}
// ---------- job priority (manager screen, works on a computer too) ----------
var noteEdit = null;
function noteBtn(id){ var has = !!noteOf(id); return '<button type="button" class="pbtn pnote' + (has ? ' has' : '') + '" data-note="' + esc(id) + '" aria-label="' + (has ? 'Edit the note' : 'Add a note') + '">✎' + (has ? ' Note' : '') + '</button>'; }
function noteEditor(id){
  var t = noteOf(id);
  return (t && noteEdit !== id ? '<div class="pnoteshow">' + esc(t) + '</div>' : '') + (noteEdit !== id ? '' :
    '<div class="pnoteed"><textarea id="noteTa" maxlength="300" rows="2" placeholder="Special instructions for the shop, e.g. Cut the 10s first, glass comes Tuesday">' + esc(t) + '</textarea>' +
    '<div class="pnoterow"><button type="button" class="rmsend" data-note="' + esc(id) + '" data-na="save">Save instructions</button>' + (t ? '<button type="button" class="pclear" data-note="' + esc(id) + '" data-na="clear">Remove</button>' : '') + '</div></div>');
}
function saveNote(id, text){
  text = String(text || '').trim().slice(0, 300);
  var prev = jobNotes[id]; if (text) jobNotes[id] = { t: text, at: Date.now() }; else delete jobNotes[id];
  lsSet('shop-notes', jobNotes); noteEdit = null; renderPrio(); renderList(false);
  api('noteset', { id: id, note: text }).then(function(r){ if (r && r.notes){ jobNotes = r.notes; lsSet('shop-notes', jobNotes); } toast(text ? '✓ Instructions saved · the tablets show them within a minute' : '✓ Instructions removed'); renderPrio(); },
    function(e){ if (prev) jobNotes[id] = prev; else delete jobNotes[id]; lsSet('shop-notes', jobNotes); renderPrio(); toast('Couldn’t save the note (' + (e.message || 'no signal') + ')'); });
}
// the list behind it refreshes by itself: instructions being typed stay as they are
function renderPrio(){
  var ta = el('noteTa'), kp = ta && noteEdit ? { id: noteEdit, v: ta.value, f: document.activeElement === ta, a: ta.selectionStart, b: ta.selectionEnd } : null, on = renderPrio0();
  ta = el('noteTa'); if (kp && ta && noteEdit === kp.id){ ta.value = kp.v; if (kp.f){ ta.focus(); try { ta.setSelectionRange(kp.a, kp.b); } catch (e) {} } }
  return on;
}
function renderPrio0(){
  if (el('ordProg')) setTimeout(renderOrder, 0);
  if (el('rmList')) setTimeout(renderRemakes, 0);
  var ids = {}; jobs.forEach(function(f){ ids[f.id] = f; });
  var rms = remakes.map(function(rm){ var f = { id: 'rm' + rm.id, name: rm.name, updated: rm.at || 0, rm: rm }; ids[f.id] = f; return f; });
  var pdfs = pdfJobs.map(function(f){ var g = Object.assign({ pdf: 1 }, f); ids[g.id] = g; return g; });
  var on = prio.filter(function(id){ return ids[id]; }), rest = rms.concat(pdfs, jobs.slice().sort(function(a, b){ return b.updated - a.updated; })).filter(function(f){ return on.indexOf(f.id) < 0; });
  var nm = function(f){ var n = esc(f.name.replace(/\.(xls[xm]|pdf)$/i, '')); return f.rm ? '<span class="rmtag">↻ ' + esc(f.rm.tags.join(', ')) + '</span>' + n : f.pdf ? '<span class="rmtag pdftag">' + esc(pdfIsJob(f) ? ((lsGet('pdfsum:' + f.id) || {}).tag || 'Stairs') : 'PDF') + '</span>' + n : n; };
  el('prioOn').innerHTML = on.length ? on.map(function(id, i){
    return '<div class="prow"><span class="pnum">' + (i + 1) + '</span><span class="pname">' + nm(ids[id]) + '</span>' +
      '<button type="button" class="pbtn" data-pa="up" data-pi="' + i + '"' + (i ? '' : ' disabled') + ' aria-label="Move up">▲</button>' +
      '<button type="button" class="pbtn" data-pa="down" data-pi="' + i + '"' + (i < on.length - 1 ? '' : ' disabled') + ' aria-label="Move down">▼</button>' +
      '<button type="button" class="pbtn px" data-pa="off" data-pi="' + i + '" aria-label="Take off the priority list">✕</button></div>' + (noteOf(id) ? '<div class="pnoteshow">' + esc(noteOf(id)) + '</div>' : '');
  }).join('') : '<div class="pempty">No priorities set, so the tablets show the newest job first. Add jobs below.</div>';
  el('prioRest').innerHTML = rest.length ? rest.map(function(f){
    return '<div class="prow rest"><span class="pname">' + nm(f) + '</span><span class="pday">' + (f.rm ? 'remake' : 'saved ' + esc(new Date(f.updated).toLocaleDateString([], { month: 'short', day: 'numeric' }))) + '</span>' +
      '<button type="button" class="pbtn padd" data-pa="add" data-id="' + esc(f.id) + '">+ Add</button></div>' + (noteOf(f.id) ? '<div class="pnoteshow">' + esc(noteOf(f.id)) + '</div>' : '');
  }).join('') : '<div class="pempty">Every job and remake is on the list.</div>';
  el('prioClear').hidden = !on.length;
  mgrBadge('mtPrio', on.length); mgrBadge('mtIns', pdfs.concat(jobs).filter(function(f){ return noteOf(f.id); }).length);
  // Special instructions: every job (Excel and PDF), jobs with instructions first
  var all = pdfs.concat(jobs.slice().sort(function(a, b){ return b.updated - a.updated; }));
  all.sort(function(a, b){ return (noteOf(b.id) ? 1 : 0) - (noteOf(a.id) ? 1 : 0); });
  if (el('insList')) el('insList').innerHTML = all.length ? all.map(function(f){ var t = noteOf(f.id), ed = noteEdit === f.id;
    return '<div class="prow rest insrow' + (t ? ' has' : '') + '"><span class="pname">' + nm(f) + '</span>' +
      '<button type="button" class="pbtn insbtn' + (t ? ' has' : '') + '" data-note="' + esc(f.id) + '">' + (ed ? 'Close' : t ? '✎ Edit' : '+ Add instructions') + '</button></div>' + noteEditor(f.id);
  }).join('') : '<div class="pempty">No jobs in Ready To Fab.</div>';
  return on;
}
function renderOrder(){
  var G = ordItems(listGroups()), nm = function(f, pdf){ return (pdf ? '<span class="rmtag pdftag">' + esc((lsGet('pdfsum:' + f.id) || {}).tag || 'Stairs') + '</span>' : '') + esc(f.name.replace(/\.(xls[xm]|pdf)$/i, '')); };
  var block = function(arr, g){ return arr.length ? arr.map(function(x, i){ var pdf = x.k == null, f = pdf ? x.f : jobs[x.k], q = pdf && lsGet('pdfsum:' + f.id), p = pdf ? (q && q.done ? q.done / q.total : -1) : jobPct(x.k);
    return '<div class="prow"><span class="pnum on2">' + (i + 1) + '</span><span class="pname">' + nm(f, pdf) + '</span><span class="pday">' + (p >= 0 ? Math.round(p * 100) + '%' : f.updated ? 'saved ' + esc(new Date(f.updated).toLocaleDateString([], { month: 'short', day: 'numeric' })) : 'not started') + '</span>' +
      '<button type="button" class="pbtn" data-oa="top" data-og="' + g + '" data-oi="' + i + '"' + (i ? '' : ' disabled') + ' aria-label="Move to the top">⤒</button>' +
      '<button type="button" class="pbtn" data-oa="up" data-og="' + g + '" data-oi="' + i + '"' + (i ? '' : ' disabled') + ' aria-label="Move up">▲</button>' +
      '<button type="button" class="pbtn" data-oa="down" data-og="' + g + '" data-oi="' + i + '"' + (i < arr.length - 1 ? '' : ' disabled') + ' aria-label="Move down">▼</button></div>'; }).join('') : '<div class="pempty">None right now.</div>'; };
  el('ordProg').innerHTML = block(G.prog, 'prog'); el('ordRest').innerHTML = block(G.rest, 'rest');
  el('ordClear').hidden = !jorder.length;
  el('ordNote').textContent = jorder.length ? 'Your order is in use. New jobs go to the bottom of their group.' : 'Automatic right now: In progress by most done, Not started by newest. Move any job to set your own order.';
  return G;
}
var orderSaving = 0;
function saveOrder(next){
  var before = jorder; jorder = next; lsSet('shop-order', jorder); renderOrder();
  var n = ++orderSaving;
  api('orderset', { order: next }).then(function(){ if (n === orderSaving) toast(next.length ? '✓ Job order saved · the tablets show it within a minute' : '✓ Back to automatic order'); }, function(e){
    if (n !== orderSaving) return;
    jorder = before; lsSet('shop-order', jorder); renderOrder();
    toast(e && /unknown request/i.test(e.message || '') ? 'Not saved: Apps Script needs the new version deployed first.' : 'Not saved: no signal. Try again.');
  });
}
el('mgr').addEventListener('click', function(e){
  if (e.target.closest('#ordClear')) return saveOrder([]);
  var b = e.target.closest('[data-oa]'); if (!b) return;
  var G = renderOrder(), g = b.getAttribute('data-og'), arr = G[g].slice(), i = +b.getAttribute('data-oi'), a = b.getAttribute('data-oa');
  var j = a === 'top' ? 0 : a === 'up' ? i - 1 : i + 1; if (j < 0 || j >= arr.length || j === i) return;
  var x = arr.splice(i, 1)[0]; arr.splice(j, 0, x); G[g] = arr;
  saveOrder(G.prog.concat(G.rest).map(function(x){ return x.id; }));
});
// ---------- remakes (manager screen): pick a job, tick the rail tags, add a note, send ----------
var rmTagsFor = null;
function renderRemakes(){
  var box = el('rmList'); if (!box) return; mgrBadge('mtRm', remakes.length);
  box.innerHTML = remakes.length ? remakes.map(function(rm, i){
    var s = lsGet(SUM + 'rm' + rm.id);
    return '<div class="prow"><span class="pnum rmn">↻</span><span class="pname">' + esc(rm.name.replace(/\.xls[xm]$/i, '')) + ' · <b>' + esc(rm.tags.join(', ')) + '</b>' + (rm.note ? '<span class="rmnote2">' + esc(rm.note) + '</span>' : '') + '</span>' +
      '<span class="pday">' + (s && s.total ? s.done + '/' + s.total : 'not started') + '</span><button type="button" class="pbtn px" data-rmx="' + i + '" aria-label="Take this remake off the tablets">✕</button></div>';
  }).join('') : '<div class="pempty">No remakes on the tablets.</div>';
  var sel = el('rmJob'), was = sel.value;
  var all = jobs.map(function(f){ return [f.id, f.name, '']; }).concat((doneJobs || []).map(function(f){ return [f.id, f.name, ' (completed)']; }));
  sel.innerHTML = '<option value="">Pick a job…</option>' + all.map(function(a){ return '<option value="' + esc(a[0]) + '">' + esc(a[1].replace(/\.xls[xm]$/i, '') + a[2]) + '</option>'; }).join('');
  sel.value = was;
}
function saveRemakes(next, ok){
  var before = remakes; remakes = next; lsSet('shop-remakes', remakes); renderPrio();
  return api('remakeset', { remakes: next }).then(function(){ toast(ok); }, function(e){
    remakes = before; lsSet('shop-remakes', remakes); renderRemakes();
    toast(e && /unknown request/i.test(e.message || '') ? 'Not saved: Apps Script needs the new version deployed first.' : 'Not saved: no signal. Try again.');
  });
}
function rmLoadTags(){
  var id = el('rmJob').value, box = el('rmTags'); rmTagsFor = null; el('rmSend').disabled = true;
  if (!id){ box.innerHTML = ''; return; }
  var f = jobs.concat(doneJobs || []).filter(function(x){ return x.id === id; })[0];
  box.innerHTML = '<div class="pempty">Opening ' + esc(f.name.replace(/\.xls[xm]$/i, '')) + '…</div>';
  fileGet(id).then(function(local){
    if (local && local.updated >= f.updated) return local.b64;
    return apiNew('fabopen2', 'fabopen', { id: id }).then(function(r){ filePut({ id: id, name: f.name, updated: f.updated, b64: r.b64 }); return r.b64; });
  }).then(parseBook).then(function(book){
    return shopSheets(book).then(function(items){
      var it = items.filter(function(x){ return x.sh.name === 'CUT SHEET'; })[0]; if (!it) throw new Error('This job has no Cut Sheet.');
      var L = layout(book, it), tags = [];
      L.rows.forEach(function(r){ var t = L.txt(r, L.cols[0]).trim(); if (r > L.hdr && /^\S+\.\d+$/.test(t) && tags.indexOf(t) < 0) tags.push(t); });
      if (el('rmJob').value !== id) return;
      rmTagsFor = { id: id, name: f.name };
      box.innerHTML = tags.length ? tags.map(function(t){ return '<label class="rmchk"><input type="checkbox" value="' + esc(t) + '"><span>' + esc(t) + '</span></label>'; }).join('') : '<div class="pempty">No rail tags found on the Cut Sheet.</div>';
    });
  }).catch(function(e){ box.innerHTML = '<div class="pempty">Couldn’t open it: ' + esc(e && e.message ? e.message : String(e)) + '</div>'; });
}
el('mgr').addEventListener('change', function(e){
  if (e.target.id === 'rmJob') return rmLoadTags();
  if (e.target.closest('#rmTags')) el('rmSend').disabled = !el('rmTags').querySelector('input:checked');
});
el('mgr').addEventListener('click', function(e){
  var x = e.target.closest('[data-rmx]');
  if (x){ var rm = remakes[+x.getAttribute('data-rmx')]; return confirmBox('Take remake ' + rm.tags.join(', ') + ' off the tablets?', function(){ saveRemakes(remakes.filter(function(r){ return r.id !== rm.id; }), '✓ Remake taken off'); if (prio.indexOf('rm' + rm.id) >= 0) savePrio(prio.filter(function(id){ return id !== 'rm' + rm.id; })); }); }
  if (e.target.closest('#rmSend') && rmTagsFor){
    var tags = [].map.call(el('rmTags').querySelectorAll('input:checked'), function(i){ return i.value; }); if (!tags.length) return;
    var rm = { id: Date.now().toString(36), file: rmTagsFor.id, name: rmTagsFor.name, tags: tags, note: el('rmNote').value.trim().slice(0, 200), at: Date.now() };
    saveRemakes(remakes.concat([rm]), '✓ Remake sent · the tablets show it within a minute');
    el('rmJob').value = ''; el('rmTags').innerHTML = ''; el('rmNote').value = ''; el('rmSend').disabled = true; rmTagsFor = null;
  }
});
var prioSaving = 0;
function savePrio(next){
  var before = prio; prio = next; lsSet('shop-prio', prio); applyPrio(); renderPrio();
  var n = ++prioSaving;
  api('prioset', { prio: next }).then(function(r){ if (n === prioSaving) toast('✓ Priority saved · the tablets show it within a minute'); }, function(e){
    if (n !== prioSaving) return;
    prio = before; lsSet('shop-prio', prio); applyPrio(); renderPrio();
    toast(e && /unknown request/i.test(e.message || '') ? 'Not saved: Apps Script needs the new version deployed first.' : 'Not saved: no signal. Try again.');
  });
}
el('mgr').addEventListener('click', function(e){
  if (e.target.closest('#prioClear')) return savePrio([]);
  var nb = e.target.closest('[data-note]'); if (nb){ var nid = nb.getAttribute('data-note'), na = nb.getAttribute('data-na');
    if (!na){ noteEdit = noteEdit === nid ? null : nid; renderPrio(); var ta = el('noteTa'); if (ta) ta.focus(); return; }
    if (na === 'save' || na === 'clear') return saveNote(nid, na === 'clear' ? '' : (el('noteTa') || {}).value || '');
    return; }
  var b = e.target.closest('[data-pa]'); if (!b) return;
  var on = renderPrio().slice(), i = +b.getAttribute('data-pi'), a = b.getAttribute('data-pa');
  if (a === 'add') on.push(b.getAttribute('data-id'));
  else if (a === 'off') on.splice(i, 1);
  else { var j = a === 'up' ? i - 1 : i + 1; if (j < 0 || j >= on.length) return; var t = on[i]; on[i] = on[j]; on[j] = t; }
  savePrio(on);
});
// manager screen tabs: one section at a time, the last one used comes back
function mgrBadge(id, n){ var b = el(id); if (b) b.textContent = n ? n : ''; }
function mgrShow(t){
  var ps = document.querySelectorAll('#mgr .mgrpanel'); if (!ps.length) return;
  if (!document.querySelector('#mgr .mgrpanel[data-mp="' + t + '"]')) t = 'prio';
  lsSet('mgr-tab', t);
  ps.forEach(function(p){ p.hidden = p.getAttribute('data-mp') !== t; });
  document.querySelectorAll('#mgrTabs .mgrtab').forEach(function(b){ var on = b.getAttribute('data-mp') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
}
if (el('mgrTabs')){ el('mgrTabs').addEventListener('click', function(e){ var b = e.target.closest('[data-mp]'); if (!b) return; mgrShow(b.getAttribute('data-mp')); window.scrollTo(0, 0); }); mgrShow(lsGet('mgr-tab') || 'prio'); }
function openMgr(){
  // ticks made on other tablets come in through the backend first
  pullAll(renderMgr);
  renderMgr(); renderPrio(); el('list').hidden = true; el('mgr').hidden = false; window.scrollTo(0, 0); loadList();
}
// hidden way in: press and hold the Shop Cuts logo for 2 seconds, or tap it 5 times quickly, then the manager PIN.
// Touch screens: the browser's own long-press (select / menu) cancels pointer events, so the hold uses touch events and ignores cancels.
(function(){
  var t = null, lg = el('logo'), taps = [];
  function askMgr(){
    clearTimeout(t); t = null; taps = [];
    var m = el('modal'), inp = el('modalInput');
    el('modalText').textContent = 'Manager PIN'; inp.hidden = false; inp.value = ''; m.hidden = false; setTimeout(function(){ inp.focus(); }, 150);
    el('modalNo').onclick = function(){ m.hidden = true; inp.hidden = true; };
    el('modalYes').onclick = function(){ var pv = inp.value.trim(); m.hidden = true; inp.hidden = true; if (!pv) return; msg('Checking PIN…', true); checkMgrPin(pv).then(function(ok){ if (ok){ msg('', true); openMgr(); } else msg('Wrong PIN.'); }).catch(function(){ msg('Couldn’t check the PIN — no signal?'); }); };
    inp.onkeydown = function(e){ if (e.key === 'Enter') el('modalYes').click(); };
  }
  function down(){ clearTimeout(t); t = setTimeout(askMgr, 2000); }
  function up(){
    if (t){ clearTimeout(t); t = null;
      var now = Date.now(); taps = taps.filter(function(x){ return now - x < 3000; }); taps.push(now);
      if (taps.length >= 5) askMgr();
    }
  }
  var touched = false;
  lg.addEventListener('touchstart', function(e){ touched = true; e.preventDefault(); down(); }, { passive: false });
  lg.addEventListener('touchend', function(e){ e.preventDefault(); up(); }, { passive: false });
  lg.addEventListener('mousedown', function(){ if (!touched) down(); });
  lg.addEventListener('mouseup', function(){ if (!touched) up(); });
  lg.addEventListener('mouseleave', function(){ if (!touched){ clearTimeout(t); t = null; } });
  lg.addEventListener('contextmenu', function(e){ e.preventDefault(); });
})();
el('mgrBack').onclick = function(){ el('mgr').hidden = true; el('list').hidden = false; renderList(false); window.scrollTo(0, 0); };
el('back').onclick = function(){ cur = null; openSeq++; try { localStorage.removeItem(UI + 'open'); } catch (e) {} el('job').hidden = true; el('list').hidden = false; msg(''); renderList(false); window.scrollTo(0, 0); loadList(); };

// ---------- See it in 3D (beside each unit's layout) ----------
// The Railing 3D Builder from Rail Measure (3d/index.html) opens full screen over the job.
// It gets this job's cut sheet straight from the tablet (nothing is uploaded) and starts on the unit tapped. Read only.
var V3D_SRC = '3d/?embed=1';
function open3d(unit){
  if (!cur || !cur.f) return;
  var fid = cur.f.src || cur.f.id, name = cur.f.name, org = location.origin && location.origin !== 'null' ? location.origin : '*';
  var ov = document.createElement('div'); ov.id = 'w3d';
  ov.innerHTML = '<iframe src="' + V3D_SRC + '" title="Unit ' + esc(unit) + ' in 3D" allow="fullscreen"></iframe>';
  document.body.appendChild(ov); document.body.classList.add('w3dopen');
  var fr = ov.querySelector('iframe');
  var bytes = fileGet(fid).then(function(x){ return x && x.b64 ? x.b64 : jobFetch(cur.f, fid).then(function(r){ return r.b64; }); });
  var onMsg = function(e){
    if (!e.data || (fr && e.source !== fr.contentWindow)) return;
    if (e.data.type === 'sw3d-ready') bytes.then(function(b64){
      var bin = atob(b64), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (fr && fr.contentWindow) fr.contentWindow.postMessage({ type: 'sw3d', buf: u8.buffer, name: name, unit: unit }, org, [u8.buffer]);
    }).catch(function(){ close3d(); msg('Couldn’t load this job for the 3D view. Check the internet and try again.'); });
    if (e.data.type === 'sw3d-close') close3d();
  };
  function close3d(){ window.removeEventListener('message', onMsg); ov.remove(); document.body.classList.remove('w3dopen'); }
  window.addEventListener('message', onMsg);
}
function jobFetch(f, fid){ return f.direct ? pApi('weldopen', { id: fid || f.id }, 45000) : apiNew('fabopen2', 'fabopen', { id: fid || f.id }); }
// ---------- start ----------
if (WELD){
  document.body.classList.add('weld');
  document.querySelector('#list .brand b').textContent = 'Shop Welds';
  document.querySelector('.hello h1').textContent = 'Ready to weld';
  document.querySelector('.hello p').textContent = 'Pick a job. Tick each rail when it’s welded.';
  el('logo').innerHTML = '<svg width="52" height="52" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' + WELD_ICON + '</svg>';
}
Promise.race([restoreBackups(), new Promise(function(ok){ setTimeout(ok, 2500); })]).then(function(){
  if (!getPin()) askPin('Enter the crew PIN once on this tablet.', loadList); else loadList();
  // came back after a refresh: reopen the job that was open
  var open = null; try { open = localStorage.getItem(UI + 'open'); } catch (e) {}
  if (open) kvGet('list').then(function(l){ var f = (l || []).filter(function(x){ return x.id === open; })[0]; if (f) return openJob(f); var h = holdJobs.filter(function(x){ return x.id === open; })[0]; if (h) openJob(Object.assign({}, h, { hold: 1 })); });
  saveSoon(1500); saveBar();
});
try { if (sessionStorage.getItem('shop-updated')){ sessionStorage.removeItem('shop-updated'); setTimeout(function(){ toast('✓ Updated to version ' + VERSION); }, 600); } } catch (e) {}
if ('serviceWorker' in navigator) window.addEventListener('load', function(){
  // updates: checked when the app comes back to the front and every few minutes while it's open (a tablet that never leaves
  // the app still hears about it). A new version doesn't interrupt the work: an "Update ready" bar shows, and a tap loads it.
  // Tapping Refresh list loads it straight away.
  var had = !!navigator.serviceWorker.controller, reloaded = false;
  var go = function(){ if (reloaded) return; reloaded = true; try { sessionStorage.setItem('shop-updated', '1'); } catch (e) {} location.reload(); };
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function(reg){
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) reg.update().catch(function(){}); });
    setInterval(function(){ if (!document.hidden && navigator.onLine !== false) reg.update().catch(function(){}); }, 3 * 60000);
  }).catch(function(){});
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if (!had || reloaded) return;
    if (updAsked) return go();
    var b = el('updbar'); if (!b) return go();
    b.hidden = false; b.onclick = go;
  });
});
window.__shop = { parseBook: parseBook, shopSheets: shopSheets, layout: layout, renderSheet: renderSheet, show: show, printArea: printArea };
})();
