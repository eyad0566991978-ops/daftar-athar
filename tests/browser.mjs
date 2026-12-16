/* يشغّل Chrome أو Edge الموجود على الجهاز ويتحكم فيه، بدون أي مكتبات */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const PATHS = [process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'].filter(Boolean);
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch(profile) {
  const exe = PATHS.find(existsSync); if (!exe) throw new Error('لم أجد Chrome أو Edge. حدّد مكانه في BROWSER_PATH');
  const portFile = path.join(profile, 'DevToolsActivePort'); await rm(portFile, { force: true });
  const proc = spawn(exe, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--window-size=1280,800', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
  let info; for (let i = 0; i < 100 && !info; i++) { await sleep(100); info = await readFile(portFile, 'utf8').catch(() => null); }
  const [port, wsPath] = info.trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0, sid; const wait = new Map(), subs = new Set();
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); } else subs.forEach(f => f(d));
  };
  const send = (method, params = {}, session = sid) => new Promise((ok, no) => { wait.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId: session })); });
  const once = (method, ms = 15000) => new Promise((ok, no) => {
    const t = setTimeout(() => { subs.delete(f); no(new Error('لم يحدث: ' + method)); }, ms);
    const f = d => { if (d.method === method) { clearTimeout(t); subs.delete(f); ok(d.params); } }; subs.add(f);
  });
  const { targetInfos } = await send('Target.getTargets', {}, undefined);
  sid = (await send('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true }, undefined)).sessionId;
  for (const d of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await send(d + '.enable');

  const problems = [], requests = [];
  subs.add(d => {
    const p = d.params;
    if (d.method === 'Runtime.exceptionThrown') problems.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(p.args.map(a => a.description || a.value).join(' '));
    if (d.method === 'Log.entryAdded' && p.entry.level === 'error') problems.push(p.entry.text + ' ' + (p.entry.url || ''));
    if (d.method === 'Network.requestWillBeSent') requests.push(p.request.url);
  });
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) { const v = await run(expression).catch(() => null); if (v) return v; }
    throw new Error('لم يتحقق: ' + expression);
  };
  const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1 });
  return {
    problems, requests, send, once, run, until,
    async open(url) { const l = once('Page.loadEventFired'); await send('Page.navigate', { url }); await l; },
    async reload() { const l = once('Page.loadEventFired'); await send('Page.reload'); await l; },
    /* يضغط زراً يفتح اختيار ملف، ويعطيه الملفات */
    async choose(clickJs, files) {
      await send('Page.setInterceptFileChooserDialog', { enabled: true });
      const c = once('Page.fileChooserOpened'); await run(clickJs + ';0'); const { backendNodeId } = await c;
      await send('DOM.setFileInputFiles', { files, backendNodeId });
    },
    async click(x, y) { await mouse('mousePressed', x, y, 1); await mouse('mouseReleased', x, y); },
    async drag(x0, y0, x1, y1, steps = 14, drop = true) {
      await mouse('mouseMoved', x0, y0); await mouse('mousePressed', x0, y0, 1);
      for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, 1); await sleep(16); }
      if (drop) await mouse('mouseReleased', x1, y1);
    },
    release: (x, y) => mouse('mouseReleased', x, y),
    async swipe(x0, x1, y) {
      const t = (type, x) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await t('touchStart', x0); for (let i = 1; i <= 12; i++) { await t('touchMove', x0 + (x1 - x0) * i / 12); await sleep(16); } await t('touchEnd');
    },
    async shot() { return Buffer.from((await send('Page.captureScreenshot')).data, 'base64'); },
    async close() { const gone = new Promise(r => proc.once('exit', r)); await send('Browser.close', {}, undefined).catch(() => {}); await Promise.race([gone, sleep(5000)]); ws.close(); await sleep(500); }
  };
}
