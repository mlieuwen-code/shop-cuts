// ==== SHOP MESSAGES (shared by Shop Cuts and Shop Welds; begin) ====
// One message board for the shop tablets, Ian's weld tablet and Matt. Messages live in the backend (msgs / msgadd / msgimg;
// fablist2 also returns them as r.msgs). "Ask Matt" takes a picture of the screen the person is on and sends it with their
// question: it shows on the board and is emailed to Matt.
var MSG_ME = 'Matt', msgOpenPending = false, msgNoTuck = 0;
var shopMsgs = lsGet('shop-msgs') || [], msgWho = lsGet('shop-msg-who') || '', msgBusy = false, msgShot = null, msgMine = lsGet('shop-msg-mine') || [];
function msgCrew(){ return (WELD ? WELD_CREW : SHOP_CREW).concat([MSG_ME]); }
(function msgSetup(){
  var css = document.createElement('style');
  css.textContent = [
    '.msgbtn{position:relative;background:#1F6FB2!important;color:#fff!important;border-color:#1F6FB2!important;font-weight:900}',
    '.msgbtn .pbadge{position:absolute;top:-12px;right:-12px;min-width:32px;height:32px;border-radius:16px;background:#E01E1E;color:#fff;font-size:18px;font-weight:900;display:flex;align-items:center;justify-content:center;padding:0 8px;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)}',
    '.msgbtn .pbadge[hidden]{display:none}.msgbtn.unread{animation:msgpulse 1.6s ease-in-out infinite}',
    '@keyframes msgpulse{0%,100%{box-shadow:0 0 0 0 rgba(224,30,30,.7)}50%{box-shadow:0 0 0 12px rgba(224,30,30,0)}}',
    '#msgAlert{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:80;width:min(640px,calc(100% - 24px));background:#0F1E29;color:#fff;border-radius:18px;padding:14px 16px;display:flex;gap:14px;align-items:center;box-shadow:0 10px 30px rgba(0,0,0,.4);border:3px solid #E01E1E;animation:msgdrop .35s ease-out}',
    '#msgAlert[hidden]{display:none}#msgAlert .ma-ic{flex:none;width:48px;height:48px;border-radius:24px;background:#E01E1E;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:900}',
    '#msgAlert .ma-t{flex:1;min-width:0}#msgAlert .ma-t b{display:block;font-size:19px;font-weight:900}#msgAlert .ma-t span{display:block;font-size:17px;font-weight:700;opacity:.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#msgAlert button{flex:none;min-height:52px;padding:0 18px;border-radius:12px;border:0;font:inherit;font-size:17px;font-weight:900;cursor:pointer}#msgAlert .ma-go{background:#1F6FB2;color:#fff}#msgAlert .ma-x{background:rgba(255,255,255,.14);color:#fff}',
    '@keyframes msgdrop{from{transform:translate(-50%,-140%)}to{transform:translate(-50%,0)}}',
    '@media (max-width:600px){#msgAlert{top:8px;padding:10px 12px;gap:10px}#msgAlert .ma-ic{width:40px;height:40px}#msgAlert .ma-x{display:none}}',
    '.askmatt{flex:none;display:flex;align-items:center;gap:8px;min-height:52px;padding:0 18px 0 14px;border-radius:26px;border:2px solid rgba(255,255,255,.55);background:#1F6FB2;color:#fff;font:inherit;font-size:17px;font-weight:900;cursor:pointer}',
    '.msgmini{position:relative;flex:none;display:flex;align-items:center;gap:8px;min-height:52px;padding:0 16px 0 14px;border-radius:26px;border:2px solid rgba(255,255,255,.55);background:#16445F;color:#fff;font:inherit;font-size:17px;font-weight:900;cursor:pointer;margin-left:auto}',
    '.msgmini .pbadge{position:absolute;top:-6px;right:-8px;min-width:28px;height:28px;border-radius:14px;background:#E01E1E;color:#fff;font-size:16px;font-weight:900;display:flex;align-items:center;justify-content:center;padding:0 7px;border:3px solid #fff}.msgmini .pbadge[hidden]{display:none}.msgmini.unread{animation:msgpulse 1.6s ease-in-out infinite}',
    '.msgmini + .askmatt{margin-left:0}',
    '.askmatt svg{flex:none}.askmatt:disabled{opacity:.6}#pdfv .pdfbar .pdft{flex:1;min-width:0}#pdfv .pdfbar .pdft h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#msgs .apphead{position:sticky;top:0;z-index:20;background:linear-gradient(160deg,#184A66 0%,#0E2A3B 100%);color:#fff;margin:-18px calc(-1 * max(16px,env(safe-area-inset-right,0px))) 12px calc(-1 * max(16px,env(safe-area-inset-left,0px)));padding:12px 16px;border-bottom:4px solid var(--rblue,#1F6FB2);transition:transform .22s ease;will-change:transform}',
    '#msgs .apphead .round{background:rgba(255,255,255,.14);color:#fff}#msgs .apphead .eyebrow{color:#8FBBD6}#msgs .apphead h2{color:#fff}',
    'body.mtuck #msgs .apphead{transform:translateY(-110%)}',
    '#msgs .mlist{display:flex;flex-direction:column;gap:10px;margin:8px 0 14px}',
    '#msgs .mdays{margin:4px 0 18px}#msgs .mday{border-top:2px solid var(--line,#DDE3E8)}#msgs .mday:first-child{border-top:0}',
    '#msgs .mday summary{list-style:none;display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;min-height:56px;padding:14px 4px;cursor:pointer;-webkit-user-select:none;user-select:none}#msgs .mday summary::-webkit-details-marker{display:none}',
    '#msgs .mday summary::before{content:"";flex:none;width:10px;height:10px;border-right:3px solid #16445F;border-bottom:3px solid #16445F;transform:rotate(-45deg);transition:transform .15s;align-self:center;margin:0 4px 0 2px}#msgs .mday[open] summary::before{transform:rotate(45deg)}',
    '#msgs .mday .mdn{font-size:20px;font-weight:900;color:#0F1E29}#msgs .mday .mdc{font-size:15px;font-weight:800;color:#5B6B78}',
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
    '@media (max-width:600px){.askmatt{min-height:46px;padding:0 12px}.askmatt span{display:none}.msgmini{min-height:46px;padding:0 12px}.msgmini .mlg{display:none}#pdfv .pdfbar .msgmini,#pdfv .pdfbar .askmatt{min-height:40px;padding:0 9px}#pdfv .pdfbar{gap:6px}.msgbtn .mlg{display:none}.brand.top{flex-wrap:wrap;row-gap:8px}}'
  ].join('\n');
  document.head.appendChild(css);
  var rl = el('reload'); if (!rl) return;
  var b = document.createElement('button'); b.type = 'button'; b.className = 'btn msgbtn'; b.id = 'msgBtn';
  b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-5px"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="mlg"> Messages</span><span class="pbadge msgcount" id="msgBadge" hidden></span>'; b.setAttribute('aria-label', 'Messages');
  rl.parentNode.insertBefore(b, el('partsBtn') || rl);
  var sec = document.createElement('section'); sec.id = 'msgs'; sec.hidden = true;
  el('list').parentNode.insertBefore(sec, el('list').nextSibling);
  // "Ask Matt" sits in the job's header (and a PDF's bar), right of the job name, so it never covers a tick box
  var mkAsk = function(){ var a = document.createElement('button'); a.type = 'button'; a.className = 'askmatt'; a.setAttribute('aria-label', 'Send Matt this screen with a question');
    a.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Ask Matt</span>';
    a.onclick = msgAsk; return a; };
  // a Messages button beside Ask Matt, so the board is a tap away from inside a job or a PDF too
  var mkMsg = function(){ var m = document.createElement('button'); m.type = 'button'; m.className = 'msgmini'; m.setAttribute('aria-label', 'Messages');
    m.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="mlg">Messages</span><span class="pbadge msgcount" hidden></span>';
    m.onclick = msgOpen; return m; };
  var jh = document.querySelector('#job .apphead'); if (jh){ jh.appendChild(mkMsg()); jh.appendChild(mkAsk()); }
  setInterval(function(){ var bar = document.querySelector('#pdfv .pdfbar'); if (bar && !bar.querySelector('.askmatt')){ bar.appendChild(mkMsg()); bar.appendChild(mkAsk()); msgBadge(); } }, 700);   // a PDF's bar is drawn when it opens
  var sh = document.createElement('div'); sh.id = 'msgSheet'; sh.hidden = true; document.body.appendChild(sh);
  var vw = document.createElement('div'); vw.id = 'msgView'; vw.hidden = true; vw.onclick = function(){ vw.hidden = true; vw.innerHTML = ''; }; document.body.appendChild(vw);
  b.onclick = msgOpen;
  var al = document.createElement('div'); al.id = 'msgAlert'; al.hidden = true; al.setAttribute('role', 'alert'); document.body.appendChild(al);
  al.onclick = function(e){ var x = e.target.closest('button'); al.hidden = true; if (x && x.className === 'ma-x') return; msgOpen(); };
  if (lsGet('shop-msg-alerted') == null) lsSet('shop-msg-alerted', shopMsgs.reduce(function(a, m){ return Math.max(a, m.at || 0); }, Date.now() - 60000));   // first run on this tablet: no alert for old messages
  msgBadge();
  // check for new messages every 30 seconds while the app is on screen
  setInterval(function(){ if (document.visibilityState === 'visible') msgPull(); }, 30000);
})();
function msgSeen(){ return +(lsGet('shop-msg-seen') || 0); }
function msgUnread(){ var s = msgSeen(); return shopMsgs.filter(function(m){ return m.at > s && msgMine.indexOf(m.id) < 0 && m.by !== msgWho; }); }
function msgBadge(){ var n = msgUnread().length, t = n > 99 ? '99+' : String(n);
  [].forEach.call(document.querySelectorAll('.msgcount'), function(bd){ bd.hidden = !n; bd.textContent = t; });
  [].forEach.call(document.querySelectorAll('#msgBtn, .msgmini'), function(b){ b.classList.toggle('unread', !!n); b.setAttribute('aria-label', n ? 'Messages, ' + n + ' unread' : 'Messages'); }); }
