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

const PORT = 4188;
const CDP_PORT = 9352;
const EVIDENCE = resolve('docs/evidence');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const closeBrowserOn = async (port) => {
  try {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const socket = new WebSocket(webSocketDebuggerUrl);
    await new Promise((ok, fail) => {
      socket.onopen = ok;
      socket.onerror = fail;
    });
    socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(800);
    return true;
  } catch {
    return false;
  }
};

await closeBrowserOn(CDP_PORT);
const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
await server.listen();

const profile = mkdtempSync(join(tmpdir(), 'vein-history-close-'));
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
const browserErrors = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

let socket;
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

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', fail, { once: true });
  });

  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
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
    const id = ++sequence;
    pending.set(id, { resolve: done, reject: fail });
    socket.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    let result;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        break;
      } catch (error) {
        if (attempt < 25 && /navigated or closed|Cannot find context|context was destroyed/.test(String(error.message))) {
          await sleep(200);
          continue;
        }
        throw error;
      }
    }
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };

  const waitFor = async (expression) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };

  const navigate = async (path) => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}${path}` });
    await waitFor(`location.pathname + location.search === ${JSON.stringify(path)} && document.readyState === 'complete'`);
  };

  const viewport = async (width, height, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await sleep(200);
  };

  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(EVIDENCE, name), Buffer.from(data, 'base64'));
    console.log(`截图 ${name}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');

  const scenarios = [
    {
      name: 'connection',
      path: '/connection?ws=linear-algebra',
      panel: '.cx-history',
      close: '.cx-history-close',
      open: `[...document.querySelectorAll('.cx-head-end button')].find((button) => button.textContent.includes('历史'))`,
    },
    {
      name: 'lab',
      path: '/lab?ws=linear-algebra',
      panel: '.lab-history',
      close: '.lab-history-close',
      open: `document.querySelector('.lab-history-btn')`,
    },
  ];

  for (const width of [1366, 420]) {
    await viewport(width, 800, width === 420);
    for (const scenario of scenarios) {
      await navigate(scenario.path);
      await waitFor(`Boolean(${scenario.open})`);
      await evaluate(`${scenario.open}.click()`);
      await waitFor(`Boolean(document.querySelector(${JSON.stringify(scenario.panel)}))`);
      await sleep(350);

      const geometry = await evaluate(`(() => {
        const panel = document.querySelector(${JSON.stringify(scenario.panel)});
        const toggle = ${scenario.open};
        const toggleRect = toggle.getBoundingClientRect();
        const toggleHit = document.elementFromPoint(toggleRect.left + toggleRect.width / 2, toggleRect.top + toggleRect.height / 2);
        const toggleClickable = Boolean(toggleHit && (toggleHit === toggle || toggle.contains(toggleHit)));
        const close = document.querySelector(${JSON.stringify(scenario.close)});
        if (!close) return { exists: false, toggleClickable, toggleHit: toggleHit?.className ?? toggleHit?.tagName };
        const panelRect = panel.getBoundingClientRect();
        const rect = close.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          exists: true,
          toggleClickable,
          topRight: rect.top >= panelRect.top - 1 && rect.top - panelRect.top < 24 && rect.right <= panelRect.right + 1 && panelRect.right - rect.right < 24,
          clickable: Boolean(hit && (hit === close || close.contains(hit))),
          label: close.getAttribute('aria-label'),
          clickX: rect.left + rect.width / 2,
          clickY: rect.top + rect.height / 2,
        };
      })()`);

      const prefix = `${scenario.name}-${width}`;
      console.log(`OBSERVE ${prefix} 原按钮点击命中: ${geometry.toggleHit ?? '可点击'}`);
      await screenshot(`history-overlay-${prefix}.png`);
      const canClose = geometry.toggleClickable || (geometry.exists && geometry.topRight && geometry.clickable && Boolean(geometry.label));
      check(`${prefix} 展开后可再次关闭历史面板`, canClose, JSON.stringify(geometry));
      check(`${prefix} 历史面板有右上角关闭按钮`, geometry.exists && geometry.topRight && geometry.clickable && Boolean(geometry.label), JSON.stringify(geometry));
      if (!geometry.exists) continue;

      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geometry.clickX, y: geometry.clickY, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geometry.clickX, y: geometry.clickY, button: 'left', clickCount: 1 });
      await waitFor(`!document.querySelector(${JSON.stringify(scenario.panel)})`);
      check(`${prefix} 点击×后收起历史面板`, true);
      check(`${prefix} 关闭后历史按钮恢复未展开状态`, await evaluate(`${scenario.open}.getAttribute('aria-expanded') === 'false'`));
      await screenshot(`history-close-${prefix}.png`);
    }
  }

  const appErrors = browserErrors.filter((error) => !/favicon|React Devtools|Download the React/i.test(error));
  check('控制台无应用级错误', appErrors.length === 0, appErrors.join(' | ').slice(0, 300));
} catch (error) {
  failures.push(String(error.message ?? error));
  console.error(error);
} finally {
  try { socket?.close(); } catch {}
  chrome.kill();
  await server.close();
}

console.log(failures.length ? `FAILURES: ${failures.join(' / ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
