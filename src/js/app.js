/* البداية: فتح التخزين، التنقل بين القراءة والإدارة، والتحديثات */
'use strict';
(async () => {
  const splash = $('#splash');
  const ready = () => { splash.classList.add('off'); setTimeout(() => { splash.hidden = true; }, 500); };
  const route = async () => {
    const m = location.hash === '#manage';
    if (!m && !$('#editor').hidden) Editor.close();
    $('#manage').hidden = !m;
    await Reader.show(!m); if (m) await Manage.show();
  };
  try { await Store.open(); await Store.load(); }
  catch (e) {
    console.error(e); ready();
    $('#hint').textContent = 'المتصفح ما سمح بفتح التخزين المحلي. افتح الدفتر بنافذة عادية، مش تصفّح خفي.';
    return;
  }
  Store.collect().catch(console.warn);
  $('#toManage').onclick = () => { location.hash = 'manage'; };
  try {
    await Reader.init(); Manage.init();
    addEventListener('hashchange', route); await route();
  } finally { ready(); }
  updates();

  /* نسخة جديدة من البرنامج: تنزل بالخلفية، وتشتغل لما أنت تختار */
  function updates() {
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
    const offer = w => UI.toast('في تحديث جديد للدفتر', 'تحديث', () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      w.postMessage('activate');
    }, 20000);
    navigator.serviceWorker.register('sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
    }).catch(console.warn);
  }
})();
