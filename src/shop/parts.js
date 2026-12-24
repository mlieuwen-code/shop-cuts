// ==== SMALL PARTS FROM WELD (shared by Shop Cuts and Shop Welds; begin) ====
// The shop orders small parts (corners, joints, end caps) from the welder. Orders live in the backend
// (partsadd / partsdone, and fablist2 returns them as r.parts). Shop Cuts: a header button opens the order form
// and the list of open orders. Shop Welds: the same button shows how many are waiting, and Ian marks them Ready.
var PARTS_ITEMS = ['Corners', 'Joints', 'Glass End Caps', 'Picket End Caps'];
var shopParts = lsGet('shop-parts') || [], partsQty = {}, partsWho = '', partsBusy = false;
(function partsSetup(){
  var css = document.createElement('style');
  css.textContent = [
    '.partsbtn{position:relative;background:#E0A400!important;color:#1B1400!important;border-color:#E0A400!important;font-weight:900}',
    '.partsbtn .pbadge{position:absolute;top:-8px;right:-8px;min-width:26px;height:26px;border-radius:13px;background:#C62828;color:#fff;font-size:15px;font-weight:900;display:flex;align-items:center;justify-content:center;padding:0 6px;border:2px solid #fff}',
    '#parts .pcard{background:var(--card,#fff);border-radius:16px;padding:14px 16px;margin-bottom:14px}',
    '#parts .pprow{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line,#DDE3E8)}#parts .pprow:last-of-type{border-bottom:0}',
    '#parts .pprow b{flex:1;font-size:21px;font-weight:900}',
    '#parts .qbtn{width:56px;height:56px;border-radius:14px;border:2px solid var(--line,#C9D3DC);background:#fff;font-size:28px;font-weight:900;cursor:pointer;color:inherit}',
    '#parts .qv{width:64px;text-align:center;font-size:28px;font-weight:900}#parts .qv.on{color:#16445F}',
    '#parts .pf{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px;align-items:center}',
    '#parts select,#parts input[type=text]{font:inherit;font-size:18px;font-weight:700;padding:12px 14px;border-radius:12px;border:2px solid var(--line,#C9D3DC);background:#fff;color:inherit;flex:1;min-width:220px}',
    '#parts .who{min-height:52px;padding:0 20px;border-radius:12px;border:2px solid var(--line,#C9D3DC);background:#fff;font-size:18px;font-weight:900;cursor:pointer;color:inherit}#parts .who.on{background:#16445F;border-color:#16445F;color:#fff}',
    '#parts .psend{min-height:60px;padding:0 28px;border-radius:14px;border:0;background:#E0A400;color:#1B1400;font-size:20px;font-weight:900;cursor:pointer}#parts .psend:disabled{opacity:.4;cursor:default}',
    '#parts h3{font-size:22px;font-weight:900;margin:18px 0 8px}',
    '#parts .po{display:flex;align-items:center;gap:12px;background:var(--card,#fff);border-radius:14px;padding:12px 14px;margin-bottom:10px;border-left:8px solid #E0A400}',
    '#parts .po.rd{border-left-color:#2E9E5B;background:#F1FAF4}#parts .po .pq{font-size:30px;font-weight:900;min-width:64px;text-align:center}',
    '#parts .po .pi{flex:1;display:flex;flex-direction:column;gap:2px}#parts .po .pi b{font-size:20px;font-weight:900}#parts .po .pi span{font-size:15px;font-weight:700;color:#5B6B78}',
    '#parts .po .pst{font-size:15px;font-weight:900;color:#8A6A00}#parts .po.rd .pst{color:#1F7A44}',
    '#parts .pact{min-height:52px;padding:0 18px;border-radius:12px;border:2px solid var(--line,#C9D3DC);background:#fff;font-size:17px;font-weight:900;cursor:pointer;color:inherit}',
    '#parts .pact.go{background:#2E9E5B;border-color:#2E9E5B;color:#fff;min-height:60px;padding:0 26px;font-size:20px}',
    '#parts .pempty{color:#5B6B78;font-weight:700;padding:6px 2px}'
  ].join('\n');
  document.head.appendChild(css);
  var rl = el('reload'); if (!rl) return;
  var b = document.createElement('button'); b.type = 'button'; b.className = 'btn partsbtn'; b.id = 'partsBtn';
  b.innerHTML = (WELD ? 'Small Parts' : 'Small Parts<span class="plg"> From Weld</span>') + '<span class="pbadge" id="partsBadge" hidden></span>';
  rl.parentNode.insertBefore(b, rl);
  var sec = document.createElement('section'); sec.id = 'parts'; sec.hidden = true;
  el('list').parentNode.insertBefore(sec, el('list').nextSibling);
  b.onclick = partsOpen;
  partsBadge();
})();
function partsOpen(){ ['list', 'job', 'mgr', 'msgs'].forEach(function(id){ if (el(id)) el(id).hidden = true; }); el('parts').hidden = false; window.scrollTo(0, 0); partsRender(); partsPull(); }
function partsClose(){ el('parts').hidden = true; el('list').hidden = false; window.scrollTo(0, 0); renderList(false); }
function partsFrom(r){ if (r && Array.isArray(r.parts)){ shopParts = r.parts; lsSet('shop-parts', shopParts); partsBadge(); if (el('parts') && !el('parts').hidden && !partsBusy && !(document.activeElement && document.activeElement.closest('#partsNote,#partsJob'))) partsRender(); } }
function partsPull(){ return api('parts').then(partsFrom, function(){}); }
function partsOpenList(){ return shopParts.filter(function(p){ return !p.done; }); }
function partsBadge(){ var bd = el('partsBadge'); if (!bd) return;
  // weld tablet: orders waiting on Ian; shop tablets: orders Ian has made that nobody has picked up yet
  var n = WELD ? partsOpenList().length : shopParts.filter(function(p){ return p.done; }).length;
  bd.hidden = !n; bd.textContent = n; }
