// ==== SAVES THAT DON'T GET LOST (shared by Shop Cuts and Shop Welds; begin) ====
// Every tick, untick and sign-off is written to the tablet first and put on a "not saved yet" list. It only comes off that list
// once the backend has answered with a copy that holds it, whatever screen the tablet is on, after a reload or after a dead battery.
// Before this, a tick made with no Wi-Fi was only sent when that same job was opened (or listed) again on that same tablet, and nothing on
// screen said so: after an outage the other tablets showed the work as not done and rails got made twice.
//   unsent = { <storage key>: { id: backend id, n: job name, at: first change not sent yet, c: change stamp, ok: time the backend took it } }
// ok set = the backend took it; it's read back once more a little later, because two tablets saving in the same second can
// overwrite each other there. Only then is it forgotten.
var UNSENT = 'shop-unsent', RECHECK = 40000, saving = false, netBad = 0, netTry = 0, saveErr = '', savedNote = 0, savedN = 0;
function unsentAll(){ return lsGet(UNSENT) || {}; }
function unsentPut(u){ lsSet(UNSENT, u); saveBar(); }
function recLoad(k){ return decodeProg(lsGet(k)); }
// the same record, whatever order its boxes were written in (fab-time stamps don't count)
function recSig(s){ var o = function(x){ x = x || {}; return Object.keys(x).sort().map(function(k){ return k + '=' + x[k]; }).join(','); }, f = function(r){ return r ? r.by + '@' + r.at : ''; };
  return [f(s.fin), f(s.asm), s.finX || 0, s.asmX || 0, o(s.done), o(s.un)].join('|'); }
// a second copy in the tablet's database, written through to the disk (the browser can hold a normal save back for a few seconds,
// which is long enough to lose it when the power is cut)
function backup(k){ var v = lsGet(k); if (!v) return Promise.resolve();
  return db().then(function(d){ return new Promise(function(ok){ var tx; try { tx = d.transaction('kv', 'readwrite', { durability: 'strict' }); } catch (e) { tx = d.transaction('kv', 'readwrite'); } tx.objectStore('kv').put(v, 'bk:' + k); tx.oncomplete = tx.onerror = tx.onabort = ok; }); }).catch(function(){}); }
