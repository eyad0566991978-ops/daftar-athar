/* لوحة إدارة الصفحات، منفصلة عن القراءة */
'use strict';
const Manage = (() => {
  let urls = new Map(), frontC, pending = 0;

  /* كل تعديل يمرّ من هنا: ينحفظ فعلاً أو تظهر رسالة خطأ واضحة */
  async function run(fn, msg) {
    pending++; state('عم يحفظ…'); if (msg) UI.busy(msg);
    try { const r = await fn(); state('كل التغييرات محفوظة'); return r; }
    catch (e) { console.error(e); state('آخر تغيير ما انحفظ'); UI.toast(UI.why(e), '', null, 6000); return null; }
    finally { pending--; if (msg) UI.busy(null); }
  }
  const state = t => { $('#mstate').textContent = t; };

  function init() {
    $('#addPages').onclick = () => add(null, 0);
    $('#toBook').onclick = async () => { while (pending) await new Promise(r => setTimeout(r, 50)); await Store.load(); location.hash = ''; };
    $('#setRatio').onchange = e => run(() => Store.mutate(b => { b.settings.ratio = e.target.value; }));
    $('#setDir').onchange = e => run(() => Store.mutate(b => { b.settings.dir = e.target.value; }));
    $('#setPaper').onchange = e => run(() => Store.mutate(b => { b.settings.paper = e.target.value; }));
    $('#exp').onclick = exportAll; $('#imp').onclick = importAll;
    Store.onChange(() => { if (!$('#manage').hidden) render(); });
    dragging();
  }
  async function show() { state(''); await render(); }

  const bookRatio = () => { const r = Store.book.settings.ratio, p = Store.list[0]; return r === 'cover' || (r === 'first' && !p) ? frontC.w / frontC.h : r === 'first' ? p.w / p.h : +r; };
  async function url(key) {
    if (!urls.has(key)) { const b = await Store.blob(key); if (!b) return ''; if (!urls.has(key)) urls.set(key, URL.createObjectURL(b)); }
    return urls.get(key);
  }
  async function render() {
    frontC = await Covers.get('front'); const back = await Covers.get('back');
    const list = Store.list, R = bookRatio(), s = Store.book.settings;
    $('#setRatio').value = s.ratio; $('#setPaper').value = s.paper; $('#setDir').value = s.dir;
    const h = 2400, w = Math.round(h * R);
    $('#sizeTip').textContent = `المقاس الأنسب لتصاميمك: ${w} × ${h} بكسل. أي مقاس ثاني بينعرض كامل بدون قص.`;
    const used = new Set(list.map(p => p.thumbKey));
    for (const [k, u] of urls) if (!used.has(k)) { URL.revokeObjectURL(u); urls.delete(k); }
    const cards = await Promise.all(list.map(async (p, i) => {
      const off = Math.abs(p.w / p.h / R - 1) > .015;
      const img = el('img', { src: await url(p.thumbKey), alt: `صفحة ${i + 1}`, draggable: false, loading: 'lazy' });
      const shot = el('div', { className: 'shot', title: 'اسحب لتغيير الترتيب' }, img);
      const r = Img.contain(p.w, p.h, R, 1);
      for (const v of p.media) {
        const b = el('span', { className: 'reg' });
        b.style.cssText = `left:${(r.x + v.x * r.w) / R * 100}%;top:${(r.y + v.y * r.h) * 100}%;width:${v.w * r.w / R * 100}%;height:${v.h * r.h * 100}%;transform:rotate(${v.rot || 0}deg)`;
        shot.append(b);
      }
      const b = (t, f, st) => el('button', { textContent: t, onclick: f, style: st || '' });
      const c = el('article', { className: 'pg' }, shot,
        el('div', { className: 'cap' }, el('button', { className: 'num', textContent: i + 1, title: 'نقل إلى رقم آخر', onclick: () => moveTo(p.id, i) }), el('small', { textContent: off ? 'مقاسها مختلف' : `${p.w}×${p.h}` })),
        el('div', { className: 'acts' },
          b(p.media.length ? `صور وفيديو (${p.media.length})` : 'إضافة صورة أو فيديو', () => Editor.open(p.id), 'grid-column:1/-1'),
          b('إضافة قبلها', () => add(p.id, 0)), b('إضافة بعدها', () => add(p.id, 1)),
          b('استبدال', () => replace(p.id)), b('حذف', () => remove(p.id, i))));
      c.dataset.id = p.id; return c;
    }));
    const g = $('#grid'); g.style.setProperty('--r', R);
    g.replaceChildren(...(cards.length ? cards : [el('div', { className: 'none', textContent: 'ما في صفحات لسّا. اختر صور الصفحات اللي صمّمتها، وكل صورة بتصير صفحة بالدفتر.' })]));
    renderCovers(frontC, back); usage();
  }
  let cu = [];
  function renderCovers(front, back) {
    cu.forEach(URL.revokeObjectURL); cu = [];
    $('#covers').replaceChildren(...[['front', 'الأمامي', front], ['back', 'الخلفي', back]].map(([side, name, c]) => {
      let shot;
      if (c.blob) { const u = URL.createObjectURL(c.blob); cu.push(u); shot = el('img', { src: u, alt: 'الغلاف ' + name }); }
      else shot = el('div', { className: 'nocover', textContent: 'ما انرفع لسّا' });
      const f = el('figure', {}, shot, el('figcaption', { textContent: `الغلاف ${name}` }),
        el('button', { className: 'btn', textContent: c.blob ? 'استبدال' : 'رفع الغلاف', onclick: () => setCover(side) }));
      if (c.blob) f.append(el('button', { className: 'btn', textContent: 'إزالة', onclick: async () => {
        if (await UI.ask(`بدك تشيل صورة الغلاف ${name}؟`, 'إزالة')) { await run(() => Store.mutate(b => { b.covers[side] = null; })); Store.collect().catch(() => {}); }
      } }));
      return f;
    }));
  }
  async function usage() {
    try { const { usage: u, quota: q } = await navigator.storage.estimate(); const keep = await navigator.storage.persisted?.();
      $('#usage').textContent = `المستخدم على هذا الجهاز: ${(u / 1048576).toFixed(0)} م.ب، والمتاح تقريباً ${((q - u) / 1073741824).toFixed(1)} غ.ب.` + (keep ? '' : ' احتفظ بنسخة احتياطية، لأن مسح بيانات المتصفح بيمسح الدفتر.'); } catch { /* غير مدعوم */ }
  }

  async function readImage(f) {
    const d = await Img.size(f).catch(() => null);
    if (!d || !d.w || !d.h) throw new Error('BADIMG');
    return { ...d, thumb: await Img.thumb(f, d) };
  }
  /* anchor: الصفحة اللي بدنا نضيف قبلها (0) أو بعدها (1)، وبدونها بآخر الدفتر */
  async function add(anchor, after) {
    const files = await UI.pick('image/*', true); if (!files.length) return;
    await addFiles(files, anchor, after);
  }
  async function addFiles(files, anchor, after) {
    files = [...files].sort((a, b) => a.name.localeCompare(b.name, 'ar', { numeric: true }));
    navigator.storage?.persist?.().catch(() => {});
    const bad = []; let done = 0;
    await run(async () => {
      for (const f of files) {
        UI.busy(`إضافة الصفحات: ${done + bad.length + 1} من ${files.length}`, (done + bad.length) / files.length);
        let i; try { i = await readImage(f); } catch { bad.push(f.name); continue; }
        const p = { id: uid(), imageKey: uid(), thumbKey: uid(), w: i.w, h: i.h, name: f.name, rev: 0, media: [], created: Date.now() };
        await Store.mutate(b => {
          const at = anchor ? b.order.indexOf(anchor) : -1;
          b.order.splice(at < 0 ? b.order.length : at + after, 0, p.id);
        }, { blobs: { [p.imageKey]: Store.rec(f), [p.thumbKey]: Store.rec(i.thumb) }, put: [p] });
        anchor = anchor && p.id; after = 1; done++;
      }
    }, 'إضافة الصفحات');
    if (bad.length) UI.toast(`${bad.length} ملف ما انفتح كصورة: ${bad.slice(0, 2).join('، ')}. استعمل PNG أو JPG أو WebP.`, '', null, 7000);
    else if (done) UI.toast(done === 1 ? 'انضافت الصفحة' : `انضافت ${done} صفحات`);
  }
  async function replace(id) {
    const [f] = await UI.pick('image/*'); if (f) await replaceWith(id, f);
  }
  async function replaceWith(id, f) {
    let i; try { i = await readImage(f); } catch { return UI.toast('الملف ما انفتح كصورة. استعمل PNG أو JPG أو WebP.'); }
    const p = { ...Store.page(id), imageKey: uid(), thumbKey: uid(), w: i.w, h: i.h, name: f.name }; p.rev++;
    await run(() => Store.mutate(() => {}, { blobs: { [p.imageKey]: Store.rec(f), [p.thumbKey]: Store.rec(i.thumb) }, put: [p] }), 'استبدال الصفحة');
    Store.collect().catch(() => {});
  }
  async function remove(id, i) {
    const p = Store.page(id);
    if (!await UI.ask(`بدك تحذف صفحة ${i + 1}${p.media.length ? ' مع الصور والفيديوهات اللي فيها' : ''}؟`, 'حذف')) return;
    await run(() => Store.mutate(b => { b.order = b.order.filter(x => x !== id); }));
    UI.toast('انحذفت الصفحة', 'تراجع', () => {
      if (!Store.page(id)) return UI.toast('ما عاد في مجال للتراجع');
      run(() => Store.mutate(b => { if (!b.order.includes(id)) b.order.splice(Math.min(i, b.order.length), 0, id); }));
    }, 8000);
  }
  async function moveTo(id, i) {
    const N = Store.list.length, inp = el('input', { type: 'number', min: 1, max: N, value: i + 1 }); inp.setAttribute('aria-label', 'الرقم الجديد');
    if (!await UI.ask(`انقل صفحة ${i + 1} لتصير رقم (من 1 إلى ${N})`, 'نقل', { body: inp })) return;
    const to = clamp(Math.round(+inp.value) || 1, 1, N) - 1;
    if (to !== i) run(() => Store.mutate(b => { b.order = b.order.filter(x => x !== id); b.order.splice(to, 0, id); }));
  }
  async function setCover(side) { const [f] = await UI.pick('image/*'); if (f) await coverWith(side, f); }
  async function coverWith(side, f) {
    const d = await Img.size(f).catch(() => null); if (!d || !d.w) return UI.toast('الملف ما انفتح كصورة. استعمل PNG أو JPG أو WebP.');
    const k = uid(); await run(() => Store.mutate(b => { b.covers[side] = k; }, { blobs: { [k]: Store.rec(f) } })); Store.collect().catch(() => {});
  }

  /* ---------- السحب لتغيير الترتيب (باللمس: ضغطة مطوّلة ثم سحب) ---------- */
  function dragging() {
    const g = $('#grid'); let d = null;
    const lift = () => {
      d.on = true; d.card.classList.add('lift'); navigator.vibrate?.(15);
      d.ghost = el('div', { className: 'ghost' }, d.card.querySelector('img').cloneNode()); document.body.append(d.ghost); g.setPointerCapture(d.id); place(); scroll();
    };
    const place = () => {
      d.ghost.style.left = d.x + 'px'; d.ghost.style.top = d.y + 'px';
      let best = null, bd = 1e9;
      for (const c of g.querySelectorAll('.pg')) {
        c.classList.remove('before', 'after'); const r = c.getBoundingClientRect();
        const dx = d.x - (r.left + r.width / 2), dy = Math.max(r.top - d.y, d.y - r.bottom, 0), q = Math.abs(dx) + dy * 6;
        if (q < bd) { bd = q; best = { c, after: dx < 0 }; }
      }
      d.to = best && best.c !== d.card ? best : null;
      if (d.to) d.to.c.classList.add(d.to.after ? 'after' : 'before');
    };
    const scroll = () => {
      if (!d || !d.on) return;
      const m = $('#manage'), e = 90, v = d.y < e + 50 ? -(e + 50 - d.y) : d.y > innerHeight - e ? d.y - innerHeight + e : 0;
      if (v) { m.scrollTop += v * .18; place(); } requestAnimationFrame(scroll);
    };
    const end = ok => {
      if (!d) return; const q = d; d = null; clearTimeout(q.timer);
      if (!q.on) return;
      q.ghost.remove(); g.querySelectorAll('.pg').forEach(c => c.classList.remove('lift', 'before', 'after'));
      if (!ok || !q.to) return;
      const id = q.card.dataset.id, ref = q.to.c.dataset.id, after = q.to.after;
      run(() => Store.mutate(b => { b.order = b.order.filter(x => x !== id); b.order.splice(b.order.indexOf(ref) + (after ? 1 : 0), 0, id); }));
    };
    g.addEventListener('pointerdown', e => {
      const s = e.target.closest('.shot'); if (!s || e.button || d) return;
      d = { id: e.pointerId, card: s.closest('.pg'), x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, mouse: e.pointerType === 'mouse' };
      if (!d.mouse) d.timer = setTimeout(() => d && lift(), 380);
    });
    g.addEventListener('pointermove', e => {
      if (!d || d.id !== e.pointerId) return; d.x = e.clientX; d.y = e.clientY;
      if (d.on) return place();
      if (Math.hypot(d.x - d.sx, d.y - d.sy) > 7) d.mouse ? lift() : end(false);
    });
    g.addEventListener('pointerup', () => end(true)); g.addEventListener('pointercancel', () => end(false));
    g.addEventListener('touchmove', e => { if (d && d.on) e.preventDefault(); }, { passive: false });
    g.addEventListener('contextmenu', e => { if (e.target.closest('.shot')) e.preventDefault(); });
  }

  /* ---------- النسخة الاحتياطية ---------- */
  async function exportAll() {
    UI.busy('تجهيز النسخة الاحتياطية');
    try {
      const b = await Store.exportFile(), d = new Date(), name = `daftar-athar-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.athar`;
      const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const f = new File([b], name, { type: 'application/octet-stream' });
      if (ios && navigator.canShare?.({ files: [f] })) {
        UI.busy(null);
        await navigator.share({ files: [f] }).catch(async e => {
          if (e.name !== 'NotAllowedError') throw e;        // انتهت مهلة اللمسة أثناء التجهيز، فنطلب لمسة جديدة
          if (await UI.ask('النسخة جاهزة.', 'حفظ أو مشاركة')) await navigator.share({ files: [f] });
        });
        return;
      }
      const u = URL.createObjectURL(b), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 600000);
      UI.toast(`بدأ تنزيل النسخة (${(b.size / 1048576).toFixed(1)} م.ب). احفظها بمكان آمن.`);
    } catch (e) { if (e.name !== 'AbortError') { console.error(e); UI.toast('ما زبط التصدير: ' + e.message); } }
    finally { UI.busy(null); }
  }
  async function importAll() { const [f] = await UI.pick(''); if (f) await importFile(f); }
  async function importFile(f) {
    let b; try { b = await Store.readBackup(f); } catch (e) { return UI.toast(e.message, '', null, 6000); }
    const n = b.head.pages.length, now = Store.list.length;
    if (!await UI.ask(`النسخة فيها ${n} صفحة بتاريخ ${b.head.date.slice(0, 10)}.` + (now ? ` استرجاعها بيمسح الدفتر الحالي (${now} صفحة) وبيحط النسخة مكانه.` : ''), 'استرجاع')) return;
    UI.busy('استرجاع النسخة', 0);
    const ok = await run(async () => { await Store.restore(b, v => UI.busy('استرجاع النسخة', v)); return true; });
    UI.busy(null); if (ok) UI.toast('رجع الدفتر كامل');
  }
  return { init, show, run, addFiles, replaceWith, coverWith, importFile };
})();
