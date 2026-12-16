/* محرّر الوسائط: أنت تحدّد مكان الصورة أو الفيديو ومقاسه وميلانه داخل الصفحة */
'use strict';
const Editor = (() => {
  let E = null;
  const page = $('#edPage'), boxes = $('#edBoxes'), HX = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] };
  new ResizeObserver(() => E && layout()).observe($('#edStage'));

  async function open(id) {
    const p = Store.page(id); if (!p) return;
    const num = Store.book.order.indexOf(id) + 1;
    E = { p, items: p.media.map(v => ({ ...v })), sel: 0, lock: true, dirty: false, urls: [] };
    const my = E, b = await Store.blob(p.imageKey); if (E !== my) return;
    $('#edTitle').textContent = `صور وفيديو صفحة ${num}`;
    $('#edImg').src = link(b);
    for (const v of E.items) { const pb = await Store.blob(v.type === 'image' ? v.mediaKey : v.posterKey); if (E !== my) return; if (pb) v._url = link(pb); }
    $('#editor').hidden = false; layout(); draw(); side();
  }
  const link = b => { const u = URL.createObjectURL(b); E.urls.push(u); return u; };
  function layout() {
    const s = $('#edStage'), m = 26, r = Img.contain(E.p.w, E.p.h, Math.max(40, s.clientWidth - 2 * m), Math.max(40, s.clientHeight - 2 * m));
    E.W = r.w; E.H = r.h; page.style.cssText = `left:${r.x + m}px;top:${r.y + m}px;width:${r.w}px;height:${r.h}px`; draw();
  }
  function close() {
    if (!E) return; E.urls.forEach(u => URL.revokeObjectURL(u)); E.pv?.close(); E = null;
    $('#editor').hidden = true; $('#edImg').removeAttribute('src'); boxes.replaceChildren(); $('#edSide').replaceChildren();
  }
  $('#edCancel').onclick = async () => { if (!E.dirty || await UI.ask('التغييرات ما انحفظت. بدك تطلع بدون حفظ؟', 'طلوع بدون حفظ', { cancel: 'كمّل التعديل' })) close(); };
  $('#edSave').onclick = save;
  async function save() {
    const blobs = {}, media = E.items.map(v => {
      const o = { ...v };
      if (o._media) { o.mediaKey = uid(); blobs[o.mediaKey] = Store.rec(o._media, o.name); }
      if (o._poster) { o.posterKey = uid(); blobs[o.posterKey] = Store.rec(o._poster); }
      for (const k in o) if (k[0] === '_') delete o[k];
      return o;
    });
    const now = Store.page(E.p.id); if (!now) return UI.toast('الصفحة انحذفت');
    const ok = await Manage.run(async () => { await Store.mutate(() => {}, { blobs, put: [{ ...now, media, rev: (now.rev || 0) + 1 }] }); return true; }, 'حفظ الصفحة');
    if (ok) { close(); Store.collect().catch(() => {}); UI.toast('انحفظ كل شي بمكانه'); }
  }

  const FAIL = 'المتصفح ما قدر يفتح هذا الفيديو. حوّله إلى MP4 (H.264) وجرّب مرة ثانية.';
  const ACCEPT = { image: 'image/*', video: 'video/*,.mp4,.m4v,.mov,.webm,.ogv' };
  const WORD = { image: 'الصورة', video: 'الفيديو' };
  async function add(type) { const [f] = await UI.pick(ACCEPT[type]); if (f && E) await addFile(f, type); }
  async function addFile(f, type) {
    const my = E, i = await load(f, type); if (!i || E !== my) return;
    const boxW = .6, h = boxW * E.p.w / (i.w / i.h) / E.p.h, k = Math.min(1, .6 / h), w = boxW * k, H = h * k;
    const item = { id: uid(), type, name: f.name, vw: i.w, vh: i.h, x: (1 - w) / 2, y: (1 - H) / 2, w, h: H, rot: 0, radius: 0, fit: 'contain', _media: f, _url: i.view && link(i.view) };
    if (type === 'video') Object.assign(item, { icon: true, loop: false, _poster: i.view });
    E.items.push(item); E.sel = E.items.length - 1; E.dirty = true; draw(); side();
  }
  /* يرجّع المقاس الأصلي، وصورة العرض (الصورة نفسها، أو لقطة من الفيديو) */
  async function load(f, type) {
    UI.busy('تجهيز ' + WORD[type]);
    try {
      if (type === 'image') { const d = await Img.size(f); if (!d.w) throw new Error('image'); return { ...d, view: f }; }
      const o = await Vid.open(f), view = await Vid.frame(o, Math.min(1, o.dur / 4)).catch(() => null), r = { w: o.w, h: o.h, view };
      o.close(); return r;
    } catch { UI.toast(type === 'image' ? 'الملف ما انفتح كصورة. استعمل PNG أو JPG أو WebP.' : FAIL, '', null, 7000); return null; }
    finally { UI.busy(null); }
  }
  async function swap(v, f) {
    const my = E, i = await load(f, v.type); if (!i || E !== my) return;
    Object.assign(v, { name: f.name, vw: i.w, vh: i.h, _media: f, _url: i.view && link(i.view) });
    if (v.type === 'video') Object.assign(v, { _poster: i.view, posterKey: null });
    E.dirty = true; draw(); side();
  }
  function style(b, v) {
    b.style.cssText = `left:${v.x * 100}%;top:${v.y * 100}%;width:${v.w * 100}%;height:${v.h * 100}%;transform:rotate(${v.rot}deg)`;
    b.firstChild.style.borderRadius = v.radius / 100 * Math.min(v.w * E.W, v.h * E.H) + 'px';
  }
  function draw() {
    boxes.replaceChildren(...E.items.map((v, i) => {
      const inn = el('div', { className: 'in' }); if (v._url) { const m = el('img', { src: v._url, alt: '' }); m.style.objectFit = v.fit; inn.append(m); }
      const b = el('div', { className: 'bx' + (i === E.sel ? ' sel' : '') }, inn); b.dataset.i = i;
      const at = (n, x, y, c) => { const h = el('i', { className: n }); h.dataset.h = n; h.style.cssText = `left:${x};top:${y};cursor:${c}`; b.append(h); };
      for (const n in HX) at(n, (HX[n][0] + 1) * 50 + '%', (HX[n][1] + 1) * 50 + '%', n + '-resize');
      at('rot', '50%', '-30px', 'grab'); style(b, v); return b;
    }));
  }
  page.addEventListener('pointerdown', e => {
    const b = e.target.closest('.bx'); if (!b || e.button) return; e.preventDefault();
    const i = +b.dataset.i; if (i !== E.sel) { E.sel = i; boxes.querySelectorAll('.bx').forEach((x, j) => x.classList.toggle('sel', j === i)); side(); }
    const v = E.items[i], h = e.target.dataset.h, W = E.W, H = E.H, s = { x: e.clientX, y: e.clientY, w: v.w * W, h: v.h * H, cx: (v.x + v.w / 2) * W, cy: (v.y + v.h / 2) * H, rot: v.rot };
    const a = s.rot * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), pr = page.getBoundingClientRect(), ar = s.w / s.h;
    page.setPointerCapture(e.pointerId);
    const mv = q => {
      if (q.pointerId !== e.pointerId || !E) return;
      const dx = q.clientX - s.x, dy = q.clientY - s.y; let { w, h: hh, cx, cy } = s;
      if (h === 'rot') {
        let r = Math.atan2(q.clientY - pr.top - s.cy, q.clientX - pr.left - s.cx) * 180 / Math.PI + 90; r = ((r + 180) % 360 + 360) % 360 - 180;
        for (const t of [0, 90, -90, 180, -180]) if (Math.abs(r - t) < 1.5) r = t; v.rot = +r.toFixed(1);
      } else if (h) {
        const [hx, hy] = HX[h], lx = dx * co + dy * si, ly = -dx * si + dy * co;
        w = Math.max(16, s.w + hx * lx); hh = Math.max(16, s.h + hy * ly);
        if (E.lock) { if (hx && hy) { const k = Math.max(w / s.w, hh / s.h); w = s.w * k; hh = s.h * k; } else if (hx) hh = w / ar; else w = hh * ar; }
        const ox = (w - s.w) / 2 * hx, oy = (hh - s.h) / 2 * hy; cx += ox * co - oy * si; cy += ox * si + oy * co;
      } else { cx = clamp(cx + dx, 0, W); cy = clamp(cy + dy, 0, H); }
      Object.assign(v, { w: w / W, h: hh / H, x: (cx - w / 2) / W, y: (cy - hh / 2) / H }); E.dirty = true; style(boxes.children[i], v); sync();
    };
    const up = () => { page.removeEventListener('pointermove', mv); page.removeEventListener('pointerup', up); page.removeEventListener('pointercancel', up); };
    page.addEventListener('pointermove', mv); page.addEventListener('pointerup', up); page.addEventListener('pointercancel', up);
  });
  addEventListener('keydown', e => {
    if (!E || $('#editor').hidden || e.target.matches('input,select,button')) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], v = E.items[E.sel]; if (!d || !v) return;
    e.preventDefault(); const k = e.shiftKey ? 10 : 1; v.x += d[0] * k / E.W; v.y += d[1] * k / E.H; E.dirty = true; style(boxes.children[E.sel], v); sync();
  });

  let fields = {};
  const sync = () => { const v = E.items[E.sel]; for (const k in fields) if (document.activeElement !== fields[k]) fields[k].value = +(['rot', 'radius'].includes(k) ? v[k] : v[k] * 100).toFixed(2); };
  async function side() {
    const S = $('#edSide'), v = E.items[E.sel], my = E; E.pv?.close(); E.pv = null; fields = {};
    const btn = (t, f, c = 'btn') => el('button', { className: c, textContent: t, onclick: f });
    const tabs = el('div', { className: 'tabs' }, ...E.items.map((x, i) => btn(`${x.type === 'image' ? 'صورة' : 'فيديو'} ${i + 1}`, () => { E.sel = i; draw(); side(); }, i === E.sel ? 'on' : '')));
    const adds = el('div', { className: 'adds' }, btn('إضافة صورة', () => add('image')), btn('إضافة فيديو', () => add('video')));
    if (!v) return S.replaceChildren(el('p', { textContent: 'اختر صورة أو فيديو، وبعدها حرّك الإطار وكبّره وميّله لحد ما يركب بالمكان اللي صمّمته.' }), adds);
    const video = v.type === 'video', word = WORD[v.type];
    const num = (k, t, f = 100) => { const i = fields[k] = el('input', { type: 'number', step: .1 });
      i.oninput = () => { if (i.value === '' || !isFinite(+i.value)) return; let n = +i.value / f; if (k === 'w' || k === 'h') n = Math.max(.01, n); if (k === 'radius') n = clamp(n, 0, 50); v[k] = n; E.dirty = true; style(boxes.children[E.sel], v); }; return el('label', {}, t, i); };
    const ck = (t, get, set) => { const i = el('input', { type: 'checkbox', checked: get }); i.onchange = () => set(i.checked); return el('label', { className: 'ck' }, i, t); };
    const fit = el('select', {}, ...[['contain', 'كامل بدون قص'], ['cover', 'يملأ الإطار (ممكن ينقص من أطرافه)']].map(([a, t]) => el('option', { value: a, textContent: t }))); fit.value = v.fit;
    fit.onchange = () => { v.fit = fit.value; E.dirty = true; draw(); };
    const pv = el('div'), range = el('input', { type: 'range', min: 0, max: 1000, value: 0, disabled: true });
    S.replaceChildren(adds, tabs, el('small', { textContent: v.name || '', style: 'overflow-wrap:anywhere' }),
      ck('حافظ على نسبة الإطار عند التكبير', E.lock, x => { E.lock = x; }),
      el('div', { className: 'nums' }, num('x', 'من اليسار ٪'), num('y', 'من فوق ٪'), num('w', 'العرض ٪'), num('h', 'الارتفاع ٪'), num('rot', 'الميلان °', 1), num('radius', 'تدوير الزوايا', 1)),
      btn('طابق الإطار مع نسبة ' + word, () => { v.h = v.w * E.p.w / (v.vw / v.vh) / E.p.h; E.dirty = true; style(boxes.children[E.sel], v); sync(); }),
      el('label', {}, word + ' داخل الإطار', fit),
      ...(video ? [
      ck('إظهار علامة التشغيل على المعاينة', v.icon !== false, x => { v.icon = x; E.dirty = true; }),
      ck('إعادة الفيديو تلقائياً', !!v.loop, x => { v.loop = x; E.dirty = true; }),
      el('label', {}, 'صورة المعاينة: اختر اللقطة', pv, range),
      btn('صورة معاينة من جهازي', async () => { const [f] = await UI.pick('image/*'); if (!f || E !== my) return; if (!await Img.size(f).then(d => d.w).catch(() => 0)) return UI.toast('الملف ما انفتح كصورة'); v._poster = f; v._url = link(f); E.dirty = true; draw(); })] : []),
      btn('استبدال ' + word, async () => { const [f] = await UI.pick(ACCEPT[v.type]); if (f && E === my) swap(v, f); }),
      btn('حذف ' + word + ' من الصفحة', async () => { if (await UI.ask(`بدك تحذف ${word} من هاي الصفحة؟`, 'حذف') && E === my) { E.items.splice(E.sel, 1); E.sel = 0; E.dirty = true; draw(); side(); } }));
    sync(); if (!video) return;
    const b = v._media || await Store.blob(v.mediaKey); if (E !== my || E.items[E.sel] !== v || !b) return;
    const o = await Vid.open(b).catch(() => null); if (!o) return; if (E !== my || E.items[E.sel] !== v || !pv.isConnected) return o.close();
    E.pv = o; o.el.className = 'pv'; pv.append(o.el); range.disabled = !o.dur;
    range.oninput = () => { o.el.currentTime = range.value / 1000 * Math.max(0, o.dur - .05); };
    range.onchange = async () => { const f = await Vid.frame(o, range.value / 1000 * Math.max(0, o.dur - .05)).catch(() => null); if (!f || E !== my) return; v._poster = f; v._url = link(f); E.dirty = true; draw(); };
  }
  return { open, close, addFile, get state() { return E; } };
})();
