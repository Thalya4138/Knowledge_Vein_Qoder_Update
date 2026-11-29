import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((path) => existsSync(path));
if (!CHROME) throw new Error('No Chromium browser found');

const PORT = 4189;
const CDP_PORT = 9353;
const EVIDENCE = resolve('docs/evidence');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const filesIn = (dir) => readdirSync(dir).filter((name) => !name.startsWith('.'));

const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'vein-resource-download-'));
const downloads = mkdtempSync(join(tmpdir(), 'vein-resource-downloads-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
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
  for (let attempt = 0; attempt < 60 && !target; attempt++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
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
  const downloadEvents = [];
  const requests = [];
  const browserErrors = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Page.downloadWillBegin') downloadEvents.push(message.params);
    if (message.method === 'Browser.downloadProgress' && message.params.state === 'completed') {
      downloadEvents.push(message.params);
    }
    if (message.method === 'Network.requestWillBeSent') {
      requests.push({ url: message.params.request.url, method: message.params.request.method });
    }
    if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      browserErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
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
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const click = async (expression) => {
    await evaluate(`(() => { const el = ${expression}; if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); })()`);
    await sleep(350);
    const point = await evaluate(`(() => {
      const el = ${expression};
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!point) throw new Error(`Click target not found: ${expression}`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Network.setBlockedURLs', { urls: ['*ocw.mit.edu/*', '*youtube.com/*'] });

  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/workspace?ws=linear-algebra&file=note-2-1` });
  await waitFor(`document.readyState === 'complete' && document.querySelector('button.nr-res')`);
  await sleep(500);

  const readTab = await evaluate(`(() => {
    const a = [...document.querySelectorAll('a')].find((el) => el.textContent.includes('新标签页打开') || el.textContent.includes('Open in new tab'));
    if (!a) return null;
    const url = new URL(a.href);
    return { href: a.href, pathname: url.pathname, ws: url.searchParams.get('ws'), file: url.searchParams.get('file'), view: url.searchParams.get('view'), target: a.target };
  })()`);
  check('阅读视图新标签页打开站内讲义', Boolean(readTab && readTab.pathname === '/workspace' && readTab.ws === 'linear-algebra' && readTab.file === 'note-2-1' && !readTab.view && readTab.target === '_blank'), JSON.stringify(readTab));

  const knownTargets = new Set((await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).map((item) => item.id));
  const beforeOpenTab = filesIn(downloads).length;
  await click(`[...document.querySelectorAll('a')].find((el) => el.textContent.includes('新标签页打开') || el.textContent.includes('Open in new tab'))`);
  let openedTab = null;
  for (let i = 0; i < 60 && !openedTab; i++) {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    openedTab = list.find((item) => item.type === 'page' && !knownTargets.has(item.id) && item.url.startsWith(`http://127.0.0.1:${PORT}/workspace?`)) ?? null;
    if (!openedTab) await sleep(100);
  }
  const openedUrl = openedTab ? new URL(openedTab.url) : null;
  check('点击新标签页不下载并进入站内阅读页', Boolean(openedUrl && openedUrl.searchParams.get('file') === 'note-2-1' && !openedUrl.searchParams.get('view')) && filesIn(downloads).length === beforeOpenTab, openedTab?.url ?? '未打开新标签页');
  if (openedTab) await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${openedTab.id}`);

  const requestsBeforeCard = requests.length;
  const beforeCard = filesIn(downloads).length;
  await click(`[...document.querySelectorAll('button.nr-res')].find((el) => el.textContent.includes('Lecture 15')) ?? document.querySelector('button.nr-res')`);
  await waitFor(`document.querySelector('.nr-drawer')`);
  await sleep(1200);
  const afterCard = filesIn(downloads).length;
  const cardRequests = requests.slice(requestsBeforeCard);
  check('点击资源卡不下载讲义', afterCard === beforeCard && downloadEvents.length === 0, JSON.stringify({ beforeCard, afterCard, downloadEvents, cardRequests }));

  const action = await evaluate(`(() => {
    const a = [...document.querySelectorAll('.nr-drawer a')].find((el) => el.textContent.includes('课程页'));
    return a ? { href: a.href, text: a.textContent.trim(), target: a.target } : null;
  })()`);
  check('抽屉课程页动作存在', Boolean(action), JSON.stringify(action));

  const beforeAction = filesIn(downloads).length;
  const requestsBeforeAction = requests.length;
  if (action) {
    await click(`[...document.querySelectorAll('.nr-drawer a')].find((el) => el.textContent.includes('课程页'))`);
    await sleep(1800);
  }
  const afterAction = filesIn(downloads).length;
  const actionRequests = requests.slice(requestsBeforeAction);
  check('点击课程页动作不下载讲义', afterAction === beforeAction && downloadEvents.length === 0, JSON.stringify({ beforeAction, afterAction, downloadEvents, actionRequests }));
  check('课程页动作新标签打开', action?.target === '_blank', JSON.stringify(action));

  const suspicious = actionRequests.filter(({ url }) => url.startsWith('blob:') || /\.md(?:\?|$)/i.test(url));
  check('课程页动作不产生 blob/Markdown 下载请求', suspicious.length === 0, JSON.stringify(suspicious));

  await evaluate(`document.querySelector('.nr-drawer-close')?.click()`);
  await waitFor(`!document.querySelector('.nr-drawer')`);
  await click(`[...document.querySelectorAll('button')].find((el) => el.textContent.trim() === '源文件' || el.textContent.trim() === 'Source')`);
  await waitFor(`new URLSearchParams(location.search).get('view') === 'source'`);
  await waitFor(`[...document.querySelectorAll('a')].some((el) => (/新标签页打开|Open in new tab/).test(el.textContent) && new URL(el.href).searchParams.get('view') === 'source')`);
  const sourceTab = await evaluate(`(() => {
    const a = [...document.querySelectorAll('a')].find((el) => el.textContent.includes('新标签页打开') || el.textContent.includes('Open in new tab'));
    if (!a) return null;
    const url = new URL(a.href);
    return { href: a.href, pathname: url.pathname, ws: url.searchParams.get('ws'), file: url.searchParams.get('file'), view: url.searchParams.get('view'), target: a.target };
  })()`);
  check('源文件视图新标签页仍打开站内页面', Boolean(sourceTab && sourceTab.pathname === '/workspace' && sourceTab.ws === 'linear-algebra' && sourceTab.file === 'note-2-1' && sourceTab.view === 'source' && sourceTab.target === '_blank'), JSON.stringify(sourceTab));

  const { writeFileSync } = await import('node:fs');
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(EVIDENCE, 'resource-download-regression.png'), Buffer.from(data, 'base64'));

  const appErrors = browserErrors.filter((error) => !/favicon|React Devtools|Download the React|net::ERR_FAILED/i.test(error));
  check('控制台无应用级错误', appErrors.length === 0, appErrors.join(' | ').slice(0, 300));
} catch (error) {
  failures.push(String(error.message ?? error));
  console.error(error);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  await server.close();
}

console.log(failures.length ? `FAILURES: ${failures.join(' / ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