// a new message from someone else: drop-down alert at the top of the screen, a chime and a buzz (once per message)
function msgAlertNew(){
  var shown = +(lsGet('shop-msg-alerted') || 0), fresh = msgUnread().filter(function(m){ return m.at > shown; });
  if (!fresh.length) return; lsSet('shop-msg-alerted', Math.max.apply(null, fresh.map(function(m){ return m.at; })));
  if (el('msgs') && !el('msgs').hidden) return;
  var m = fresh[fresh.length - 1], al = el('msgAlert'); if (!al) return;
  al.innerHTML = '<div class="ma-ic">' + (fresh.length > 1 ? fresh.length : '💬') + '</div><div class="ma-t"><b>' + (fresh.length > 1 ? fresh.length + ' new messages' : 'New message from ' + esc(m.by || '?')) + '</b><span>' + esc(m.text || (m.shot ? 'Sent a screenshot' : '')) + '</span></div>' +
    '<button type="button" class="ma-go">View</button><button type="button" class="ma-x" aria-label="Dismiss">✕</button>';
  al.hidden = false;
  try { if (navigator.vibrate) navigator.vibrate([180, 90, 180]); } catch (e) {}
  try { var A = window.AudioContext || window.webkitAudioContext, ac = msgAlertNew.ac || (msgAlertNew.ac = new A()); [880, 1320].forEach(function(f, i){ var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.18; o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.17); }); } catch (e) {}
}
function msgFrom(r){ if (msgOpenPending && r && Array.isArray(r.files)){ msgOpenPending = false; setTimeout(msgOpen, 60); }
  if (r && Array.isArray(r.msgs)){ shopMsgs = r.msgs; lsSet('shop-msgs', shopMsgs.slice(-120)); msgBadge(); msgAlertNew(); if (el('msgs') && !el('msgs').hidden){ lsSet('shop-msg-seen', Date.now()); msgBadge(); if (!msgBusy) msgRefresh(); } } }
