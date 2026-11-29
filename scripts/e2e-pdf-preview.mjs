import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((path) => existsSync(path));
if (!CHROME) throw new Error('No Chromium browser found');

const production = process.argv.includes('--production');
const httpPort = production ? 443 : 4190;
const cdpPort = 9356;
const origin = production ? 'https://vein-probe-personal-dx7phlm8g8e.qoder.zone' : `http://127.0.0.1:${httpPort}`;
const evidence = resolve('docs/evidence');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const server = production ? null : await createServer({ server: { host: '127.0.0.1', port: httpPort, strictPort: true } });
if (server) await server.listen();

const profile = mkdtempSync(join(tmpdir(), 'vein-pdf-preview-'));
const downloads = mkdtempSync(join(tmpdir(), 'vein-pdf-preview-downloads-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${cdpPort}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--no-proxy-server',
  '--window-size=1366,800',
  'about:blank',
], { stdio: 'ignore' });

const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

let ws;
try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      target = list.find((item) => item.type === 'page');
    } catch {}
  }
  if (!target) throw new Error('Chrome did not expose a CDP target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    ws.addEventListener('open', done, { once: true });
    ws.addEventListener('error', fail, { once: true });
  });

  let seq = 0;
  const pending = new Map();
  const browserErrors = [];
  const downloadEvents = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      browserErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
    if (message.method === 'Page.downloadWillBegin') downloadEvents.push(message.params);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve: done, reject: fail } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? fail(new Error(JSON.stringify(message.error))) : done(message.result);
  });

  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++seq;
    pending.set(id, { resolve: done, reject: fail });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const viewport = async (width, height, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await sleep(250);
  };
  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(evidence, name), Buffer.from(data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
  await send('Page.navigate', { url: `${origin}/workspace?ws=linear-algebra&file=note-2-1` });
  await waitFor(`document.readyState === 'complete' && [...document.querySelectorAll('button.nr-res')].some((el) => el.textContent.includes('Session 2.2'))`);
  await viewport(1366, 800, false);
  await evaluate(`(async () => {
    const card = [...document.querySelectorAll('button.nr-res')].find((el) => el.textContent.includes('Session 2.2'));
    card.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise((resolve) => setTimeout(resolve, 350));
    card.click();
  })()`);
  await waitFor(`document.querySelector('.nr-drawer')`);
  await sleep(2500);

  const desktop = await evaluate(`(() => {
    const frame = document.querySelector('.nr-d-frame');
    const canvas = frame?.matches('canvas') ? frame : frame?.querySelector('canvas');
    const rect = canvas?.getBoundingClientRect();
    return {
      frameTag: frame?.tagName ?? null,
      canvas: Boolean(canvas),
      width: canvas?.width ?? 0,
      height: canvas?.height ?? 0,
      displayWidth: rect?.width ?? 0,
      displayHeight: rect?.height ?? 0,
      dataLength: canvas?.toDataURL('image/png').length ?? 0,
      error: document.querySelector('.nr-d-preview-error')?.textContent ?? null,
    };
  })()`);
  check('桌面原文预览渲染出 PDF 页面', desktop.canvas && desktop.width > 100 && desktop.height > 100 && desktop.displayWidth > 100 && desktop.dataLength > 1000, JSON.stringify(desktop));
  check('原文预览不触发下载', downloadEvents.length === 0, JSON.stringify(downloadEvents));
  await screenshot('pdf-preview-1366.png');

  await viewport(420, 800, true);
  await sleep(500);
  const narrow = await evaluate(`(() => {
    const canvas = document.querySelector('.nr-d-frame canvas');
    const rect = canvas?.getBoundingClientRect();
    const drawer = document.querySelector('.nr-drawer')?.getBoundingClientRect();
    return {
      canvas: Boolean(canvas),
      displayWidth: rect?.width ?? 0,
      drawerWidth: drawer?.width ?? 0,
      viewport: innerWidth,
      overflowX: document.documentElement.scrollWidth > innerWidth,
    };
  })()`);
  check('窄屏原文预览完整可见不横向溢出', narrow.canvas && narrow.displayWidth > 100 && Math.abs(narrow.displayWidth - narrow.drawerWidth) < 80 && !narrow.overflowX, JSON.stringify(narrow));
  await screenshot('pdf-preview-420.png');

  const appErrors = browserErrors.filter((error) => !/favicon|React Devtools|Download the React/i.test(error));
  check('控制台无应用级错误', appErrors.length === 0, appErrors.join(' | ').slice(0, 300));
} catch (error) {
  failures.push(String(error.message ?? error));
  console.error(error);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  await server?.close();
}

console.log(failures.length ? `FAILURES: ${failures.join(' / ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
