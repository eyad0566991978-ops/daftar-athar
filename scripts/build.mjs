/* يبني مجلد dist الجاهز للنشر من src، بدون أي مكتبات خارجية.
   - يفحص ملفات JavaScript ويتأكد أن كل ملف مذكور بالصفحة موجود وبمسار نسبي.
   - يضيف الأيقونة كما هي إذا وُجد icon/icon.png.
   - يكتب رقم النسخة وقائمة الملفات داخل sw.js ليعمل التطبيق بدون إنترنت. */
import { cp, readFile, writeFile, readdir, rm, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'src'), dist = path.join(root, 'dist'), iconFile = path.join(root, 'icon', 'icon.png');
const exists = f => access(f).then(() => true, () => false);
const fail = msg => { console.error('✗ ' + msg); process.exit(1); };
const swap = (text, a, b) => { if (!text.includes(a)) fail(`علامة البناء ناقصة: ${a}`); return text.replace(a, () => b); };
const walk = async d => (await Promise.all((await readdir(d, { withFileTypes: true }))
  .map(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))).flat();

await rm(dist, { recursive: true, force: true });
await cp(src, dist, { recursive: true });

// ---- الأيقونة ----
let head = '<link rel="icon" href="data:,">', splash = '', icons = [];
if (await exists(iconFile)) {
  const b = await readFile(iconFile);
  if (b.toString('latin1', 1, 4) !== 'PNG') fail('icon/icon.png لازم يكون ملف PNG حقيقي');
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (w !== h || w < 192) fail(`الأيقونة لازم تكون مربعة ومقاسها 512×512 أو أكبر (مقاسها الآن ${w}×${h})`);
  if (w < 512) console.warn(`! الأيقونة ${w}×${h}. الأفضل 512×512 أو أكبر.`);
  await writeFile(path.join(dist, 'icon.png'), b);
  icons = [{ src: 'icon.png', sizes: `${w}x${h}`, type: 'image/png', purpose: 'any' }];
  head = '<link rel="icon" type="image/png" href="icon.png">\n<link rel="apple-touch-icon" href="icon.png">';
  splash = '<img src="icon.png" alt="">';
} else console.warn('! ما في أيقونة لسّا (icon/icon.png). أندرويد وويندوز ما بيثبّتوا التطبيق بدونها.');
const mf = path.join(dist, 'manifest.webmanifest'), manifest = JSON.parse(await readFile(mf, 'utf8'));
await writeFile(mf, JSON.stringify({ ...manifest, icons }, null, 2));

// ---- الفحص ----
const index = path.join(dist, 'index.html');
let html = swap(swap(await readFile(index, 'utf8'), '<!-- build:icon-head -->', head), '<!-- build:icon-splash -->', splash);
const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('data:'));
const css = await readFile(path.join(dist, 'css', 'style.css'), 'utf8');
refs.push(...[...css.matchAll(/url\(([^)]+)\)/g)].map(m => path.posix.join('css', m[1])));
for (const u of refs) {
  if (/^(\/|[a-z]+:)/i.test(u)) fail(`مسار غير نسبي ما بيشتغل على GitHub Pages: ${u}`);
  if (!await exists(path.join(dist, u))) fail(`ملف ناقص: ${u}`);
}
for (const f of (await walk(dist)).filter(f => f.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { fail(`خطأ في ${path.relative(dist, f)}\n${e.stderr}`); }
}

// ---- رقم النسخة والعمل بدون إنترنت ----
const sw = path.join(dist, 'sw.js');
const files = (await walk(dist)).filter(f => f !== sw && f !== index && !/LICENSE/i.test(f)).sort();
const hash = createHash('sha256').update(html).update(await readFile(sw));
for (const f of files) hash.update(path.relative(dist, f).replaceAll('\\', '/')).update(await readFile(f));
const version = hash.digest('hex').slice(0, 12);
html = html.replace(/(<(?:script src|link rel="stylesheet" href)=")([^"]+)"/g, `$1$2?v=${version}"`);
await writeFile(index, html);
const list = ['./', ...files.map(f => path.relative(dist, f).replaceAll('\\', '/'))];
await writeFile(sw, swap(await readFile(sw, 'utf8'), "/* build:data */ { version: 'dev', files: ['./'] }", JSON.stringify({ version, files: list })));
console.log(`✓ انبنى المشروع في dist (نسخة ${version}، ${list.length} ملف)`);