// new messages arriving while someone is typing: the text, the cursor and the keyboard stay
function msgRefresh(){ var t = el('msgText'), f = t && document.activeElement === t, a = t && t.selectionStart, y = window.scrollY, sg = shopMsgs.map(function(m){ return m.id; }).join(); if (t && sg === msgSig) return; msgSig = sg; msgRender();
  if (f){ t = el('msgText'); t.focus(); try { t.setSelectionRange(a, a); } catch (e) {} window.scrollTo(0, y); } }
var msgSig = '';
function msgPull(){ return api('msgs').then(msgFrom, function(){}); }
var msgBack = null;
function msgOpen(){ if (el('msgAlert')) el('msgAlert').hidden = true; document.body.classList.remove('mtuck'); msgNoTuck = Date.now() + 700;
  if (!el('msgs').hidden) return msgRender();
  // remember the screen they came from (a job, a PDF, the manager screen) so Back goes straight back to it
  var pv = el('pdfv');
  msgBack = pv && !pv.hidden ? { v: 'pdf', y: pv.scrollTop } : (el('job') && !el('job').hidden) ? { v: 'job', y: window.scrollY } : (el('mgr') && !el('mgr').hidden) ? { v: 'mgr', y: window.scrollY } : (el('parts') && !el('parts').hidden) ? { v: 'parts', y: window.scrollY } : null;
  if (pv && !pv.hidden){ pv.hidden = true; document.body.classList.remove('pdfopen'); }
  msgFresh = {}; msgUnread().forEach(function(m){ msgFresh[m.id] = 1; });   // keep days with unread messages open on this visit
  ['list', 'job', 'mgr', 'parts'].forEach(function(id){ if (el(id)) el(id).hidden = true; }); el('msgs').hidden = false; lsSet('shop-msg-seen', Date.now()); msgBadge(); msgRender(); msgPull(); var t = el('msgText'); setTimeout(function(){ window.scrollTo(0, document.body.scrollHeight); }, 30); }
