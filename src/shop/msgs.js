// ==== SHOP MESSAGES (shared by Shop Cuts and Shop Welds; begin) ====
// One message board for the shop tablets, Ian's weld tablet and Matt. Messages live in the backend (msgs / msgadd / msgimg;
// fablist2 also returns them as r.msgs). "Ask Matt" takes a picture of the screen the person is on and sends it with their
// question: it shows on the board and is emailed to Matt.
var MSG_ME = 'Matt';
var shopMsgs = lsGet('shop-msgs') || [], msgWho = lsGet('shop-msg-who') || '', msgBusy = false, msgShot = null, msgMine = lsGet('shop-msg-mine') || [];
function msgCrew(){ return (WELD ? WELD_CREW : SHOP_CREW).concat([MSG_ME]); }
(function msgSetup(){
  var css = document.createElement('style');
  css.textContent = [
    '.msgbtn{position:relative;background:#1F6FB2!important;color:#fff!important;border-color:#1F6FB2!important;font-weight:900}',
    '.msgbtn .pbadge{position:absolute;top:-8px;right:-8px;min-width:26px;height:26px;border-radius:13px;background:#C62828;color:#fff;font-size:15px;font-weight:900;display:flex;align-items:center;justify-content:center;padding:0 6px;border:2px solid #fff}',
    '.askmatt{flex:none;display:flex;align-items:center;gap:8px;min-height:52px;padding:0 18px 0 14px;border-radius:26px;border:2px solid rgba(255,255,255,.55);background:#1F6FB2;color:#fff;font:inherit;font-size:17px;font-weight:900;cursor:pointer}',
    '.askmatt svg{flex:none}.askmatt:disabled{opacity:.6}#pdfv .pdfbar .pdft{flex:1;min-width:0}#pdfv .pdfbar .pdft h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#msgs .mlist{display:flex;flex-direction:column;gap:10px;margin:8px 0 18px}',
    '#msgs .mm{max-width:min(720px,88%);background:var(--card,#fff);border-radius:16px;padding:10px 14px;border:2px solid var(--line,#DDE3E8);align-self:flex-start}',
    '#msgs .mm.me{align-self:flex-end;background:#E8F1FA;border-color:#B9D3EC}#msgs .mm.boss{border-color:#1F6FB2}',
    '#msgs .mm .mh{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;font-size:14px;font-weight:800;color:#5B6B78}#msgs .mm .mh b{font-size:17px;color:#0F1E29}',
    '#msgs .mm .mj{display:inline-block;margin-top:4px;font-size:13px;font-weight:900;background:#0F1E29;color:#fff;border-radius:8px;padding:2px 8px}',
    '#msgs .mm .mt{font-size:19px;font-weight:700;line-height:1.35;margin-top:4px;white-space:pre-wrap;word-break:break-word}',
    '#msgs .mm .mshot{display:block;margin-top:8px;border:0;padding:0;background:none;cursor:pointer;color:#1F6FB2;font:inherit;font-weight:900;font-size:16px}',
    '#msgs .mm .mshot img{display:block;max-width:280px;width:100%;border-radius:10px;border:2px solid var(--line,#DDE3E8);margin-bottom:4px}',
    '#msgs .mcomp,#msgSheet .mcomp{background:var(--card,#fff);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:10px}',
    '#msgs textarea,#msgSheet textarea{font:inherit;font-size:19px;font-weight:700;padding:12px 14px;border-radius:12px;border:2px solid var(--line,#C9D3DC);min-height:84px;resize:vertical;color:inherit;background:#fff}',
    '.mwho{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.mwho .who{min-height:52px;padding:0 20px;border-radius:12px;border:2px solid var(--line,#C9D3DC);background:#fff;font:inherit;font-size:18px;font-weight:900;cursor:pointer;color:inherit}.mwho .who.on{background:#16445F;border-color:#16445F;color:#fff}',
    '.msend{min-height:60px;padding:0 28px;border-radius:14px;border:0;background:#1F6FB2;color:#fff;font:inherit;font-size:20px;font-weight:900;cursor:pointer;margin-left:auto}.msend:disabled{opacity:.4;cursor:default}',
    '#msgSheet{position:fixed;inset:0;z-index:60;background:rgba(15,30,41,.55);display:flex;align-items:flex-end;justify-content:center;padding:16px}#msgSheet[hidden]{display:none}',
    '#msgSheet .mcomp{width:min(760px,100%);max-height:92vh;overflow:auto}#msgSheet h3{margin:0;font-size:22px;font-weight:900}#msgSheet .msub{color:#5B6B78;font-weight:700;font-size:15px}',
    '#msgSheet .mprev{max-height:38vh;width:auto;max-width:100%;align-self:center;border-radius:10px;border:2px solid var(--line,#DDE3E8)}',
    '#msgSheet .mrow{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.mcancel{min-height:60px;padding:0 22px;border-radius:14px;border:2px solid var(--line,#C9D3DC);background:#fff;font:inherit;font-size:18px;font-weight:900;cursor:pointer;color:inherit}',
    '#msgView{position:fixed;inset:0;z-index:70;background:rgba(15,30,41,.88);display:flex;align-items:center;justify-content:center;padding:14px}#msgView[hidden]{display:none}#msgView img{max-width:100%;max-height:100%;border-radius:8px;background:#fff}',
    '#msgs .mempty{color:#5B6B78;font-weight:700;padding:6px 2px}',
    '@media (max-width:600px){.askmatt{min-height:46px;padding:0 12px}.askmatt span{display:none}.msgbtn .mlg{display:none}.brand.top{flex-wrap:wrap;row-gap:8px}}'
  ].join('\n');
  document.head.appendChild(css);
  var rl = el('reload'); if (!rl) return;
  var b = document.createElement('button'); b.type = 'button'; b.className = 'btn msgbtn'; b.id = 'msgBtn';
  b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-5px"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="mlg"> Messages</span><span class="pbadge" id="msgBadge" hidden></span>'; b.setAttribute('aria-label', 'Messages');
  rl.parentNode.insertBefore(b, el('partsBtn') || rl);
  var sec = document.createElement('section'); sec.id = 'msgs'; sec.hidden = true;
  el('list').parentNode.insertBefore(sec, el('list').nextSibling);
  // "Ask Matt" sits in the job's header (and a PDF's bar), right of the job name, so it never covers a tick box
  var mkAsk = function(){ var a = document.createElement('button'); a.type = 'button'; a.className = 'askmatt'; a.setAttribute('aria-label', 'Send Matt this screen with a question');
    a.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Ask Matt</span>';
    a.onclick = msgAsk; return a; };
  var jh = document.querySelector('#job .apphead'); if (jh) jh.appendChild(mkAsk());
  setInterval(function(){ var bar = document.querySelector('#pdfv .pdfbar'); if (bar && !bar.querySelector('.askmatt')) bar.appendChild(mkAsk()); }, 700);   // a PDF's bar is drawn when it opens
  var sh = document.createElement('div'); sh.id = 'msgSheet'; sh.hidden = true; document.body.appendChild(sh);
  var vw = document.createElement('div'); vw.id = 'msgView'; vw.hidden = true; vw.onclick = function(){ vw.hidden = true; vw.innerHTML = ''; }; document.body.appendChild(vw);
  b.onclick = msgOpen;
  msgBadge();
})();
function msgSeen(){ return +(lsGet('shop-msg-seen') || 0); }
function msgBadge(){ var bd = el('msgBadge'); if (!bd) return; var s = msgSeen(), n = shopMsgs.filter(function(m){ return m.at > s && msgMine.indexOf(m.id) < 0; }).length; bd.hidden = !n; bd.textContent = n > 99 ? '99+' : n; }
function msgFrom(r){ if (r && Array.isArray(r.msgs)){ shopMsgs = r.msgs; lsSet('shop-msgs', shopMsgs.slice(-120)); msgBadge(); if (el('msgs') && !el('msgs').hidden){ lsSet('shop-msg-seen', Date.now()); msgBadge(); if (!msgBusy) msgRender(); } } }
function msgPull(){ return api('msgs').then(msgFrom, function(){}); }
function msgOpen(){ ['list', 'job', 'mgr', 'parts'].forEach(function(id){ if (el(id)) el(id).hidden = true; }); el('msgs').hidden = false; lsSet('shop-msg-seen', Date.now()); msgBadge(); msgRender(); msgPull(); var t = el('msgText'); setTimeout(function(){ window.scrollTo(0, document.body.scrollHeight); }, 30); }
function msgClose(){ el('msgs').hidden = true; el('list').hidden = false; window.scrollTo(0, 0); renderList(false); }
function msgWhen(t){ var d = new Date(t), now = new Date(); return (d.toDateString() === now.toDateString() ? '' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ' ') + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function msgWhoHtml(){ return '<div class="mwho">' + msgCrew().map(function(n){ return '<button type="button" class="who' + (msgWho === n ? ' on' : '') + '" data-m="who" data-n="' + esc(n) + '">' + esc(n) + '</button>'; }).join(''); }
// which job / tab is on screen right now
function msgWhere(){ var o = { job: '', jobName: '', tab: '' };
  try { if (el('job') && !el('job').hidden && typeof cur !== 'undefined' && cur){ o.job = (cur.f && cur.f.id) || ''; o.jobName = String((cur.f && cur.f.name) || (el('jobName') && el('jobName').textContent) || '').replace(/\.xls[xm]$/i, ''); var it = cur.items && cur.items[cur.tab]; o.tab = it ? (it.label || it.sh.name) : ''; } } catch (e) {}
  var pv = document.querySelector('#pdfv .pdft h2'); if (!o.jobName && pv && pv.offsetParent) o.jobName = pv.textContent;
  return o; }
function msgRender(){
  var box = el('msgs');
  var head = '<div class="apphead"><button type="button" class="round" data-m="back" aria-label="Back to the job list"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>' +
    '<div class="ttl"><div class="eyebrow">Shop, weld and Matt</div><h2>Messages</h2></div></div>';
  var list = shopMsgs.slice(-80).map(function(m){
    var me = msgMine.indexOf(m.id) >= 0;
    return '<div class="mm' + (me ? ' me' : '') + (m.by === MSG_ME ? ' boss' : '') + '"><div class="mh"><b>' + esc(m.by || '?') + '</b><span>' + (m.from === 'weld' ? 'Weld · ' : '') + msgWhen(m.at) + '</span></div>' +
      (m.jobName ? '<span class="mj">' + esc(m.jobName) + (m.tab ? ' · ' + esc(m.tab) : '') + '</span>' : '') +
      (m.text ? '<div class="mt">' + esc(m.text) + '</div>' : '') +
      (m.shot ? '<button type="button" class="mshot" data-m="shot" data-id="' + esc(m.shot) + '">' + (m.thumb ? '<img src="' + esc(m.thumb) + '" alt="Screenshot">' : '') + 'View screenshot</button>' : '') + '</div>'; }).join('');
  var any = !!(el('msgText') && el('msgText').value.trim());
  box.innerHTML = head + '<div class="mlist">' + (list || '<div class="mempty">No messages yet.</div>') + '</div>' +
    '<div class="mcomp"><textarea id="msgText" maxlength="1000" placeholder="Write a message…">' + esc(box.getAttribute('data-draft') || '') + '</textarea>' + msgWhoHtml() +
    '<button type="button" class="msend" data-m="send"' + (msgWho ? '' : ' disabled') + '>' + (msgBusy ? 'Sending…' : 'Send') + '</button></div></div>';
}
// ---- "Ask Matt": picture of the screen + question ----
function msgCapture(){
  if (typeof htmlToImage === 'undefined') return Promise.reject(new Error('no screenshot tool'));
  var W = window.innerWidth, H = window.innerHeight, y = window.scrollY, scale = Math.min(1, 1280 / W);
  return htmlToImage.toJpeg(document.body, { quality: 0.72, pixelRatio: scale, width: W, height: H, skipFonts: true, cacheBust: false, backgroundColor: '#EEF2F5',
    style: { transform: 'translateY(' + (-y) + 'px)', transformOrigin: 'top left', margin: '0' },
    filter: function(n){ return !(n && (n.tagName === 'SCRIPT' || n.tagName === 'NOSCRIPT' || n.id === 'msgSheet' || n.id === 'msgView' || n.id === 'toast')); } });
}
function msgThumb(src){ return new Promise(function(res){ var im = new Image(); im.onload = function(){ var w = 360, h = Math.round(im.height * w / im.width), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, 0, 0, w, h); res(c.toDataURL('image/jpeg', 0.6)); }; im.onerror = function(){ res(''); }; im.src = src; }); }
function msgAsk(){
  var bt = this && this.classList ? this : null; if (bt && bt.disabled) return; if (bt) bt.disabled = true; var where = msgWhere();
  msgCapture().then(function(img){ msgShot = { img: img, where: where }; }, function(){ msgShot = { img: '', where: where }; })
    .then(function(){ if (bt) bt.disabled = false; msgSheet(); });
}
function msgSheet(){
  var sh = el('msgSheet'), w = msgShot.where;
  sh.innerHTML = '<div class="mcomp" role="dialog" aria-label="Ask Matt"><h3>Ask Matt about this screen</h3>' +
    '<div class="msub">' + (w.jobName ? esc(w.jobName) + (w.tab ? ' · ' + esc(w.tab) : '') + ' · ' : '') + 'The picture goes on the message board and to Matt’s email.</div>' +
    (msgShot.img ? '<img class="mprev" src="' + msgShot.img + '" alt="This screen">' : '<div class="msub">Couldn’t take a picture of this screen, the question still goes through.</div>') +
    '<textarea id="askText" maxlength="1000" placeholder="What’s the question?"></textarea>' + msgWhoHtml() + '</div>' +
    '<div class="mrow"><button type="button" class="mcancel" data-m="cancel">Cancel</button><button type="button" class="msend" data-m="asksend"' + (msgWho ? '' : ' disabled') + '>' + (msgBusy ? 'Sending…' : 'Send to Matt') + '</button></div></div>';
  sh.hidden = false; setTimeout(function(){ var t = el('askText'); if (t) t.focus(); }, 60);
}
function msgSend(text, shot){
  if (msgBusy) return Promise.resolve(); msgBusy = true;
  var where = shot ? shot.where : msgWhere(), req = { text: text, by: msgWho, from: WELD ? 'weld' : 'shop', job: where.job, jobName: where.jobName, tab: where.tab };
  var prep = shot && shot.img ? msgThumb(shot.img).then(function(t){ req.img = shot.img; req.thumb = t; }) : Promise.resolve();
  return prep.then(function(){ return api('msgadd', req); }).then(function(r){
    msgBusy = false; if (r && r.id){ msgMine.push(r.id); lsSet('shop-msg-mine', msgMine.slice(-200)); } msgFrom(r); if (!el('msgs').hidden) msgRender();
    toast(shot ? (r && r.mailed === false ? '✓ Sent (email didn’t go: it’s on the board)' : '✓ Sent to Matt') : '✓ Sent'); return true;
  }, function(err){ msgBusy = false; toast('Couldn’t send it (' + ((err && err.message) || 'no signal') + '). Try again.'); if (!el('msgs').hidden) msgRender(); return false; });
}
document.addEventListener('click', function(e){
  var b = e.target.closest('[data-m]'); if (!b || !(b.closest('#msgs') || b.closest('#msgSheet'))) return;
  var a = b.getAttribute('data-m'), box = el('msgs'), inSheet = !!b.closest('#msgSheet');
  if (a === 'back') return msgClose();
  if (a === 'who'){ msgWho = b.getAttribute('data-n'); lsSet('shop-msg-who', msgWho); [].forEach.call(b.parentNode.querySelectorAll('.who'), function(x){ x.classList.toggle('on', x === b); }); var s = (inSheet ? el('msgSheet') : box).querySelector('.msend'); if (s) s.disabled = false; return; }
  if (a === 'send'){ var t = el('msgText').value.trim(); if (!t || !msgWho) return; box.setAttribute('data-draft', ''); b.disabled = true; b.textContent = 'Sending…';
    msgSend(t, null).then(function(ok){ if (!ok){ box.setAttribute('data-draft', t); msgRender(); } else setTimeout(function(){ window.scrollTo(0, document.body.scrollHeight); }, 30); }); return; }
  if (a === 'cancel'){ el('msgSheet').hidden = true; msgShot = null; return; }
  if (a === 'asksend'){ var q = el('askText').value.trim(); if (!msgWho || (!q && !(msgShot && msgShot.img))) return toast('Write your question first'); b.disabled = true; b.textContent = 'Sending…';
    msgSend(q, msgShot).then(function(ok){ if (ok){ el('msgSheet').hidden = true; msgShot = null; } else { b.disabled = false; b.textContent = 'Send to Matt'; } }); return; }
  if (a === 'shot'){ var id = b.getAttribute('data-id'), vw = el('msgView'); vw.innerHTML = '<div style="color:#fff;font-weight:900;font-size:20px">Loading the screenshot…</div>'; vw.hidden = false;
    api('msgimg', { id: id }).then(function(r){ if (vw.hidden) return; vw.innerHTML = r && r.img ? '<img src="' + r.img + '" alt="Screenshot">' : '<div style="color:#fff;font-weight:900">Couldn’t load it.</div>'; },
      function(){ vw.innerHTML = '<div style="color:#fff;font-weight:900">Couldn’t load it (no signal?).</div>'; }); return; }
});
document.addEventListener('input', function(e){ if (e.target && e.target.id === 'msgText') el('msgs').setAttribute('data-draft', e.target.value); });
// ---- manager screen: delete messages ----
(function msgMgrSetup(){
  var mg = el('mgr'), ins = el('insList'); if (!mg || !ins) return;
  var h = document.createElement('h3'); h.className = 'mgrh mgrh2'; h.textContent = 'Messages';
  var p = document.createElement('p'); p.className = 'mgrnote'; p.textContent = 'Everything on the Messages board, newest first. Delete takes a message off every tablet (its screenshot goes to the Drive trash).';
  var box = document.createElement('div'); box.className = 'prio'; box.id = 'mgrMsgs';
  var after = ins.nextSibling; ins.parentNode.insertBefore(h, after); ins.parentNode.insertBefore(p, after); ins.parentNode.insertBefore(box, after);
  var css = document.createElement('style');
  css.textContent = '#mgrMsgs .mrow2{display:flex;align-items:center;gap:12px;background:var(--card,#fff);border-radius:14px;padding:10px 14px;margin-bottom:8px;border:2px solid var(--line,#DDE3E8)}' +
    '#mgrMsgs .mrow2 .mi{flex:1;min-width:0}#mgrMsgs .mrow2 .mi b{font-size:17px;font-weight:900}#mgrMsgs .mrow2 .mi span{display:block;font-size:14px;font-weight:700;color:#5B6B78}' +
    '#mgrMsgs .mrow2 .mi p{margin:2px 0 0;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#mgrMsgs .mrow2 img{width:72px;border-radius:6px;border:1px solid var(--line,#DDE3E8);flex:none}' +
    '#mgrMsgs .mdel{min-height:48px;padding:0 16px;border-radius:12px;border:2px solid #C62828;background:#fff;color:#C62828;font:inherit;font-size:16px;font-weight:900;cursor:pointer;flex:none}#mgrMsgs .mempty{color:#5B6B78;font-weight:700;padding:4px 2px}';
  document.head.appendChild(css);
  // draw it whenever the manager screen opens
  if (window.MutationObserver) new MutationObserver(function(){ if (!mg.hidden){ msgMgrRender(); msgPull().then(msgMgrRender); } }).observe(mg, { attributes: true, attributeFilter: ['hidden'] });
  box.addEventListener('click', function(e){
    var b = e.target.closest('[data-mdel]'); if (!b) return; var id = b.getAttribute('data-mdel'), m = shopMsgs.filter(function(x){ return x.id === id; })[0]; if (!m) return;
    confirmBox('Delete this message from ' + (m.by || '?') + '?' + (m.shot ? ' Its screenshot goes to the Drive trash.' : ''), function(){
      shopMsgs = shopMsgs.filter(function(x){ return x.id !== id; }); msgMgrRender(); msgBadge();
      api('msgdel', { id: id }).then(function(r){ msgFrom(r); msgMgrRender(); toast('✓ Deleted'); }, function(err){ toast('Couldn’t delete it (' + ((err && err.message) || 'no signal') + ').'); msgPull().then(msgMgrRender); });
    });
  });
})();
function msgMgrRender(){
  var box = el('mgrMsgs'); if (!box) return;
  var list = shopMsgs.slice().reverse();
  box.innerHTML = list.length ? list.map(function(m){
    return '<div class="mrow2">' + (m.thumb ? '<img src="' + esc(m.thumb) + '" alt="">' : '') + '<div class="mi"><b>' + esc(m.by || '?') + '</b><span>' + (m.from === 'weld' ? 'Weld · ' : '') + msgWhen(m.at) + (m.jobName ? ' · ' + esc(m.jobName) : '') + '</span>' +
      (m.text ? '<p>' + esc(m.text) + '</p>' : '') + '</div><button type="button" class="mdel" data-mdel="' + esc(m.id) + '">Delete</button></div>'; }).join('') : '<div class="mempty">No messages.</div>';
}
// ==== SHOP MESSAGES (end) ====
