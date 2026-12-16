/* خادم محلي بسيط لتجربة dist. يخدم المشروع من مجلد فرعي مثل GitHub Pages بالضبط. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const dist = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
export const BASE = '/daftar-athar/';

export function serve(port = 4173) {
  const s = createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(BASE)) { res.writeHead(p === '/' ? 302 : 404, p === '/' ? { Location: BASE } : {}); return res.end(); }
    const f = path.join(dist, p.slice(BASE.length) || 'index.html');
    if (!f.startsWith(dist + path.sep)) { res.writeHead(403); return res.end(); }
    try { const b = await readFile(f); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(b); }
    catch { res.writeHead(404); res.end('404'); }
  });
  return new Promise((ok, no) => { s.on('error', no); s.listen(port, '127.0.0.1', () => ok(s)); });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await serve(); console.log(`الدفتر شغّال على: http://localhost:${s.address().port}${BASE}\nللإيقاف: Ctrl + C`);
}
