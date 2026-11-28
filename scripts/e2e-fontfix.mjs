// 字体修复验收：实验室页面的模型文字 / 问题气泡 / 顶栏名不再使用子集字体。
// 跑法：先起 vite（npm run dev），再 node scripts/e2e-fontfix.mjs。截图进 docs/evidence/。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chromium browser found');

const APP = 'http://localhost:5173/lab?ws=linear-algebra&viz=viz.photosynthesis';
const CDP_PORT = 9351;
const EVIDENCE = 'docs/evidence';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const closeBrowserOn = async (port) => {
  try {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const sock = new WebSocket(webSocketDebuggerUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    sock.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(800);
    return true;
  } catch {
    return false;
  }
};
if (await closeBrowserOn(CDP_PORT)) console.log('关掉了上一次留下的测试浏览器');

const profile = mkdtempSync(join(tmpdir(), 'vein-fontfix-'));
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
  for (let i = 0; i < 60 && !target; i++) {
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
  const browserErrors = [];
  ws.addEventListener('message', (event) => {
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
    const id = ++seq;
    pending.set(id, { resolve: done, reject: fail });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    let result;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        break;
      } catch (e) {
        if (attempt < 25 && /navigated or closed|Cannot find context|context was destroyed/.test(String(e.message))) {
          await sleep(200);
          continue;
        }
        throw e;
      }
    }
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(250);
    }
    throw new Error(`等不到：${expression}`);
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(EVIDENCE, name), Buffer.from(data, 'base64'));
    console.log(`截图 ${name}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: APP });
  await waitFor(`document.querySelector('.lab-bar-ask')`);
  await sleep(1500);

  const barName = await evaluate(`getComputedStyle(document.querySelector('.lab-bar-name')).fontFamily`);
  const barAsk = await evaluate(`getComputedStyle(document.querySelector('.lab-bar-ask')).fontFamily`);
  check('.lab-bar-name 不用 Vein 子集字体', !barName.includes('Vein'), barName);
  check('.lab-bar-ask 不用 Vein 子集字体', !barAsk.includes('Vein'), barAsk);

  const rules = await evaluate(`(() => {
    const found = {};
    for (const sheet of document.styleSheets) {
      let list;
      try { list = sheet.cssRules; } catch { continue; }
      for (const r of list) {
        if (r.selectorText === '.lab-gen-plan') found.plan = r.style.fontFamily;
        if (r.selectorText === '.lab-gen .lab-caption') found.caption = r.style.fontFamily;
      }
    }
    return found;
  })()`);
  check('.lab-gen-plan 规则用 --font-ui', rules.plan === 'var(--font-ui)', rules.plan ?? '规则未找到');
  check('.lab-gen .lab-caption 规则用 --font-ui', rules.caption === 'var(--font-ui)', rules.caption ?? '规则未找到');

  await shot('fontfix-1366.png');
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(1200);
  await shot('fontfix-420.png');

  check('控制台无应用级错误', browserErrors.length === 0, browserErrors.slice(0, 3).join(' | '));
  if (failures.length) {
    console.log(`FAILED: ${failures.join(' / ')}`);
    process.exitCode = 1;
  } else {
    console.log('全部通过');
  }
} finally {
  await closeBrowserOn(CDP_PORT);
  chrome.kill();
  if (ws) ws.close();
}