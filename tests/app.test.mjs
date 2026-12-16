/* اختبار التطبيق كاملاً داخل متصفح حقيقي. صور وفيديوهات الاختبار تتولّد مؤقتاً وتنمسح بعده، وما بتدخل بالتطبيق.
   لحفظ لقطات الشاشة: ضع مسار مجلد في SHOTS. */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch, sleep } from './browser.mjs';
import { serve, BASE } from '../scripts/serve.mjs';

const tmp = await mkdtemp(path.join(tmpdir(), 'daftar-')), profile = path.join(tmp, 'profile'), down = path.join(tmp, 'down');
await mkdir(profile); await mkdir(down);
let server = await serve(0), b = await launch(profile), failed = 0;
const port = server.address().port, URL_ = `http://localhost:${port}${BASE}`;
const stopServer = () => new Promise(r => { server.close(r); server.closeAllConnections(); });
const sha = x => createHash('sha256').update(x).digest('hex');
const shot = async n => { if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, n + '.png'), await b.shot()); };
const step = async (name, fn) => {
  try { await fn(); console.log('✓ ' + name); }
  catch (e) { failed++; console.log(`✗ ${name}\n  ${e.stack}`); await shot('fail-' + failed); }
};

/* ---- ملفات الاختبار ---- */
const file = async (name, data) => { const f = path.join(tmp, name); await writeFile(f, Buffer.from(data, 'base64')); return f; };
const image = (name, w, h, color) => b.run(`(async()=>{const c=document.createElement('canvas');c.width=${w};c.height=${h};const g=c.getContext('2d');g.fillStyle='${color}';g.fillRect(0,0,${w},${h});g.fillStyle='#fff';g.fillRect(0,0,${w / 4},${h / 4});return c.toDataURL('image/png').split(',')[1]})()`).then(d => file(name, d));
const clip = name => b.run(`(async()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d');const r=new MediaRecorder(c.captureStream(30),{mimeType:'video/webm'});const p=[];r.ondataavailable=e=>p.push(e.data);r.start();for(let i=0;i<60;i++){g.fillStyle='hsl('+i*6+' 80% 50%)';g.fillRect(0,0,320,180);await new Promise(r=>setTimeout(r,33))}r.stop();await new Promise(x=>r.onstop=x);const u=new Uint8Array(await new Blob(p).arrayBuffer());let s='';for(const x of u)s+=String.fromCharCode(x);return btoa(s)})()`).then(d => file(name, d));
/* بصمة كل ما في الدفتر: الترتيب والأماكن ومحتوى كل ملف */
const snapshot = () => b.run(`(async()=>{const hx=async k=>{const x=await Store.blob(k);return x&&[...new Uint8Array(await crypto.subtle.digest('SHA-256',await x.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('')};
  return JSON.stringify({s:Store.book.settings,c:[await hx(Store.book.covers.front),await hx(Store.book.covers.back)],p:await Promise.all(Store.list.map(async p=>[p.name,await hx(p.imageKey),await Promise.all(p.media.map(async m=>[m.type,m.x,m.y,m.w,m.h,m.rot,await hx(m.mediaKey)]))]))})})()`);
const names = () => b.run('Store.list.map(p=>p.name).join()');
const still = () => b.until('Reader.book.visible&&Reader.book.restSent&&!Reader.book.drag&&!Reader.book.paused', 20000);
const ok = () => b.until(`$('#dlg').open`).then(() => b.run(`$('#dlgOk').click()`));
const state = () => b.run('({pos:Reader.book.pos,vis:Reader.book.visible().map(v=>v.num+v.side).join()})');
/* لون نقطة على الشاشة */
const pixel = async (x, y) => b.run(`(async()=>{const i=new Image();i.src='data:image/png;base64,${(await b.shot()).toString('base64')}';await i.decode();const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(i,${-Math.round(x)},${-Math.round(y)});return [...g.getImageData(0,0,1,1).data].slice(0,3)})()`);
const rect = side => b.run(`Reader.book.pageRect('${side}')`);
const white = c => Math.min(...c) > 150 && Math.max(...c) - Math.min(...c) < 70;