function backupDel(k){ store('kv', 'readwrite', function(s){ return s.delete('bk:' + k); }).catch(function(){}); }
// a change was made on this tablet: k = where it's kept here, id = its name on the backend
function markUnsent(k, id, name){
  var u = unsentAll(), o = u[k], now = Date.now();
  u[k] = { id: id, n: name || (o && o.n) || '', at: o && !o.ok ? o.at : now, c: now + Math.random() };
  unsentPut(u); backup(k); saveSoon(1500);
}
// the backend turned out not to have something this tablet has: put it on the list, unless it's on there already
function markMissing(k, id, name){ var o = unsentAll()[k]; if (!o || o.ok) markUnsent(k, id, name); }
// at start: anything the disk copy has that the normal copy lost goes back in and is sent
function restoreBackups(){
  return store('kv', 'readonly', function(s){ return s.getAllKeys(); }).then(function(ks){
    return Promise.all((ks || []).filter(function(x){ return /^bk:/.test(x); }).map(function(x){ var k = x.slice(3); return kvGet(x).then(function(v){
      if (!v) return; var mine = recLoad(k), m = mergeProg(mine, decodeProg(v)), u = unsentAll();
      if (recSig(m) !== recSig(mine)) lsSet(k, encodeProg(m));
      if (!u[k]) markUnsent(k, k.indexOf(WPROG) === 0 ? wId(k.slice(WPROG.length)) : k.slice(PROG.length), v.name);
    }); }));
  }).catch(function(){}).then(function(){
    // once per tablet: look over what's already on it, so checks stranded by an earlier outage are sent now
    if (lsGet('shop-saved-check')) return; var u = unsentAll(), cut = Date.now() - 60 * 864e5;
    for (var i = 0; i < localStorage.length; i++){ var k = localStorage.key(i), w = k.indexOf(WPROG) === 0; if (!w && k.indexOf(PROG) !== 0 || u[k]) continue;
      if (w !== WELD && !(!w && /\.w$/.test(k))) continue;   // each app looks after its own records (a stair's Welded boxes: both)
      var p = lsGet(k); if (!p || !(p.t >= cut) || !(p.fin || p.asm || Object.keys(p.done || {}).length || p.z)) continue;
      u[k] = { id: w ? wId(k.slice(WPROG.length)) : k.slice(PROG.length), n: p.name || '', at: p.t, c: p.t, ok: 1 }; }
    lsSet('shop-saved-check', Date.now()); unsentPut(u);
  });
}
// the backend, with a time limit: on dead Wi-Fi a request can hang for minutes, and everything waited behind it
function pApi(action, extra, ms){
  if (action === 'progset' && extra.prog.length > 8400) extra = Object.assign({}, extra, { prog: packBig(extra.prog) });
  return new Promise(function(ok, bad){
    var t = setTimeout(function(){ bad({ code: 'offline', message: 'no answer' }); }, ms || 25000);
    api(action, extra).then(function(r){ clearTimeout(t); netUp(); ok(r); }, function(e){ clearTimeout(t); if (!e || !e.code) e = { code: 'offline', message: 'no answer from Google' }; if (e.code === 'script') netUp(); bad(e); });
  }).catch(function(e){ if (e.code === 'offline') netDown(); throw e; });
}
function netUp(){ if (netBad){ netBad = 0; saveBar(); saveSoon(100); } netTry = 0; }
function netDown(){ if (!netBad){ netBad = Date.now(); saveBar(); setTimeout(saveBar, 2600); setTimeout(saveBar, 6100); } }
// big jobs: the backend keeps at most 8,500 characters per job and turned anything longer away, silently. Over that, the boxes are
// packed by column (row and time as steps from the one before), about a third of the size. Read back by decodeProg.
function packBig(j){
  var p = JSON.parse(j); if (p.z) return j;
  var pack = function(o){ var g = {}, x = {}; Object.keys(o || {}).forEach(function(k){ var m = /^(.*?)(\d+):(\d+)$/.exec(k); if (!m){ x[k] = o[k]; return; } var q = m[1] + ':' + m[3]; (g[q] = g[q] || []).push([+m[2], parseInt(o[k], 36)]); });
    Object.keys(g).forEach(function(q){ var r = 0, t = 0; g[q] = g[q].sort(function(a, b){ return a[0] - b[0]; }).map(function(a){ var s = (a[0] - r).toString(36) + (a[1] === t ? '' : '.' + (a[1] - t).toString(36)); r = a[0]; t = a[1]; return s; }).join(' '); });
    return { g: g, x: x }; };
  p.v = 3; p.z = { d: pack(p.done), u: pack(p.un) }; p.done = {}; p.un = {};
  var s = JSON.stringify(p); if (s.length > 8400){ p.tlp = ''; p.tlap = ''; s = JSON.stringify(p); }   // still too big: the fab-time stamps go before any check does
  return s;
}
function unpackBig(z){ var o = Object.assign({}, z && z.x), g = (z && z.g) || {};
  Object.keys(g).forEach(function(q){ var i = q.lastIndexOf(':'), r = 0, t = 0; g[q].split(' ').forEach(function(s){ var a = s.split('.'); r += parseInt(a[0], 36); if (a[1]) t += parseInt(a[1], 36); o[q.slice(0, i) + r + q.slice(i)] = t.toString(36); }); });
  return o; }
