// ---------- motion: the check draws itself when a box is ticked; a small confetti pop when a unit's last box is ticked ----------
// Works on every tick box (cut sheet, post sheet, PDF lists, stair tabs, weld boxes) by watching the tap, letting the app
// redraw, then finding the same box again. Nothing here changes what gets saved. Off when the tablet asks for less motion.
(function(){
  var calm = function(){ try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  var q = function(v){ return String(v).replace(/["\\]/g, '\\$&'); };
  var dataSel = function(n){ var a = []; for (var i = 0; i < n.attributes.length; i++){ var at = n.attributes[i]; if (/^data-/.test(at.name)) a.push('[' + at.name + '="' + q(at.value) + '"]'); } return a.join(''); };
  // a selector that finds this box again after the app redraws the table
  var findSel = function(t){
    var base = t.tagName.toLowerCase() + '.' + (t.classList.contains('sbox') ? 'sbox' : 'chk'), own = dataSel(t);
    if (own) return base + own;
    var tr = t.closest('tr'), up = tr && dataSel(tr);
    return up ? 'tr' + up + ' ' + base : null;
  };
  var boxes = function(rows){ var a = []; rows.forEach(function(r){ var c = r.querySelectorAll('td.chk:not(.ro):not(.wchk)'); for (var i = 0; i < c.length; i++) a.push(c[i]); }); return a; };
  // the unit this box sits in (rows between two "Unit … layout" bars); no unit bars = the whole table
  var unitJustDone = function(td){
    var tr = td.closest('tr'), tb = tr && tr.parentNode; if (!tb) return false;
    var rows = Array.prototype.slice.call(tb.children), i = rows.indexOf(tr), hasBars = rows.some(function(r){ return r.classList.contains('unitbar'); });
    var a = i, b = i; if (hasBars){ while (a > 0 && !rows[a - 1].classList.contains('unitbar')) a--; while (b < rows.length - 1 && !rows[b + 1].classList.contains('unitbar')) b++; } else { a = 0; b = rows.length - 1; }
    var bx = boxes(rows.slice(a, b + 1));
    return bx.length >= (hasBars ? 2 : 3) && bx.every(function(c){ return c.classList.contains('on'); });
  };
  var burst = function(from){
    if (!from || !from.animate) return;
    var r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, cols = ['#E8590C', '#2E6B2A', '#0F1E29', '#FFD23F', '#DCEFD8'];
    for (var i = 0; i < 26; i++){
      var d = document.createElement('i'); d.className = 'ckfx'; d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.background = cols[i % cols.length];
      if (i % 3 === 0){ d.style.borderRadius = '50%'; d.style.height = '8px'; }
      document.body.appendChild(d);
      var ang = Math.random() * Math.PI * 2, v = 50 + Math.random() * 80, dx = Math.cos(ang) * v, dy = Math.sin(ang) * v - 50, rot = Math.random() * 720 - 360;
      d.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + rot / 2 + 'deg)', opacity: 1, offset: .45 },
        { transform: 'translate(' + dx * 1.2 + 'px,' + (dy + 100) + 'px) rotate(' + rot + 'deg)', opacity: 0 }], { duration: 850 + Math.random() * 250, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = (function(n){ return function(){ n.remove(); }; })(d);
    }
  };
  document.addEventListener('click', function(e){
    var t = e.target.closest && e.target.closest('td.chk:not(.ro), button.sbox');
    if (!t || t.classList.contains('on') || calm()) return;   // only a box going from empty to ticked
    var s = findSel(t); if (!s) return;
    setTimeout(function(){
      var n = document.querySelector(s); if (!n || !n.classList.contains('on')) return;   // on hold, or nothing changed
      var b = n.querySelector('.box') || n; b.classList.remove('drawck'); void b.offsetWidth; b.classList.add('drawck');
      if (!WELD && n.tagName === 'TD' && !n.classList.contains('wchk') && unitJustDone(n)) burst(b);
    }, 0);
  }, true);
})();
