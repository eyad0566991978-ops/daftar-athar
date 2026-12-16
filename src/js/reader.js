/* تجربة القراءة: الكتاب، اللمس والماوس، الفيديو في مكانه، والتكبير */
'use strict';
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l12 7-12 7z"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  snd: '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4zM16.5 9a4 4 0 010 6"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4zM16 10l5 5M21 10l-5 5"/></svg>'
};
const Reader = (() => {
  let book, hot = [], dataSig, hinted = false;
  const stage = $('#stage'), layer = $('#hot'), times = new Map();

  async function init() {
    try { book = new Book($('#gl'), { onRest: rest, onChange: labels, onFrame: follow, reduced: matchMedia('(prefers-reduced-motion:reduce)').matches }); }
    catch (e) { console.error(e); $('#hint').textContent = 'المتصفح هذا ما بيدعم الرسم ثلاثي الأبعاد. حدّثه أو جرّب Chrome أو Safari.'; $('#nav').hidden = true; return; }
    new ResizeObserver(size).observe(stage); size();
    await refresh();
    Store.onChange(() => { if (!$('#reader').hidden) refresh(); });
    pointers();
    $('#next').onclick = () => go(1); $('#prev').onclick = () => go(-1);
    $('#where').onclick = jump; $('#zoomBtn').onclick = () => zoom();
    const fs = $('#fullBtn'), root = document.documentElement;
    if (!root.requestFullscreen) fs.hidden = true;
    fs.onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => {});
    addEventListener('keydown', e => {
      if ($('#reader').hidden || !$('#viewer').hidden || $('#dlg').open || e.target.matches('input,select')) return;
      const k = { ArrowLeft: () => go(book.mir ? -1 : 1), ArrowRight: () => go(book.mir ? 1 : -1), PageDown: () => go(1), PageUp: () => go(-1), Home: () => leave(() => book.goPage(0)), End: () => leave(() => book.goPage(1e9)) }[e.key];
      if (k) { e.preventDefault(); k(); }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) hot.forEach(h => h.v && h.v.pause()); else book.wake(); });
  }
  function size() {
    const st = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--st')) || 0;
    book.resize(stage.clientWidth, stage.clientHeight, { top: 58 + st, bottom: 66 + Math.max(0, parseFloat(getComputedStyle($('#nav')).bottom) - 10 || 0) });
  }
  function ratioOf(front) {
    const r = Store.book.settings.ratio, p = Store.list[0];
    if (r === 'cover') return front.w / front.h;
    if (r === 'first') return p ? p.w / p.h : front.w / front.h;
    return clamp(+r || .7, .3, 3);
  }
  async function refresh() {
    const [front, back] = await Promise.all([Covers.get('front'), Covers.get('back')]);
    const sig = JSON.stringify([Store.book, Store.list.map(p => p.rev)]);
    if (sig === dataSig) return;
    dataSig = sig; clearHot();
    book.setData({ pages: Store.list, ratio: ratioOf(front), paper: Store.book.settings.paper, front, back, dir: Store.book.settings.dir });
    $('#nav').style.direction = book.mir ? 'ltr' : '';
  }
  function labels() {
    if (!book || !book.ratio) return;
    const vis = book.visible(), N = book.pages.length, w = $('#where');
    w.textContent = book.pos === 0 ? 'الغلاف' : book.pos === book.total ? 'الغلاف الخلفي'
      : vis.length ? (vis.length > 1 ? `${vis[0].num} – ${vis[1].num}` : vis[0].num) + ` من ${N}` : 'داخل الغلاف';
    $('#prev').disabled = book.pos === 0; $('#next').disabled = book.pos === book.total;
    $('#zoomBtn').disabled = false;
    const h = $('#hint');
    if (book.pos > 0) hinted = true;
    h.classList.toggle('mid', !N && book.pos === 1);
    if (!N && book.pos === 1) { h.innerHTML = 'الدفتر فاضي. <a href="#manage">أضف أول صفحة</a>'; h.classList.remove('ended'); }
    else { if (!hinted) h.textContent = book.cover('front') ? 'اضغط على الغلاف أو اسحبه لتفتح الدفتر' : 'اضغط لتفتح الدفتر، وارفع غلافك من زر الإدارة فوق'; h.classList.toggle('ended', hinted); }
  }
  const leave = f => { clearHot(); f(); };
  function go(d) { leave(() => d > 0 ? book.next() : book.prev()); }

  /* ---------- اللمس والماوس ---------- */
  function pointers() {
    let s = null; const ids = new Set();
    stage.addEventListener('pointerdown', e => {
      if (e.button) return;
      ids.add(e.pointerId);
      if (ids.size > 1) { if (s?.drag) book.dragEnd(true); s = null; stage.classList.remove('dragging'); if (ids.size === 2 && book.visible().length) { ids.clear(); zoom(e.clientX); } return; }
      if (e.target.closest('.bar')) { ids.delete(e.pointerId); return; }
      s = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), vid: e.target.closest('.vid') };
    });
    stage.addEventListener('pointermove', e => {
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      if (!s.drag && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - s.y) * .8) {
        clearHot();
        if (book.dragStart(Math.sign(dx), s.x, s.y)) { s.drag = true; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); }
        else { s = null; return; }
      }
      if (s && s.drag) book.dragMove(e.clientX);
    });
    const up = cancel => e => {
      ids.delete(e.pointerId);
      if (!s || s.id !== e.pointerId) return;
      const q = s; s = null; stage.classList.remove('dragging');
      if (q.drag) return book.dragEnd(cancel);
      if (cancel || performance.now() - q.t > 600 || Math.hypot(e.clientX - q.x, e.clientY - q.y) > 10) return;
      if (q.vid) return hot.find(h => h.box === q.vid)?.toggle();
      tap(e.clientX);
    };
    stage.addEventListener('pointerup', up(false)); stage.addEventListener('pointercancel', up(true));
  }
  function tap(x) {
    if (book.pos === 0) return go(1);
    if (book.pos === book.total) return go(-1);
    go(book.flipX(x) < stage.clientWidth / 2 ? 1 : -1);      // الصفحة اليسرى = للأمام، كما في الكتاب العربي
  }

  /* ---------- الفيديو ---------- */
  function clearHot() { for (const h of hot) h.kill(); hot = []; }
  function rest() {
    clearHot();
    for (const { side, num } of book.visible()) {
      const p = book.pages[num - 1];
      for (const v of p.media) if (v.type !== 'image') hot.push(hotspot(p, v, side));
    }
    follow();
  }
  function follow() {
    for (const h of hot) {
      const pr = book.pageRect(h.side), r = Img.contain(h.p.w, h.p.h, pr.w, pr.h), v = h.cfg, s = h.box.style;
      const w = v.w * r.w, H = v.h * r.h;
      s.left = pr.x + r.x + v.x * r.w + 'px'; s.top = pr.y + r.y + v.y * r.h + 'px'; s.width = w + 'px'; s.height = H + 'px';
      s.transform = v.rot ? `rotate(${v.rot}deg)` : ''; s.borderRadius = (v.radius || 0) / 100 * Math.min(w, H) + 'px';
    }
  }
  function hotspot(p, cfg, side) {
    const box = el('div', { className: 'vid' + (cfg.icon === false ? ' clean' : ''), tabIndex: 0 });
    box.setAttribute('role', 'button'); box.setAttribute('aria-label', 'تشغيل أو إيقاف الفيديو');
    if (cfg.icon !== false) box.innerHTML = `<span class="play">${ICON.play}</span>`;
    const h = { p, cfg, side, box, dead: false };
    let url, hideT;
    const peek = () => { box.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(() => box.classList.remove('show'), 2600); };
    async function start() {
      if (h.loading) return; h.loading = true;
      const b = await Store.blob(cfg.mediaKey);
      if (h.dead) return;
      if (!b) { h.loading = false; return UI.toast('ملف الفيديو مش موجود'); }
      const v = h.v = document.createElement('video');
      v.playsInline = true; v.loop = !!cfg.loop; v.style.objectFit = cfg.fit || 'contain';
      url = URL.createObjectURL(Vid.playable(b));
      v.onerror = () => { if (h.dead) return; UI.toast('المتصفح ما قدر يشغّل هذا الفيديو. حوّله إلى MP4 (H.264).'); reset(); };
      const t = times.get(cfg.id);
      if (t) v.onloadedmetadata = () => { if (t < v.duration - .3) v.currentTime = t; };
      v.onplaying = () => { box.classList.add('ready', 'playing'); box.classList.remove('paused'); peek(); };
      v.onpause = () => { if (h.dead) return; box.classList.remove('playing'); box.classList.add('paused'); times.set(cfg.id, v.currentTime); };
      v.onended = () => { times.delete(cfg.id); };
      const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0 }); seek.setAttribute('aria-label', 'موضع الفيديو');
      v.ontimeupdate = () => { if (!seek.matches(':active')) seek.value = v.duration ? v.currentTime / v.duration * 1000 : 0; };
      seek.oninput = () => { if (isFinite(v.duration)) v.currentTime = seek.value / 1000 * v.duration; peek(); };
      const snd = el('button', { className: 'mute', innerHTML: ICON.snd }); snd.setAttribute('aria-label', 'الصوت');
      snd.onclick = () => { v.muted = !v.muted; snd.innerHTML = v.muted ? ICON.mute : ICON.snd; peek(); };
      const fu = el('button', { innerHTML: ICON.full }); fu.setAttribute('aria-label', 'فيديو بملء الشاشة');
      fu.onclick = () => { if (v.requestFullscreen) { v.controls = true; v.requestFullscreen().catch(() => { v.controls = false; }); } else v.webkitEnterFullscreen?.(); };
      v.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) v.controls = false; });
      box.prepend(v); box.append(el('div', { className: 'bar' }, seek, snd, fu));
      v.src = url; h.loading = false;
      play();
    }
    function play() {
      hot.forEach(o => { if (o !== h && o.v) o.v.pause(); });
      h.v.play().catch(e => { if (!h.dead && e.name === 'NotAllowedError') box.classList.add('paused'); });
    }
    function reset() { h.v?.remove(); h.v = null; box.querySelector('.bar')?.remove(); box.classList.remove('ready', 'playing', 'paused'); if (url) URL.revokeObjectURL(url); url = null; h.loading = false; }
    h.toggle = () => !h.v ? start() : h.v.paused ? play() : h.v.pause();
    h.kill = () => { h.dead = true; clearTimeout(hideT); if (h.v) { const t = h.v.currentTime; if (t && !h.v.ended) times.set(cfg.id, t); h.v.pause(); h.v.onerror = null; h.v.removeAttribute('src'); h.v.load(); } if (url) URL.revokeObjectURL(url); box.remove(); };
    box.onpointermove = e => { if (e.pointerType === 'mouse' && h.v) peek(); };
    box.onkeydown = e => { if (e.target === box && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); h.toggle(); } };
    layer.append(box);
    return h;
  }

  /* ---------- الانتقال لصفحة ---------- */
  async function jump() {
    const N = book.pages.length, cur = (book.visible()[0] || {}).num || 1;
    const inp = el('input', { type: 'number', min: 1, max: Math.max(N, 1), value: cur, inputMode: 'numeric' }); inp.setAttribute('aria-label', 'رقم الصفحة');
    const rng = el('input', { type: 'range', min: 1, max: Math.max(N, 1), value: cur }); rng.setAttribute('aria-label', 'اختيار الصفحة');
    rng.oninput = () => { inp.value = rng.value; }; inp.oninput = () => { rng.value = inp.value; };
    let edge = null;
    const b = (t, v) => el('button', { type: 'button', className: 'btn', textContent: t, onclick: () => { edge = v; $('#dlg').close('ok'); } });
    const body = el('div', { style: 'display:grid;gap:14px' }, ...(N ? [inp, rng] : []), el('div', { className: 'row', style: 'margin:0' }, b('الغلاف الأمامي', 0), b('الغلاف الخلفي', 1e9)));
    const ok = await UI.ask(N ? `انتقل إلى صفحة (من 1 إلى ${N})` : 'انتقل إلى', N ? 'انتقال' : '', { body });
    if (!ok) return;
    const n = edge !== null ? edge : clamp(Math.round(+inp.value) || 1, 1, N);
    leave(() => book.goPage(n));
  }

  /* ---------- التكبير: الملف الأصلي بدقته الكاملة ---------- */
  let zi = 0, zs = null, zurl, zt = 0, lo = 0, hi = 0;
  async function zoom(px) {
    const vis = book.visible(), N = book.pages.length;
    let i = book.pos === 0 ? 0 : book.pos === book.total ? N + 1 : vis.length ? (px !== undefined && vis.length > 1 && book.flipX(px) < stage.clientWidth / 2 ? vis[1] : vis[0]).num : 1;
    if (i === 0 && !book.cover('front') || i === N + 1 && !book.cover('back')) i = N ? 1 : -1;
    if (i < 0) return UI.toast('ما في صفحات لتكبيرها لسّا');
    clearHot(); $('#viewer').hidden = false; book.pause(true);
    await showZoom(i);
  }
  async function showZoom(i) {
    const N = book.pages.length, my = ++zt;
    lo = book.cover('front') ? 0 : 1; hi = book.cover('back') ? N + 1 : N; zi = clamp(i, lo, hi);
    const b = zi === 0 ? (await Covers.get('front')).blob : zi === N + 1 ? (await Covers.get('back')).blob : await Store.blob(book.pages[zi - 1].imageKey);
    if (my !== zt) return;
    const img = $('#vwImg'), u = URL.createObjectURL(b); img.src = u;
    await img.decode().catch(() => {});
    if (zurl) URL.revokeObjectURL(zurl); zurl = u;
    if (my !== zt) return;
    $('#vwNum').textContent = zi === 0 ? 'الغلاف' : zi === N + 1 ? 'الغلاف الخلفي' : `${zi} من ${N}`;
    $('#vwPrev').disabled = zi === lo; $('#vwNext').disabled = zi === hi;
    fit();
  }
  function fit() {
    const b = $('#vwPan'), i = $('#vwImg'), k = Math.min(b.clientWidth / i.naturalWidth, b.clientHeight / i.naturalHeight);
    zs = { k, min: k, x: 0, y: 0 }; apply();
  }
  function apply() {
    const b = $('#vwPan'), i = $('#vwImg'), w = i.naturalWidth * zs.k, h = i.naturalHeight * zs.k, B = [b.clientWidth, b.clientHeight];
    zs.x = w <= B[0] ? (B[0] - w) / 2 : clamp(zs.x, B[0] - w, 0); zs.y = h <= B[1] ? (B[1] - h) / 2 : clamp(zs.y, B[1] - h, 0);
    i.style.transform = `translate(${zs.x}px,${zs.y}px) scale(${zs.k})`;
  }
  function scaleAt(f, cx, cy) {
    const k = clamp(zs.k * f, zs.min, Math.max(zs.min * 6, 2)), q = k / zs.k;
    zs.x = cx - (cx - zs.x) * q; zs.y = cy - (cy - zs.y) * q; zs.k = k; apply();
  }
  (() => {
    const b = $('#vwPan'), P = new Map(); let lastTap = 0;
    b.addEventListener('wheel', e => { e.preventDefault(); scaleAt(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY); }, { passive: false });
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }); };
    b.onpointermove = e => {
      const p = P.get(e.pointerId); if (!p || !zs) return;
      if (P.size === 1) { zs.x += e.clientX - p.x; zs.y += e.clientY - p.y; apply(); }
      else {
        const o = [...P].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        zs.x += (e.clientX - p.x) / 2; zs.y += (e.clientY - p.y) / 2;
        if (d0 > 5) scaleAt(d1 / d0, (e.clientX + o.x) / 2, (e.clientY + o.y) / 2);
      }
      p.x = e.clientX; p.y = e.clientY;
    };
    b.onpointerup = b.onpointercancel = e => {
      const p = P.get(e.pointerId); P.delete(e.pointerId);
      if (!p || P.size || Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) return;
      const t = performance.now();
      if (t - lastTap < 320) { zs.k > zs.min * 1.05 ? fit() : scaleAt(2.6, e.clientX, e.clientY); lastTap = 0; } else lastTap = t;
    };
    $('#vwPrev').onclick = () => showZoom(zi - 1); $('#vwNext').onclick = () => showZoom(zi + 1);
    $('#vwClose').onclick = closeZoom;
    addEventListener('resize', () => { if (!$('#viewer').hidden && zs) fit(); });
    addEventListener('keydown', e => { if ($('#viewer').hidden) return; if (e.key === 'Escape') closeZoom(); if (e.key === 'ArrowLeft' && !$('#vwNext').disabled) showZoom(zi + 1); if (e.key === 'ArrowRight' && !$('#vwPrev').disabled) showZoom(zi - 1); });
  })();
  function closeZoom() {
    zt++; $('#viewer').hidden = true; $('#vwImg').removeAttribute('src'); if (zurl) URL.revokeObjectURL(zurl); zurl = null;
    book.restSent = false; book.pause(false);
  }

  async function show(on) {
    $('#reader').hidden = !on; if (!book) return;
    if (on) { book.pause(false); size(); await refresh(); book.restSent = false; book.wake(); }
    else { clearHot(); book.pause(true); }
  }
  return { init, show, get book() { return book; }, get hot() { return hot; } };
})();