function msgClose(){ el('msgs').hidden = true; var b = msgBack; msgBack = null;
  if (b && b.v === 'pdf' && el('pdfv') && el('pdfv').innerHTML){ var pv = el('pdfv'); pv.hidden = false; document.body.classList.add('pdfopen'); pv.scrollTop = b.y; el('list').hidden = false; return; }
  if (b && (b.v === 'job' || b.v === 'mgr' || b.v === 'parts') && el(b.v)){ el(b.v).hidden = false; setTimeout(function(){ window.scrollTo(0, b.y); }, 30); return; }
  el('list').hidden = false; window.scrollTo(0, 0); renderList(false); }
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
  // grouped by day: today (and any day with unread messages) open, older days folded to one line — tap to open
  var unread = {}; for (var fk in msgFresh) unread[fk] = 1; msgUnread().forEach(function(m){ unread[m.id] = 1; });
  var days = [], byKey = {};
  shopMsgs.slice(-80).forEach(function(m){ var k = new Date(m.at).toDateString(); if (!byKey[k]){ byKey[k] = { k: k, at: m.at, ms: [] }; days.push(byKey[k]); } byKey[k].ms.push(m); });
  var today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
  var list = days.map(function(d){
    var open = d.k === today || d.ms.some(function(m){ return unread[m.id]; }); if (msgDayOpen[d.k] != null) open = msgDayOpen[d.k];
    var nm = d.k === today ? 'Today' : d.k === yest ? 'Yesterday' : new Date(d.at).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
    var who = []; d.ms.forEach(function(m){ if (m.by && who.indexOf(m.by) < 0) who.push(m.by); });
    return '<details class="mday" data-k="' + esc(d.k) + '"' + (open ? ' open' : '') + '><summary><span class="mdn">' + nm + '</span><span class="mdc">' + d.ms.length + (d.ms.length === 1 ? ' message' : ' messages') + (who.length ? ' · ' + esc(who.slice(0, 4).join(', ')) + (who.length > 4 ? '…' : '') : '') + '</span></summary><div class="mlist">' +
      d.ms.map(function(m){
    var me = msgMine.indexOf(m.id) >= 0;
    return '<div class="mm' + (me ? ' me' : '') + (m.by === MSG_ME ? ' boss' : '') + '"><div class="mh"><b>' + esc(m.by || '?') + '</b><span>' + (m.from === 'weld' ? 'Weld · ' : '') + new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</span></div>' +
      (m.jobName ? '<span class="mj">' + esc(m.jobName) + (m.tab ? ' · ' + esc(m.tab) : '') + '</span>' : '') +
      (m.text ? '<div class="mt">' + esc(m.text) + '</div>' : '') +
      (m.shot ? '<button type="button" class="mshot" data-m="shot" data-id="' + esc(m.shot) + '">' + (m.thumb ? '<img src="' + esc(m.thumb) + '" alt="Screenshot">' : '') + 'View screenshot</button>' : '') + '</div>'; }).join('') + '</div></details>'; }).join('');
  var any = !!(el('msgText') && el('msgText').value.trim());
  box.innerHTML = head + '<div class="mdays">' + (list || '<div class="mempty">No messages yet.</div>') + '</div>' +
    '<div class="mcomp"><textarea id="msgText" maxlength="1000" placeholder="Write a message…">' + esc(box.getAttribute('data-draft') || '') + '</textarea>' + msgWhoHtml() +
    '<button type="button" class="msend" data-m="send"' + (msgWho ? '' : ' disabled') + '>' + (msgBusy ? 'Sending…' : 'Send') + '</button></div></div>';
  [].forEach.call(box.querySelectorAll('details.mday'), function(dt){ dt.addEventListener('toggle', function(){ msgDayOpen[dt.getAttribute('data-k')] = dt.open; }); });
}
var msgDayOpen = {}, msgFresh = {};
// the board's header (with Back) tucks away while scrolling down and comes straight back on any move up, like the tick pages
(function(){
  var lastY = window.scrollY, ticking = false;
  function tuck(on){ if (document.body.classList.contains('mtuck') !== on) document.body.classList.toggle('mtuck', on); }
  window.addEventListener('scroll', function(){ if (ticking) return; ticking = true; requestAnimationFrame(function(){
    ticking = false; var y = window.scrollY, d = y - lastY, m = el('msgs');
    if (!m || m.hidden || y < 80 || Date.now() < msgNoTuck){ tuck(false); lastY = y; return; }
    if (d > 8){ tuck(true); lastY = y; } else if (d < -4){ tuck(false); lastY = y; }
  }); }, { passive: true });
})();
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
    msgSend(t, null).then(function(ok){ if (!ok){ box.setAttribute('data-draft', t); msgRender(); } else { msgNoTuck = Date.now() + 700; setTimeout(function(){ window.scrollTo(0, document.body.scrollHeight); }, 30); } }); return; }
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
  var np = document.createElement('div'); np.id = 'mpRow'; np.className = 'mprow';
  if (WELD) np.hidden = true;   // Matt's phone runs Shop Cuts
  np.innerHTML = '<div class="mi"><b>Notifications on this phone</b><span id="mpSt">Get a notification for every new message, even with the app closed.</span></div><button type="button" class="mpbtn" id="mpBtn">Turn on</button>';
  var pan = mg.querySelector('.mgrpanel[data-mp="msgs"]');
  if (pan){ h.className = 'mgrh'; p.textContent = 'Everything on the Messages board, grouped by job, the job with the newest message first. Delete takes a message off every tablet (its screenshot goes to the Drive trash).'; [h, p, np, box].forEach(function(n){ pan.appendChild(n); }); }
  else { var after = ins.nextSibling; ins.parentNode.insertBefore(h, after); ins.parentNode.insertBefore(p, after); ins.parentNode.insertBefore(np, after); ins.parentNode.insertBefore(box, after); }
  var css = document.createElement('style');
  css.textContent = '#mgrMsgs .mrow2{display:flex;align-items:center;gap:12px;background:var(--card,#fff);border-radius:14px;padding:10px 14px;margin-bottom:8px;border:2px solid var(--line,#DDE3E8)}' +
    '#mgrMsgs .mrow2 .mi{flex:1;min-width:0}#mgrMsgs .mrow2 .mi b{font-size:17px;font-weight:900}#mgrMsgs .mrow2 .mi span{display:block;font-size:14px;font-weight:700;color:#5B6B78}' +
    '#mgrMsgs .mrow2 .mi p{margin:2px 0 0;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#mgrMsgs .mrow2 img{width:72px;border-radius:6px;border:1px solid var(--line,#DDE3E8);flex:none}' +
    '.mprow{display:flex;align-items:center;gap:12px;background:#E8F1FA;border:2px solid #B9D3EC;border-radius:14px;padding:12px 14px;margin:0 0 12px}.mprow .mi{flex:1;min-width:0}.mprow b{font-size:18px;font-weight:900}.mprow span{display:block;font-size:15px;font-weight:700;color:#33434F}' +
    '.mpbtn{min-height:52px;padding:0 20px;border-radius:12px;border:0;background:#1F6FB2;color:#fff;font:inherit;font-size:17px;font-weight:900;cursor:pointer;flex:none}.mpbtn.on{background:#1E7A46}' +
    '#mgrMsgs .mgrp{margin:0 0 14px}#mgrMsgs .mgrph{display:flex;align-items:baseline;gap:10px;font-size:18px;font-weight:900;margin:4px 2px 8px;padding-bottom:4px;border-bottom:2px solid var(--line,#DDE3E8)}#mgrMsgs .mgrph small{font-size:14px;font-weight:800;color:#5B6B78}' +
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
  var list = shopMsgs.slice().reverse(), groups = [], gi = {};
  if (el('mtMsgs')) el('mtMsgs').textContent = list.length ? list.length : '';
  // grouped by job (messages with no job together), the group with the newest message first
  list.forEach(function(m){ var k = m.jobName || ''; if (!gi[k]){ gi[k] = { name: k, ms: [] }; groups.push(gi[k]); } gi[k].ms.push(m); });
  var row = function(m){
    return '<div class="mrow2">' + (m.thumb ? '<img src="' + esc(m.thumb) + '" alt="">' : '') + '<div class="mi"><b>' + esc(m.by || '?') + '</b><span>' + (m.from === 'weld' ? 'Weld · ' : '') + msgWhen(m.at) + '</span>' +
      (m.text ? '<p>' + esc(m.text) + '</p>' : '') + '</div><button type="button" class="mdel" data-mdel="' + esc(m.id) + '">Delete</button></div>'; };
  box.innerHTML = groups.length ? groups.map(function(g){ return '<div class="mgrp"><div class="mgrph">' + esc(g.name ? g.name.replace(/\.(xls[xm]|pdf)$/i, '') : 'Not about a job') + '<small>' + g.ms.length + ' message' + (g.ms.length === 1 ? '' : 's') + '</small></div>' + g.ms.map(row).join('') + '</div>'; }).join('') : '<div class="mempty">No messages.</div>';
}
// ---- push notifications for Matt's phone (manager screen) ----
// The backend sends an empty push; the app's service worker fetches the new messages (mattpushnotes) and shows them.
var MP_PUB = 'BGfucHXMDwibX65-WqRBVeJiksPYCKjTcJdZTe-YwkZ3SiygQyQlCew440JQLxpNu08JADSW68PAQLFYtHyTGcM';
function mpOk(){ return !(typeof isPreview === 'function' && isPreview()) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
function mpKey(){ var s = MP_PUB.replace(/-/g, '+').replace(/_/g, '/'), raw = atob(s + '==='.slice((s.length + 3) % 4)), a = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i); return a; }
function mpTell(reg, since){ var w = reg.active || navigator.serviceWorker.controller; if (w) w.postMessage({ mpConf: { api: API_URL, pin: getPin(), since: since || 0 } }); }
function mpState(st, msg){ var b = el('mpBtn'), t = el('mpSt'); if (!b) return; b.setAttribute('data-st', st); b.className = 'mpbtn' + (st === 'on' ? ' on' : '');
  b.textContent = st === 'on' ? 'On · send a test' : st === 'blocked' ? 'Blocked' : st === 'na' ? 'Not here' : 'Turn on';
  t.textContent = msg || (st === 'on' ? 'This phone gets a notification for every new message.' : st === 'blocked' ? 'Notifications are blocked for Shop Cuts on this phone. Turn them on in the phone’s settings, then tap here.' : st === 'na' ? 'This browser can’t do notifications. On an iPhone, add Shop Cuts to the Home Screen (Share › Add to Home Screen) and open it from there.' : 'Get a notification for every new message, even with the app closed.'); }
