/* التخزين المحلي: كل الصفحات والفيديوهات داخل هذا الجهاز فقط (IndexedDB). لا يوجد أي رفع لأي خادم. */
'use strict';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isQuota = e => !!e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));

const Store = (() => {
  const DB = 'daftar-athar', STORES = ['kv', 'pages', 'blobs'];
  const fresh = () => ({
    order: [],
    covers: { front: null, back: null },            // null = لم يُرفع غلاف بعد
    settings: { ratio: 'cover', paper: '#f3ead6', dir: 'ar' }
  });
  let db, book = fresh(), pages = new Map();
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('daftar-athar') : null;
  const listeners = new Set();
  if (chan) chan.onmessage = async () => { await load(); emit(); };
  const emit = () => listeners.forEach(f => f());

  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('kv');
        r.result.createObjectStore('pages', { keyPath: 'id' });
        r.result.createObjectStore('blobs');
      };
      r.onsuccess = () => { db = r.result; db.onversionchange = () => db.close(); res(); };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('blocked'));
    });
  }
  /* معاملة واحدة على كل المخازن: إمّا ينحفظ كل شيء أو لا شيء */
  function tx(mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(STORES, mode), out = {};
      const s = { kv: t.objectStore('kv'), pages: t.objectStore('pages'), blobs: t.objectStore('blobs') };
      t.oncomplete = () => res(out.value);
      t.onabort = () => rej(out.err || t.error || new Error('abort'));
      try { fn(s, out, t); } catch (e) { out.err = e; try { t.abort(); } catch { rej(e); } }
    });
  }
  const normal = b => {
    const f = fresh();
    return b ? { order: b.order || [], covers: { ...f.covers, ...b.covers }, settings: { ...f.settings, ...b.settings } } : f;
  };
  async function load() {
    const r = await tx('readonly', (s, out) => {
      out.value = {};
      s.kv.get('book').onsuccess = e => { out.value.book = e.target.result; };
      s.pages.getAll().onsuccess = e => { out.value.pages = e.target.result; };
    });
    book = normal(r.book);
    pages = new Map(r.pages.map(p => [p.id, p]));
    book.order = book.order.filter(id => pages.has(id));
  }
  /* يقرأ الحالة المحفوظة ويعدّلها ويكتبها في معاملة واحدة */
  async function mutate(fn, { blobs = {}, put = [] } = {}) {
    await tx('readwrite', (s, out, t) => {
      for (const k in blobs) s.blobs.put(blobs[k], k);
      for (const p of put) s.pages.put(p);
      s.kv.get('book').onsuccess = e => {
        try { const b = normal(e.target.result); fn(b); s.kv.put(b, 'book'); }
        catch (err) { out.err = err; t.abort(); }
      };
    });
    await load();
    if (chan) chan.postMessage(1);
    emit();
  }
  const blob = async key => {
    if (!key) return null;
    const r = await tx('readonly', (s, out) => { s.blobs.get(key).onsuccess = e => { out.value = e.target.result; }; });
    return r ? r.blob : null;
  };
  const rec = (b, name) => ({ blob: b, type: b.type, name: name || b.name || '' });
  const pageKeys = p => [p.imageKey, p.thumbKey, ...p.media.flatMap(v => [v.mediaKey, v.posterKey])].filter(Boolean);

  /* حذف الملفات اللي ما عاد إلها صفحة (بعد الحذف أو الاستبدال) */
  /* القفل يمنع تنظيف ملفات نافذة ثانية وهي في منتصف استرجاع نسخة */
  const locked = (opt, fn) => navigator.locks ? navigator.locks.request('daftar-athar', opt, l => l ? fn() : undefined) : fn();
  const collect = () => locked({ ifAvailable: true }, sweep);
  const restore = (b, p) => locked({}, () => doRestore(b, p));
  function sweep() {
    return tx('readwrite', s => {
      s.kv.get('book').onsuccess = e => {
        const b = normal(e.target.result), keep = new Set(b.order), keys = new Set(Object.values(b.covers).filter(Boolean));
        s.pages.getAll().onsuccess = e2 => {
          for (const p of e2.target.result) keep.has(p.id) ? pageKeys(p).forEach(k => keys.add(k)) : s.pages.delete(p.id);
          s.blobs.getAllKeys().onsuccess = e3 => { for (const k of e3.target.result) if (!keys.has(k)) s.blobs.delete(k); };
        };
      };
    });
  }

  /* ---------- النسخة الاحتياطية: ملف واحد فيه كل شيء بجودته الأصلية ---------- */
  const MAGIC = 'DFATHR';
  async function exportFile() {
    await load();
    const list = book.order.map(id => pages.get(id));
    const keys = [...new Set([...Object.values(book.covers).filter(Boolean), ...list.flatMap(pageKeys)])];
    const entries = [], parts = [];
    let off = 0;
    for (const k of keys) {
      const r = await tx('readonly', (s, out) => { s.blobs.get(k).onsuccess = e => { out.value = e.target.result; }; });
      if (!r) throw new Error('ملف ناقص داخل الدفتر');
      entries.push({ k, type: r.type, name: r.name, off, size: r.blob.size });
      parts.push(r.blob); off += r.blob.size;
    }
    const head = new TextEncoder().encode(JSON.stringify({ app: 'daftar-athar', v: 1, date: new Date().toISOString(), book, pages: list, blobs: entries, total: off }));
    return new Blob([MAGIC, String(head.length).padStart(12, '0'), head, ...parts], { type: 'application/octet-stream' });
  }
  async function readBackup(file) {
    const bad = () => new Error('هذا الملف مش نسخة احتياطية من الدفتر');
    if (file.size < 18 || await file.slice(0, 6).text() !== MAGIC) throw bad();
    const len = parseInt(await file.slice(6, 18).text(), 10);
    if (!(len > 0) || len > file.size) throw bad();
    let h; try { h = JSON.parse(await file.slice(18, 18 + len).text()); } catch { throw bad(); }
    if (h.app !== 'daftar-athar' || !Array.isArray(h.pages) || !Array.isArray(h.blobs)) throw bad();
    if (18 + len + h.total !== file.size) throw new Error('الملف ناقص أو ما اكتمل نسخه');
    return { head: h, base: 18 + len, file };
  }
  async function doRestore({ head, base, file }, progress = () => {}) {
    const map = {}, written = [];
    try {
      let i = 0;
      for (const b of head.blobs) {
        const part = file.slice(base + b.off, base + b.off + b.size, b.type);
        // الملفات الصغيرة تُنسخ للذاكرة، والكبيرة تمرّ مباشرة حتى لا يمتلئ الجهاز
        const data = b.size < 64e6 ? new Blob([await part.arrayBuffer()], { type: b.type }) : part;
        const k = uid(); map[b.k] = k;
        await tx('readwrite', s => { s.blobs.put({ blob: data, type: b.type, name: b.name }, k); });
        written.push(k); progress(++i / head.blobs.length);
      }
      const ids = {};
      const list = head.pages.map(p => ({
        ...p, id: (ids[p.id] = uid()), imageKey: map[p.imageKey], thumbKey: map[p.thumbKey],
        media: (p.media || []).map(v => ({ ...v, mediaKey: map[v.mediaKey], posterKey: map[v.posterKey] || null }))
      }));
      if (list.some(p => !p.imageKey || p.media.some(v => !v.mediaKey))) throw new Error('النسخة فيها ملف ناقص');
      const nb = normal(head.book);
      nb.order = nb.order.map(id => ids[id]).filter(Boolean);
      nb.covers = { front: map[nb.covers.front] || null, back: map[nb.covers.back] || null };
      await mutate(b => Object.assign(b, nb), { put: list });
    } catch (e) {
      await tx('readwrite', s => written.forEach(k => s.blobs.delete(k))).catch(() => {});
      throw e;
    }
    await sweep();
  }

  return {
    open, load, mutate, blob, rec, collect, exportFile, readBackup, restore,
    onChange: f => listeners.add(f),
    get book() { return book; },
    get list() { return book.order.map(id => pages.get(id)); },
    page: id => pages.get(id)
  };
})();

