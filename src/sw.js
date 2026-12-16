/* يخزّن ملفات البرنامج ليفتح بدون إنترنت. الذكريات محفوظة في IndexedDB ولا تمرّ من هنا.
   سطر البيانات التالي يكتبه scripts/build.mjs تلقائياً. */
const { version, files } = /* build:data */ { version: 'dev', files: ['./'] };
const PREFIX = 'daftar-athar-', CACHE = PREFIX + version;

const fill = async () => {
  const c = await caches.open(CACHE);
  await c.addAll(files.map(f => new Request(f, { cache: 'reload' })));
};

self.addEventListener('install', e => e.waitUntil(fill()));
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  // نحذف نسخنا القديمة فقط: على GitHub Pages مشاريع نفس الحساب تتشارك نفس المخزن
  caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

/* إذا مشروع ثانٍ على نفس الحساب مسح المخزن، نعيد تعبئته عند أول فتح مع إنترنت */
const heal = async () => {
  const c = await caches.open(CACHE);
  if ((await c.keys()).length < files.length) await fill();
};

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const page = e.request.mode === 'navigate';
  if (page) e.waitUntil(heal().catch(() => {}));
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    return (await c.match(page ? './' : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