function mpCheck(){
  if (!mpOk()) return mpState('na');
  navigator.serviceWorker.ready.then(function(reg){ return reg.pushManager.getSubscription().then(function(sub){
    if (Notification.permission === 'denied') return mpState('blocked');
    if (Notification.permission !== 'granted') return mpState('off');
    if (!lsGet('matt-push-on')) return mpState('off');   // only the phone that turned this on (a shop tablet with notifications allowed must not get Matt's alerts)
    // turned on before, but the phone lost its sign-up (iPhones drop it now and then): sign up again by itself,
    // so the alerts don't quietly stop (Matt, 24 Dec: no alerts for Dave's messages)
    if (!sub){ if (!getPin()) return mpState('off');
      return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: mpKey() }).then(function(s2){
        mpTell(reg, Date.now() - 2000);
        return api('mattpushsub', { sub: s2.toJSON() }).then(function(){ lsSet('matt-push-at', Date.now()); lsSet('matt-push-on', 1); mpState('on'); });
      }).catch(function(){ mpState('off'); }); }
    mpState('on'); mpTell(reg, 0);
    var last = lsGet('matt-push-at') || 0;
    if (Date.now() - last > 864e5 && getPin()) api('mattpushsub', { sub: sub.toJSON() }).then(function(){ lsSet('matt-push-at', Date.now()); }, function(){});
  }); }).catch(function(){});
}
window.addEventListener('crewpin', function(){ if (lsGet('matt-push-on')) mpCheck(); });   // the notifications helper keeps its own copy of the PIN
function mpTurnOn(){
  Notification.requestPermission().then(function(p){
    if (p !== 'granted'){ mpState(p === 'denied' ? 'blocked' : 'off'); throw { message: p === 'denied' ? 'notifications are blocked' : 'notifications weren’t allowed' }; }
    return navigator.serviceWorker.ready;
  }).then(function(reg){
    return reg.pushManager.getSubscription().then(function(old){ return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: mpKey() }); }).then(function(sub){
      mpTell(reg, Date.now() - 2000);
      return api('mattpushsub', { sub: sub.toJSON() }).then(function(){ lsSet('matt-push-at', Date.now()); lsSet('matt-push-on', 1); return api('mattpushtest'); });
    });
  }).then(function(){ mpState('on'); toast('🔔 On · a test notification is on its way'); }, function(e){ toast('Couldn’t turn on notifications' + (e && e.message ? ': ' + e.message : '')); });
}
document.addEventListener('click', function(e){
  var b = e.target.closest('#mpBtn'); if (!b) return; var st = b.getAttribute('data-st');
  if (st === 'on') return api('mattpushtest').then(function(){ toast('Test notification sent'); }, function(){ toast('No signal, try again'); });
  if (st === 'blocked' || st === 'na') return mpCheck();
  mpTurnOn();
});
if (window.MutationObserver && el('mgr')) new MutationObserver(function(){ if (!el('mgr').hidden) mpCheck(); }).observe(el('mgr'), { attributes: true, attributeFilter: ['hidden'] });
if (mpOk() && lsGet('matt-push-on')) mpCheck();
// tapping a message notification opens the board
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function(e){ if (e.data && e.data.type === 'open-msgs'){ msgPull(); msgOpen(); } });
if (/[#&]msgs\b/.test(location.hash)){ try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} msgOpenPending = true; }
// ==== SHOP MESSAGES (end) ====