/* ---------- الصور ---------- */
const Img = (() => {
  function viaTag(blob) {
    return new Promise((res, rej) => {
      const i = new Image(), u = URL.createObjectURL(blob);
      i.onload = () => res({ el: i, w: i.naturalWidth, h: i.naturalHeight, close() { URL.revokeObjectURL(u); i.src = ''; } });
      i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); };
      i.src = u;
    });
  }
  /* يفكّ الصورة بالحجم المطلوب للعرض فقط؛ الملف الأصلي لا يُمسّ */
  async function decode(blob, dims, maxH) {
    if (window.createImageBitmap) {
      try {
        const k = dims && maxH ? Math.min(1, maxH / dims.h) : 1;
        const b = await (k < 1
          ? createImageBitmap(blob, { resizeWidth: Math.max(1, Math.round(dims.w * k)), resizeHeight: Math.max(1, Math.round(dims.h * k)), resizeQuality: 'high' })
          : createImageBitmap(blob));
        return { el: b, w: b.width, h: b.height, close() { b.close(); } };
      } catch { /* متصفح قديم: نكمل بالطريقة العادية */ }
    }
    return viaTag(blob);
  }
  async function size(blob) { const i = await viaTag(blob); const r = { w: i.w, h: i.h }; i.close(); return r; }
  const toBlob = (c, t, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), t, q));
  async function thumb(blob, dims, H = 520) {
    const i = await decode(blob, dims, H), k = Math.min(1, H / dims.h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(dims.w * k)); c.height = Math.max(1, Math.round(dims.h * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(i.el, 0, 0, c.width, c.height); i.close();
    return toBlob(c, 'image/webp', .88);
  }
  /* أكبر مستطيل بنفس نسبة الصورة داخل الصفحة: بدون قص وبدون مط */
  function contain(w, h, W, H, ax = .5) {
    const k = Math.min(W / w, H / h);
    let cw = w * k, ch = h * k;
    if (W - cw < W * .003) cw = W;                  // فرق أقل من ٠٫٣٪ (تقريب بكسلات)
    if (H - ch < H * .003) ch = H;
    return { x: (W - cw) * ax, y: (H - ch) / 2, w: cw, h: ch };
  }
  function fitted(g, el, w, h, W, H, fit) {
    if (fit === 'fill') return g.drawImage(el, -W / 2, -H / 2, W, H);
    const k = fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h);
    g.drawImage(el, -w * k / 2, -h * k / 2, w * k, h * k);
  }
  /* يركّب الصفحة: ورق ← تصميمك كما هو ← صورك ومعاينات الفيديو في أماكنها.
     يعمل في خيط منفصل (Worker) حتى لا يتقطّع التقليب، أو هنا إذا المتصفح قديم. */
  async function paint(job) {
    const { W, H, paper, src, dims, ax, media } = job;
    const c = typeof document === 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'high';
    g.fillStyle = paper; g.fillRect(0, 0, W, H);
    const r = contain(dims.w, dims.h, W, H, ax);
    const i = await decode(src, job.small ? null : dims, Math.ceil(r.h));
    g.drawImage(i.el, r.x, r.y, r.w, r.h); i.close();
    for (const v of media) {
      const p = v.poster && await decode(v.poster).catch(() => null);
      const w = v.w * r.w, h = v.h * r.h;
      g.save();
      g.translate(r.x + (v.x + v.w / 2) * r.w, r.y + (v.y + v.h / 2) * r.h); g.rotate((v.rot || 0) * Math.PI / 180);
      roundRect(g, -w / 2, -h / 2, w, h, (v.radius || 0) / 100 * Math.min(w, h)); g.clip();
      if (p) { fitted(g, p.el, p.w, p.h, w, h, v.fit); p.close(); }
      else { g.fillStyle = '#0b0a08'; g.fillRect(-w / 2, -h / 2, w, h); }
      g.restore();
    }
    return c;
  }
  async function pageJob(page, ratio, H, paper, small) {
    H = Math.round(H);
    return {
      W: Math.round(H * ratio), H, paper, small, dims: { w: page.w, h: page.h }, ax: .5,
      src: await Store.blob(small && page.thumbKey ? page.thumbKey : page.imageKey),
      media: await Promise.all(page.media.map(async v => ({ x: v.x, y: v.y, w: v.w, h: v.h, rot: v.rot, radius: v.radius, fit: v.fit, poster: await Store.blob(v.type === 'image' ? v.mediaKey : v.posterKey) })))
    };
  }
  let worker, seq = 0; const waiting = new Map();
  function startWorker() {
    if (worker !== undefined) return worker;
    worker = null;
    if (window.Worker && window.OffscreenCanvas && window.createImageBitmap) try {
      const src = `const clamp=${clamp};${contain}${fitted}${roundRect}async ${decode.toString().replace(/^async /, '').replace('window.createImageBitmap', 'true').replace('return viaTag(blob)', "throw new Error('decode')")}
        ${paint}
        onmessage=async e=>{const{id,job}=e.data;try{const c=await paint(job);const b=await createImageBitmap(c,{imageOrientation:'flipY',premultiplyAlpha:'none'});c.width=c.height=0;postMessage({id,b},[b]);}catch(x){postMessage({id,err:String(x)});}};`;
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      const fail = () => { worker = null; for (const [, w] of waiting) w.rej(new Error('worker')); waiting.clear(); };
      worker.onerror = fail;
      worker.onmessage = e => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (w) e.data.b ? w.res(e.data.b) : w.rej(new Error(e.data.err)); };
    } catch { worker = null; }
    return worker;
  }
  /* يرجّع { img, flipped } جاهزة للرفع لبطاقة الرسم */
  async function render(job) {
    if (startWorker()) try {
      const b = await new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); worker.postMessage({ id, job }); });
      return { img: b, flipped: true, w: b.width, h: b.height, free: () => b.close() };
    } catch (e) { console.warn('worker', e); }
    const c = await paint(job);
    return { img: c, flipped: false, w: c.width, h: c.height, free: () => { c.width = c.height = 0; } };
  }
  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  return { decode, size, thumb, contain, pageJob, render };
})();