function partsWhen(t){ var d = new Date(t), now = new Date(); return (d.toDateString() === now.toDateString() ? '' : d.toLocaleDateString([], { weekday: 'short' }) + ' ') + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function partsRender(){
  var box = el('parts'), crew = WELD ? WELD_CREW : SHOP_CREW;
  var head = '<div class="apphead"><button type="button" class="round" data-p="back" aria-label="Back to the job list"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>' +
    '<div class="ttl"><div class="eyebrow">' + (WELD ? 'For the shop' : 'From weld') + '</div><h2>Small parts' + (WELD ? '' : ' from weld') + '</h2></div></div>';
  var order = function(p){ var rd = !!p.done;
    var act = WELD ? (rd ? '<button type="button" class="pact" data-p="undo" data-id="' + esc(p.id) + '">Undo</button>' : '<button type="button" class="pact go" data-p="ready" data-id="' + esc(p.id) + '">Ready</button>')
      : (rd ? '<button type="button" class="pact go" data-p="got" data-id="' + esc(p.id) + '">Picked up</button>' : '<button type="button" class="pact" data-p="cancel" data-id="' + esc(p.id) + '">Cancel</button>');
    return '<div class="po' + (rd ? ' rd' : '') + '"><span class="pq">' + p.qty + '</span><div class="pi"><b>' + esc(p.item) + '</b><span>' +
      [p.job, p.note, (p.by ? p.by + ' · ' : '') + partsWhen(p.at)].filter(Boolean).map(esc).join(' · ') + '</span>' +
      '<span class="pst">' + (rd ? '✓ Ready' + (p.done.by ? ' · ' + esc(p.done.by) : '') + ' · ' + partsWhen(p.done.at) : 'Waiting on weld') + '</span></div>' + act + '</div>'; };
  var open = partsOpenList(), ready = shopParts.filter(function(p){ return p.done; }).sort(function(a, b){ return b.done.at - a.done.at; });
  var h = head;
  if (!WELD){
    var any = PARTS_ITEMS.some(function(it){ return partsQty[it] > 0; });
    h += '<div class="pcard">' + PARTS_ITEMS.map(function(it){ var q = partsQty[it] || 0;
        return '<div class="pprow"><b>Need ' + esc(it) + '</b><button type="button" class="qbtn" data-p="minus" data-it="' + esc(it) + '" aria-label="One less ' + esc(it) + '">−</button><span class="qv' + (q ? ' on' : '') + '">' + q + '</span><button type="button" class="qbtn" data-p="plus" data-it="' + esc(it) + '" aria-label="One more ' + esc(it) + '">+</button></div>'; }).join('') +
      '<div class="pf"><select id="partsJob" aria-label="For which job"><option value="">For a job (optional)</option>' + (typeof jobs !== 'undefined' ? jobs : []).map(function(f){ var n = String(f.name || '').replace(/\.xls[xm]$/i, ''); return '<option' + (n === (box.getAttribute('data-job') || '') ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' +
      '<input type="text" id="partsNote" maxlength="120" placeholder="Note for Ian (optional)" value="' + esc(box.getAttribute('data-note') || '') + '"></div>' +
      '<div class="pf">' + crew.map(function(n){ return '<button type="button" class="who' + (partsWho === n ? ' on' : '') + '" data-p="who" data-n="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') +
      '<span style="flex:1"></span><button type="button" class="psend" data-p="send"' + (any && partsWho ? '' : ' disabled') + '>' + (partsBusy ? 'Sending…' : 'Send to weld') + '</button></div></div>';
    h += '<h3>Ready to pick up</h3>' + (ready.length ? ready.map(order).join('') : '<div class="pempty">Nothing ready yet.</div>');
    h += '<h3>Waiting on weld</h3>' + (open.length ? open.map(order).join('') : '<div class="pempty">No open orders.</div>');
  } else {
    h += '<h3>The shop needs</h3>' + (open.length ? open.map(order).join('') : '<div class="pempty">Nothing needed right now.</div>');
    h += '<h3>Ready, waiting for pick up</h3>' + (ready.length ? ready.map(order).join('') : '<div class="pempty">None.</div>');
  }
  box.innerHTML = h;
}
el('parts').addEventListener('click', function(e){
  var b = e.target.closest('[data-p]'); if (!b) return; var a = b.getAttribute('data-p'), box = el('parts');
  var keep = function(){ if (el('partsJob')) box.setAttribute('data-job', el('partsJob').value); if (el('partsNote')) box.setAttribute('data-note', el('partsNote').value); };
  if (a === 'back') return partsClose();
  if (a === 'plus' || a === 'minus'){ keep(); var it = b.getAttribute('data-it'); partsQty[it] = Math.max(0, Math.min(999, (partsQty[it] || 0) + (a === 'plus' ? 1 : -1))); return partsRender(); }
  if (a === 'who'){ keep(); partsWho = b.getAttribute('data-n'); return partsRender(); }
  if (a === 'send'){
    keep(); if (partsBusy) return; var items = PARTS_ITEMS.filter(function(it){ return partsQty[it] > 0; }); if (!items.length || !partsWho) return;
    var job = box.getAttribute('data-job') || '', note = box.getAttribute('data-note') || '';
    partsBusy = true; partsRender();
    items.reduce(function(pr, it){ return pr.then(function(){ return api('partsadd', { item: it, qty: partsQty[it], job: job, note: note, by: partsWho }).then(function(r){ partsQty[it] = 0; partsFrom(r); }); }); }, Promise.resolve())
      .then(function(){ partsBusy = false; box.setAttribute('data-note', ''); box.setAttribute('data-job', ''); partsRender(); toast('✓ Sent to weld'); },
        function(err){ partsBusy = false; partsRender(); toast('Couldn’t send it (' + ((err && err.message) || 'no signal') + '). Try again.'); });
    return;
  }
  var id = b.getAttribute('data-id'), p = shopParts.filter(function(x){ return x.id === id; })[0]; if (!p) return;
  var go = function(req, done){ api('partsdone', Object.assign({ pid: id }, req)).then(function(r){ partsFrom(r); partsRender(); if (done) toast(done); }, function(err){ toast('Couldn’t save it (' + ((err && err.message) || 'no signal') + '). Try again.'); }); };
  if (a === 'ready'){ p.done = { by: WELD_CREW.length === 1 ? WELD_CREW[0] : '', at: Date.now() }; partsRender(); partsBadge(); go({ by: p.done.by }, '✓ Marked ready'); }
  else if (a === 'undo'){ delete p.done; partsRender(); partsBadge(); go({ undo: 1 }); }
  else if (a === 'got' || a === 'cancel'){
    var lab = (a === 'got' ? 'Picked up ' : 'Cancel the order for ') + p.qty + ' × ' + p.item + '?';
    confirmBox(lab, function(){ shopParts = shopParts.filter(function(x){ return x.id !== id; }); partsRender(); partsBadge(); go({ remove: 1 }); });
  }
});
// ==== SMALL PARTS FROM WELD (end) ====
