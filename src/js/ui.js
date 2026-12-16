/* أدوات مشتركة للواجهة */
'use strict';
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const UI = (() => {
  let tt;
  function toast(msg, action, fn, ms = 3600) {
    const t = $('#toast'), b = t.querySelector('button');
    t.querySelector('span').textContent = msg; b.hidden = !action; b.textContent = action || '';
    b.onclick = () => { t.classList.remove('on'); fn(); };
    t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms);
  }
  function ask(msg, ok, { body, cancel = 'إلغاء' } = {}) {
    return new Promise(r => {
      const d = $('#dlg'); $('#dlgMsg').textContent = msg; $('#dlgOk').textContent = ok; $('#dlgOk').hidden = !ok; $('#dlgNo').textContent = cancel;
      $('#dlgBody').replaceChildren(...(body ? [body] : []));
      d.returnValue = ''; d.onclose = () => r(d.returnValue === 'ok'); d.showModal();
    });
  }
  function pick(accept, multiple = false) {
    return new Promise(r => {
      const i = $('#pick'); i.accept = accept; i.multiple = multiple; i.value = '';
      i.onchange = () => r([...i.files]); i.oncancel = () => r([]); i.click();
    });
  }
  function busy(msg, v) {
    $('#busy').hidden = !msg; $('#busyMsg').textContent = msg || '';
    const b = $('#busyBar'); if (v === undefined) b.removeAttribute('value'); else b.value = v;
  }
  const why = e => isQuota(e) ? 'المساحة على الجهاز ما بتكفي. ما تغيّر شي بالدفتر.' : 'ما زبط الحفظ: ' + (e.message || e.name || '');
  const fmtTime = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  return { toast, ask, pick, busy, why, fmtTime };
})();