/* ---------- الغلافان: صورتك كما هي، أو غلاف سادة إلى أن ترفعها ---------- */
const Covers = (() => {
  const cache = {}, plain = { key: 'none', blob: null, w: 1800, h: 2400 };
  async function get(side) {
    const key = Store.book.covers[side];
    if (!key) return plain;
    if (cache[side]?.key === key) return cache[side];
    const blob = await Store.blob(key);
    return blob ? (cache[side] = { key, blob, ...(await Img.size(blob)) }) : plain;
  }
  return { get };
})();
/* ---------- الفيديو ---------- */
const Vid = (() => {
  /* ملفات MOV من الآيفون غالباً بنفس ترميز MP4، فنعرّفها للمتصفح كـ MP4 حتى يشغّلها */
  const playable = b => /quicktime|x-m4v/.test(b.type) ? b.slice(0, b.size, 'video/mp4') : b;
  function open(blob) {
    return new Promise((res, rej) => {
      const v = document.createElement('video'), u = URL.createObjectURL(playable(blob));
      const t = setTimeout(() => fail(), 15000);
      const fail = () => { clearTimeout(t); URL.revokeObjectURL(u); rej(new Error('video')); };
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onloadeddata = () => {
        clearTimeout(t); v.onerror = null;
        if (!v.videoWidth) return fail();
        res({ el: v, w: v.videoWidth, h: v.videoHeight, dur: isFinite(v.duration) ? v.duration : 0, close() { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); } });
      };
      v.onerror = fail; v.src = u; v.load();
    });
  }
  async function seek(v, time) {
    if (Math.abs(v.currentTime - time) < .01) return;
    await new Promise(r => { const t = setTimeout(r, 4000); v.onseeked = () => { clearTimeout(t); r(); }; v.currentTime = time; });
    await new Promise(r => setTimeout(r, 60));
  }
  async function frame(o, time) {
    await seek(o.el, time);
    const c = document.createElement('canvas'), k = Math.min(1, 1600 / Math.max(o.w, o.h));
    c.width = Math.round(o.w * k); c.height = Math.round(o.h * k);
    c.getContext('2d').drawImage(o.el, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', .92));
  }
  return { playable, open, frame };
})();
