// Headless-browser playtest + screenshots for When the Mountain Calls.
// Pure Node 22 (built-in WebSocket) driving the Playwright Chromium binary
// over CDP. Usage: node tests/cdp-driver.mjs
//   - starts serve.ts on :8080, launches headless Chromium
//   - playtest: title -> start -> move -> interact, collecting console errors
//     and every network request (only localhost game files may load)
//   - screenshots: one per shots.json entry, JPEG, saved to screenshots/
// Exits 1 when the playtest finds console errors, off-localhost requests, or
// a screenshot scene never becomes ready.

import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 8080;
const CDP_PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(path) {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}${path}`);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`CDP did not answer ${path}`);
}

class Tab {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.requests = [];
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(`exception: ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description ?? ''}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
      } else if (msg.method === 'Network.requestWillBeSent') {
        this.requests.push(msg.params.request.url);
      } else if (msg.method === 'Network.loadingFailed') {
        this.consoleErrors.push(`network failed: ${msg.params.errorText}`);
      }
    };
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.text}`);
    return r.result.value;
  }

  async key(type, key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  }

  async press(key, code, keyCode) {
    await this.key('keyDown', key, code, keyCode);
    await this.key('keyUp', key, code, keyCode);
  }

  async waitFor(expression, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (await this.evaluate(expression)) return true;
      } catch { /* page not ready yet */ }
      await sleep(150);
    }
    return false;
  }
}

async function main() {
  const failures = [];
  const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    `--remote-debugging-port=${CDP_PORT}`,
    '--window-size=1280,800', '--hide-scrollbars',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let chromeLog = '';
  chrome.stderr.on('data', (d) => { chromeLog += d; });

  try {
    await sleep(1200);
    const targets = await getJson('/json/list');
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      if (ws.readyState === 1) resolve();
      ws.onopen = () => resolve();
      ws.onerror = (e) => reject(new Error(`websocket error: ${e.message ?? e}`));
      setTimeout(() => reject(new Error('websocket open timed out')), 10000);
    });
    const tab = new Tab(ws);
    await tab.send('Runtime.enable');
    await tab.send('Network.enable');
    await tab.send('Page.enable');

    // ---- playtest: a real game, keyboard only ----
    await tab.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seed=2020` });
    await tab.waitFor(`document.querySelector('#game') !== null`);
    await sleep(800);
    const statusBefore = await tab.evaluate(`document.getElementById('status').textContent`);
    await tab.press('Enter', 'Enter', 13);
    await sleep(300);
    const statusAfter = await tab.evaluate(`document.getElementById('status').textContent`);
    console.log(`status before start: ${JSON.stringify(statusBefore)}`);
    console.log(`status after Enter: ${JSON.stringify(statusAfter)}`);
    if (statusBefore === statusAfter) failures.push('Enter did not start the game (status text unchanged)');
    // Move around: right, down, left, up, wait, interact.
    for (const [key, code, kc] of [['ArrowRight', 'ArrowRight', 39], ['ArrowDown', 'ArrowDown', 40], ['ArrowLeft', 'ArrowLeft', 37], ['ArrowUp', 'ArrowUp', 38], ['.', 'Period', 190], ['u', 'KeyU', 85]]) {
      await tab.press(key, code, kc);
      await sleep(120);
    }
    const canvasPixels = await tab.evaluate(`(() => { const c = document.getElementById('game'); const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 400) { if (d[i] + d[i+1] + d[i+2] > 60) lit++; } return lit; })()`);
    console.log(`canvas lit sample pixels: ${canvasPixels}`);
    if (canvasPixels < 50) failures.push('canvas looks blank after play');
    // Help screen opens and closes.
    await tab.press('?', 'Slash', 191);
    await sleep(200);
    await tab.press('p', 'KeyP', 80);
    await sleep(200);

    // ---- screenshots, one per shots.json ----
    const shots = JSON.parse(readFileSync(join(ROOT, 'shots.json'), 'utf8'));
    mkdirSync(join(ROOT, 'screenshots'), { recursive: true });
    for (const shot of shots) {
      await tab.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/${shot.query}` });
      const ready = await tab.waitFor(`window.__shotReady === true`, 20000);
      if (!ready) {
        failures.push(`scene ${shot.name} never became ready`);
        continue;
      }
      await sleep(200);
      const { data } = await tab.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      const buf = Buffer.from(data, 'base64');
      writeFileSync(join(ROOT, 'screenshots', shot.name), buf);
      const bytes = statSync(join(ROOT, 'screenshots', shot.name)).size;
      console.log(`shot ${shot.name}: ${bytes} bytes`);
      if (bytes > 262144) failures.push(`shot ${shot.name} is ${bytes} bytes (over 256 KiB)`);
    }

    console.log(`console errors: ${tab.consoleErrors.length}`);
    for (const e of tab.consoleErrors) console.log(`  ERROR: ${e}`);
    if (tab.consoleErrors.length > 0) failures.push(`${tab.consoleErrors.length} console errors`);
    const external = tab.requests.filter((u) => !u.startsWith('http://127.0.0.1:') && !u.startsWith('data:') && u !== 'about:blank');
    console.log(`network requests: ${tab.requests.length} (${new Set(tab.requests).size} unique)`);
    for (const u of [...new Set(tab.requests)]) console.log(`  ${u}`);
    if (external.length > 0) failures.push(`off-localhost requests: ${[...new Set(external)].join(', ')}`);
  } finally {
    chrome.kill('SIGKILL');
    server.kill('SIGKILL');
  }

  if (failures.length > 0) {
    console.log(`\nFAILURES:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log('\nCDP playtest + screenshots: all good');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