await b.open(URL_);
const F = {
  p1: await image('1.png', 900, 1200, '#b02020'), p2: await image('2.png', 900, 1200, '#2060b0'), p10: await image('10.png', 900, 1200, '#209040'),
  wide: await image('wide.png', 1600, 900, '#804090'), front: await image('front.png', 900, 1200, '#c08020'), back: await image('back.png', 900, 1200, '#308080'), pic: await image('pic.png', 400, 400, '#e0d020'), video: await clip('v.webm')
};
const bytes = Object.fromEntries(await Promise.all(Object.entries(F).map(async ([k, f]) => [k, sha(await readFile(f))])));

await step('فتح التطبيق فارغاً', async () => {
  await b.until(`$('#splash').hidden`); assert.equal(await names(), '');
  assert.equal(await b.run('document.title'), 'دفتر أثر'); await still(); await sleep(600); await shot('01-empty');
});
await step('فتح الدفتر الفارغ وإغلاقه', async () => {
  await b.run(`$('#next').click()`); await still(); assert.equal((await state()).pos, 1); await b.run(`$('#prev').click()`); await still(); assert.equal((await state()).pos, 0);
});
await step('إضافة صفحات: بالترتيب، والملف الأصلي كما هو بايت ببايت', async () => {
  await b.run(`location.hash='manage'`); await b.until(`!$('#manage').hidden`);
  await b.choose(`$('#addPages').click()`, [F.p10, F.p1, F.wide, F.p2]); await b.until('Store.list.length===4');
  assert.equal(await names(), '1.png,2.png,10.png,wide.png');
  const s = JSON.parse(await snapshot()); assert.deepEqual(s.p.map(p => p[1]), [bytes.p1, bytes.p2, bytes.p10, bytes.wide]);
  await b.until(`$('#busy').hidden`);
});
await step('ملف مش صورة: رسالة واضحة وبدون تغيير', async () => {
  await b.choose(`$('#addPages').click()`, [F.video]); await b.until(`$('#toast').textContent.includes('ما انفتح')`); assert.equal((await names()).split(',').length, 4);
});
await step('تغيير الترتيب بالسحب وبالرقم', async () => {
  const c = await b.run(`$('#grid').scrollIntoView(),[...document.querySelectorAll('.shot')].map(e=>{const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2,r.width]})`);
  await b.drag(c[0][0], c[0][1], c[2][0] - c[2][2] * .3, c[2][1], 20); await b.until(`Store.list[0].name==='2.png'`);
  assert.equal(await names(), '2.png,10.png,1.png,wide.png');
  await b.run(`document.querySelectorAll('.num')[2].click();document.querySelector('#dlg input').value=1`); await ok(); await b.until(`Store.list[0].name==='1.png'`);
  assert.equal(await names(), '1.png,2.png,10.png,wide.png');
});
const act = (i, text) => `[...document.querySelectorAll('.pg')[${i}].querySelectorAll('button')].find(b=>b.textContent==='${text}').click()`;
await step('حذف صفحة والتراجع، ثم استبدال', async () => {
  await b.run(act(1, 'حذف')); await ok(); await b.until('Store.list.length===3'); assert.equal(await names(), '1.png,10.png,wide.png');
  await b.run(`$('#toast button').click()`); await b.until('Store.list.length===4'); assert.equal(await names(), '1.png,2.png,10.png,wide.png');
  await b.choose(act(1, 'استبدال'), [F.pic]); await b.until(`Store.list[1].name==='pic.png'`); await b.until(`$('#busy').hidden`);
  await b.choose(act(1, 'استبدال'), [F.p2]); await b.until(`Store.list[1].name==='2.png'`); await b.until(`$('#busy').hidden`);
});
await step('إضافة قبل صفحة وبعدها', async () => {
  await b.choose(act(1, 'إضافة قبلها'), [F.pic]); await b.until('Store.list.length===5'); assert.equal(await names(), '1.png,pic.png,2.png,10.png,wide.png');
  await b.until(`$('#busy').hidden&&document.querySelectorAll('.pg').length===5`); await b.run(act(1, 'حذف')); await ok(); await b.until('Store.list.length===4');
});
await step('رفع الغلافين كما هما', async () => {
  const c = i => `document.querySelectorAll('#covers figure')[${i}].querySelector('button').click()`;
  await b.choose(c(0), [F.front]); await b.until('Store.book.covers.front'); await b.choose(c(1), [F.back]); await b.until('Store.book.covers.back');
  assert.deepEqual(JSON.parse(await snapshot()).c, [bytes.front, bytes.back]); await b.until(`document.querySelectorAll('#covers img').length===2`);
});
await step('صورة وفيديو داخل الصفحة، وتحريك الإطار', async () => {
  await b.until(`document.querySelectorAll('.pg').length===4`); await b.run(act(0, 'إضافة صورة أو فيديو')); await b.until(`!$('#editor').hidden`);
  const add = t => `[...document.querySelectorAll('.adds button')].find(b=>b.textContent==='${t}').click()`;
  await b.choose(add('إضافة صورة'), [F.pic]); await b.until('Editor.state.items.length===1');
  const g = await b.run(`(()=>{const r=$('.bx').getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`); await b.drag(g[0], g[1], g[0] + 20, g[1] + 120);
  await b.choose(add('إضافة فيديو'), [F.video]); await b.until('Editor.state.items.length===2'); await sleep(200);
  const v = await b.run(`(()=>{const r=document.querySelectorAll('.bx')[1].getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`); await b.drag(v[0], v[1], v[0], v[1] - 140);
  const at = await b.run('Editor.state.items.map(m=>[m.type,m.x,m.y])'); assert.ok(at[0][2] > .3 && at[1][2] < .3, JSON.stringify(at));
  await sleep(300); await shot('02-editor'); await b.run(`$('#edSave').click()`); await b.until(`$('#editor').hidden&&Store.list[0].media.length===2`);
  const m = JSON.parse(await snapshot()).p[0][2]; assert.deepEqual(m.map(x => x[6]), [bytes.pic, bytes.video]); await sleep(300); await shot('03-manage');
});
await step('التقليب بالماوس من اليمين إلى اليسار', async () => {
  await b.run(`$('#toBook').click()`); await b.until(`!$('#reader').hidden`); await still(); await sleep(800); await shot('04-cover');
  assert.equal((await state()).pos, 0);
  await b.run(`$('#next').click()`); await still(); assert.equal((await state()).vis, '1L'); await sleep(700); await shot('05-page1');
  await b.drag(260, 400, 1000, 400, 24); await still(); assert.equal((await state()).vis, '2R,3L');    // سحب الصفحة اليسرى لليمين = للأمام
  await b.drag(1000, 400, 260, 400, 24); await still(); assert.equal((await state()).vis, '1L');
  await b.drag(260, 400, 700, 380, 18, false); await sleep(250); await shot('06-flip'); await b.release(700, 380); await still();
  await b.run('Reader.book.goPage(1)'); await still(); await b.click(300, 700 - 60); await still(); assert.equal((await state()).vis, '2R,3L');
});
await step('الصورة مش معكوسة (علامة الزاوية في أعلى اليسار)', async () => {
  await sleep(900); for (const s of ['R', 'L']) { const r = await rect(s); assert.ok(white(await pixel(r.x + r.w * .12, r.y + r.h * .12)), s); assert.ok(!white(await pixel(r.x + r.w * .85, r.y + r.h * .12)), s + ' right'); }
});
await step('تشغيل الفيديو داخل الصفحة', async () => {
  await b.run('Reader.book.goPage(1)'); await still(); await b.until('Reader.hot.length===1');
  const r = await b.run(`(()=>{const r=$('.vid').getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`); await b.click(...r);
  await b.until(`$('.vid video')?.currentTime>.2`); await shot('07-video'); await b.click(...r); await b.until(`$('.vid video').paused`); assert.equal(await b.run('location.pathname'), BASE);
});
await step('تكبير الصفحة الأصلية', async () => {
  await b.run(`$('#zoomBtn').click()`); await b.until(`$('#vwImg').naturalWidth===900&&$('#vwNum').textContent.includes('1')`);
  await b.run(`$('#vwNext').click()`); await b.until(`$('#vwNum').textContent.startsWith('2')`); await b.run(`$('#vwClose').click()`); await still();
});
await step('الاتجاه العكسي: التقليب ينعكس والصور لا تنعكس', async () => {
  await b.run(`Store.mutate(x=>{x.settings.dir='ltr'})`); await b.until('Reader.book.mir'); await still(); await b.run('Reader.book.goPage(2)'); await still(); await sleep(900);
  for (const s of ['R', 'L']) { const r = await rect(s); assert.ok(white(await pixel(r.x + r.w * .12, r.y + r.h * .12)), s); }
  assert.ok(await b.run(`Reader.book.pageRect('R').x<Reader.book.pageRect('L').x`));
  const p = (await state()).pos; await b.drag(260, 400, 1000, 400, 24); await still(); assert.equal((await state()).pos, p - 1); await shot('08-ltr');
  await b.run(`Store.mutate(x=>{x.settings.dir='ar'})`); await b.until('!Reader.book.mir');
});
let before;
await step('الاسترجاع بعد إغلاق المتصفح كلياً', async () => {
  before = await snapshot(); const pr = b.problems, rq = b.requests; await b.until(`navigator.serviceWorker.ready.then(()=>true)`); await b.close(); b = await launch(profile); b.problems.push(...pr); b.requests.push(...rq);
  await b.open(URL_); await b.until(`$('#splash').hidden`); assert.equal(await snapshot(), before);
});
await step('نسخة احتياطية كاملة: تصدير، مسح، استيراد، ومطابقة', async () => {
  await b.run(`location.hash='manage'`); await b.until(`!$('#manage').hidden`);
  await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down }); await b.run(`$('#exp').click()`);
  let f; for (let i = 0; i < 100 && !f; i++) { await sleep(100); f = (await readdir(down)).find(x => x.endsWith('.athar')); } assert.ok(f); await sleep(300);
  const good = path.join(down, f), cut = path.join(tmp, 'cut.athar'); await writeFile(cut, (await readFile(good)).subarray(0, -50));
  await b.run(`Store.mutate(x=>{x.order=[];x.covers={front:null,back:null}}).then(()=>Store.collect())`); assert.equal(await names(), '');
  await b.choose(`$('#imp').click()`, [cut]); await b.until(`$('#toast').textContent.includes('ناقص')`); assert.equal(await names(), '');
  await b.choose(`$('#imp').click()`, [good]); await ok(); await b.until('Store.list.length===4'); await b.until(`$('#busy').hidden`); assert.equal(await snapshot(), before);
});
await step('العمل بدون إنترنت', async () => {
  await b.run(`navigator.serviceWorker.ready.then(()=>0)`); await b.reload(); await b.until('navigator.serviceWorker.controller'); await stopServer();
  await b.open(URL_); await b.until(`$('#splash').hidden&&Store.list.length===4`); assert.equal(await snapshot(), before); await still();
  assert.ok(await b.run(`document.fonts.load('700 20px Tajawal','أثر').then(f=>f.length>0)`));
});
await step('شفاء المخزن إذا مسحه مشروع ثانٍ على نفس الحساب', async () => {
  server = await serve(port); await b.run(`caches.keys().then(k=>Promise.all(k.map(x=>caches.delete(x))))`); await b.reload();
  await b.until(`caches.keys().then(async k=>k.length&&(await (await caches.open(k[0])).keys()).length>10)`); await stopServer(); await b.reload(); await b.until(`$('#splash').hidden&&Store.list.length===4`); server = await serve(port);
});
await step('الهاتف: لمس، صفحة واضحة، وإدارة بدون خروج عن الشاشة', async () => {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await b.open(URL_); await b.until(`$('#splash').hidden`); await still(); await sleep(700); await shot('09-phone-cover'); assert.equal((await state()).pos, 0);
  await b.swipe(80, 340, 420); await still(); const a = await state(); assert.ok(a.pos > 0, JSON.stringify(a)); await sleep(700); await shot('10-phone-page');
  const seen = []; for (let i = 0; i < 4; i++) { seen.push(JSON.stringify(await b.run('[Reader.book.pos,Reader.book.camX]'))); await b.swipe(80, 340, 420); await still(); } assert.equal(new Set(seen).size, 4, seen.join());
  await b.run(`location.hash='manage'`); await b.until(`!$('#manage').hidden&&document.querySelectorAll('.pg').length===4`); await sleep(400); await shot('11-phone-manage');
  assert.ok(await b.run(`$('#manage').scrollWidth<=innerWidth`)); await b.run(act(0, 'صور وفيديو (2)')); await b.until(`!$('#editor').hidden`); await sleep(500); await shot('12-phone-editor');
});
await step('لا أخطاء، ولا اتصال بأي موقع خارجي', async () => {
  const bad = b.problems.filter(p => !/ERR_(CONNECTION_REFUSED|FAILED)|Failed to fetch/.test(p)); assert.deepEqual(bad, []);
  assert.deepEqual(b.requests.filter(u => !/^(blob:|data:|about:)/.test(u) && !u.startsWith(`http://localhost:${port}/`)), []);
});

await b.close(); await stopServer(); await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {});
console.log(failed ? `\n${failed} اختبار ما نجح` : '\nكل الاختبارات نجحت'); process.exit(failed ? 1 : 0);