// get the backend's copy, add ours, put it back, and read it again to be sure
function sendRec(k){
  var u0 = unsentAll()[k]; if (!u0) return Promise.resolve();
  return pApi('progget', { id: u0.id }).then(function(r){
    var remote = decodeProg(r.prog ? JSON.parse(r.prog) : null), mine = recLoad(k), m = mergeProg(mine, remote);
    if (recSig(m) !== recSig(mine)) lsSet(k, encodeProg(m));
    var same = function(){ var u = unsentAll(), o = u[k]; if (!o || o.c !== u0.c) return;   // ticked again meanwhile: goes round once more
      if (o.ok){ delete u[k]; backupDel(k); } else { savedN += unsentCount(k, o); o.ok = Date.now(); savedNote = Date.now(); }
      unsentPut(u); };
    if (recSig(m) === recSig(remote)) return same();
    if (u0.ok){ var u = unsentAll(); if (u[k]){ delete u[k].ok; unsentPut(u); u0 = unsentAll()[k]; } }   // it was there and isn't any more: send it again
    return pApi('progset', { id: u0.id, prog: JSON.stringify(encodeProg(m)) }).then(function(){ same(); });
  });
}
var saveT = null;
function saveSoon(ms){ clearTimeout(saveT); saveT = setTimeout(saveAll, ms); }
function saveAll(){
  if (saving) return; clearTimeout(saveT); saveT = null;
  var u = unsentAll(), now = Date.now(), ks = Object.keys(u).filter(function(k){ return !u[k].ok || now - u[k].ok > RECHECK; });
  if (!ks.length){ if (netBad) pApi('progget', { id: 'ping' }, 12000).catch(function(){}); return; }
  saving = true; saveErr = '';
  (function next(){
    var k = ks.shift(); if (!k){ saving = false; saveBar(); return; }
    sendRec(k).then(next, function(e){
      if (e && (e.code === 'offline' || e.code === 'pin')){ if (e.code === 'pin') saveErr = 'pin'; saving = false; saveBar(); return; }
      saveErr = (e && e.message) || 'the save was refused'; next(); });
  })();
}
setInterval(saveAll, 12000);
window.addEventListener('online', function(){ saveSoon(300); });
window.addEventListener('offline', function(){ netDown(); });
document.addEventListener('visibilitychange', function(){ if (!document.hidden) saveSoon(300); });
// two windows (or both apps) on one tablet share this list
window.addEventListener('storage', function(e){ if (e.key === UNSENT) saveBar(); });
// how many boxes and sign-offs of a record changed since it was last saved
function unsentCount(k, o){ if (WELD && k.indexOf(PROG) === 0 && !/\.w$/.test(k)) return unsentAll()[WPROG + k.slice(PROG.length)] ? 0 : 1;   // signing Welded fills the shop's boxes: that's one thing, not a hundred
  var s = recLoad(k), t = Math.floor(o.at / 1000) - 1, n = 0; [s.done, s.un].forEach(function(x){ Object.keys(x).forEach(function(b){ if (x[b] >= t) n++; }); });
  ['fin', 'asm'].forEach(function(f){ if ((s[f] && s[f].at >= o.at - 1000) || s[f + 'X'] >= o.at - 1000) n++; }); return Math.max(1, n); }
function unsentFor(id){ var u = unsentAll(), n = 0; [PROG + id, WPROG + id, PROG + wId(id)].forEach(function(k){ if (u[k] && !u[k].ok) n += unsentCount(k, u[k]); }); return n; }
// on a job's card in the list
function unsentTag(id){ var u = unsentAll(), old = [PROG + id, WPROG + id, PROG + wId(id)].some(function(k){ return u[k] && !u[k].ok && Date.now() - u[k].at > 6000; }), n = old ? unsentFor(id) : 0; return n ? '<span class="unsav">' + n + (n === 1 ? ' check' : ' checks') + ' not saved yet</span> · ' : ''; }
// the bar across the bottom: red while checks are only on this tablet, blue while there's no connection, green once they're in
function saveBar(){
  var b = el('savebar'); if (!b) return;
  var u = unsentAll(), now = Date.now(), ks = Object.keys(u).filter(function(k){ return !u[k].ok; }), n = 0, first = now;
  ks.forEach(function(k){ n += unsentCount(k, u[k]); first = Math.min(first, u[k].at); });
  var late = ks.length && (b.getAttribute('data-st') === 'bad' || now - first > 8000 || saveErr || netBad && now - netBad > 2500), off = netBad && now - netBad > 6000, st = '', h = '';
  var tm = function(t){ return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }, c = n + (n === 1 ? ' check' : ' checks');
  if (late){
    st = 'bad'; h = '<b>' + c + ' not saved yet</b><span>' + (saveErr === 'pin' ? 'This tablet needs the crew PIN before it can save.' : saveErr ? 'Google turned the save down (' + esc(saveErr) + '). Tell Matt.' : (netBad ? 'No connection since ' + tm(netBad) + '. ' : 'Still trying. ') + 'Kept on this tablet, and sent as soon as it can. The other tablets can’t see this until the red bar is gone.') + '</span><button type="button" data-sv="1">' + (saveErr === 'pin' ? 'Enter PIN' : saving ? 'Trying…' : 'Try now') + '</button>';
  } else if (off){
    st = 'off'; h = '<b>No connection since ' + tm(netBad) + '</b><span>You can keep checking things off. Checks from the other tablets won’t show here until it’s back, so ask before you make something.</span>';
  } else if (savedN && b.getAttribute('data-st') === 'bad' || b.getAttribute('data-st') === 'good' && now - savedNote < 5000){
    st = 'good'; h = '<b>✓ All checks saved</b><span>The other tablets can see them now.</span>'; if (b.getAttribute('data-st') !== 'good') savedNote = now; setTimeout(saveBar, 5100);
  }
  if (!ks.length && !st) savedN = 0;
  if (b.getAttribute('data-st') !== st || b.getAttribute('data-h') !== h){ b.setAttribute('data-st', st); b.setAttribute('data-h', h); b.className = 'savebar ' + st; b.innerHTML = h; b.hidden = !st; document.body.classList.toggle('hassave', !!st);
    document.documentElement.style.setProperty('--saveh', st ? b.offsetHeight + 'px' : '0px'); if (el('list') && !el('list').hidden && !WELD && jobs.length && !document.querySelector('#jobs input:focus')) renderList(!el('listNote').hidden); }
}
el('savebar').onclick = function(e){ if (!e.target.closest('[data-sv]')) return; if (saveErr === 'pin') return askPin('Enter the crew PIN once on this tablet.', function(){ saveErr = ''; saveAll(); }); saveAll(); saveBar(); };
setInterval(saveBar, 3000);
// ask the browser not to clear this tablet's saved work when it runs short of space
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){}); } catch (e) {}
// a notice with a button, for taking back a slip of the finger
function toastUndo(t, fn){ toast(t); var b = el('toast'), x = document.createElement('button'); x.type = 'button'; x.className = 'tundo'; x.textContent = 'Undo'; x.onclick = function(){ b.hidden = true; fn(); }; b.appendChild(x);
  clearTimeout(toastT); toastT = setTimeout(function(){ b.classList.add('out'); setTimeout(function(){ b.hidden = true; }, 400); }, 7000); }
// ---- finished remakes: taken off everyone's list, also when they were finished with no signal ----
// kept until the backend's own list no longer has them, and always taken off its newest list (this tablet's copy can be
// hours old, and sending that back would wipe out a remake the office had just added)
function rmDone(){ return lsGet('shop-rm-done') || {}; }
function rmApply(list){ var d = rmDone(); return (list || []).filter(function(r){ return !d[r.id]; }); }
var rmBusy2 = false;
function rmFlush(){
  var d = rmDone(), now = Date.now(); if (rmBusy2 || !Object.keys(d).some(function(i){ return now - d[i] > 7000; })) return; rmBusy2 = true;
  pApi('weldremakes').then(function(r){
    var have = r.remakes || [], due = {}; Object.keys(d).forEach(function(i){ if (now - d[i] > 7000) due[i] = 1; });
    var left = have.filter(function(x){ return !due[x.id]; });
    var clear = function(){ var q = rmDone(); Object.keys(due).forEach(function(i){ delete q[i]; }); lsSet('shop-rm-done', q); };
    if (left.length === have.length) return clear();
    return pApi('remakeset', { remakes: left });   // comes off this list next time round, once it's seen to be gone
  }).catch(function(){}).then(function(){ rmBusy2 = false; });
}
setInterval(rmFlush, 9000);
// ---- Undo welding complete: the job has to come back out of Completed, signal or not ----
function uncList(){ return lsGet('shop-uncomplete') || []; }
function uncFlush(){ var id = uncList()[0]; if (!id) return Promise.resolve();
  return pApi('uncomplete', { id: id }).then(function(){ lsSet('shop-uncomplete', uncList().filter(function(x){ return x !== id; })); return uncFlush(); }, function(e){ if (e.code === 'script') lsSet('shop-uncomplete', uncList().filter(function(x){ return x !== id; })); }); }
setInterval(function(){ if (uncList().length) uncFlush(); }, 20000);
// ==== SAVES THAT DON'T GET LOST (end) ====
