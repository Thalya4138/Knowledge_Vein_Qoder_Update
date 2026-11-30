// 外挂任务面板端到端：本地文件夹工作区 → 发任务 → 模拟 agent 写进度与产物 → 检查 → 全部接受 → 撤销 → 返工。
// 无头浏览器点不了文件夹选择器，这里用浏览器私有文件系统（OPFS）的真目录句柄登记一个「本地文件夹」工作区，
// 读写走的是与真实文件夹同一套 FileSystemDirectoryHandle 接口。
// 跑法：node scripts/e2e-offload.mjs。截图进 docs/evidence/。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chromium browser found');
const PORT = 4188;
const CDP_PORT = 9352;
// 与真实流程一致：扫描时工作区 id 取 local:<文件夹名>
const WS_ID = 'local:vein-e2e';
const EVIDENCE = resolve('docs/evidence');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const GOOD_LESSON = `# 投影

## 投影

> [!problem] 问题探讨
> 一个问题。

正文。

> [!focus] 本节聚焦
> 要点。

> [!training] 思维训练
> 训练。

> [!exercise] 练习与应用
> 练习。
`;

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

const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
await server.listen();

const profile = mkdtempSync(join(tmpdir(), 'vein-offload-'));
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
let send;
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
  send = (method, params = {}) => new Promise((done, fail) => {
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
  const waitFor = async (expression, ms = 12000) => {
    for (let i = 0; i < ms / 100; i++) {
      if (await evaluate(`Boolean(${expression})`)) return true;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const navigate = async (path) => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}${path}` });
    await waitFor(`location.pathname + location.search === ${JSON.stringify(path)} && document.readyState === 'complete'`);
  };
  const clickAt = async (selector) => {
    const r = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!r) throw new Error(`no element ${selector}`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
  };
  const clickText = (selector, text) =>
    evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true; })()`);
  const setValue = (selector, value) =>
    evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      return true;
    })()`);
  // 页面里操作 OPFS 里的「文件夹」：模拟 agent 写文件、读回工作区文件
  const OPFS = `const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('vein-e2e', { create: true });
    const dirOf = async (parts, create) => { let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create }); return d; };
    const put = async (path, text) => { const ps = path.split('/'); const d = await dirOf(ps.slice(0, -1), true); const w = await (await d.getFileHandle(ps.at(-1), { create: true })).createWritable(); await w.write(text); await w.close(); };
    const get = async (path) => { try { const ps = path.split('/'); const d = await dirOf(ps.slice(0, -1), false); return await (await (await d.getFileHandle(ps.at(-1))).getFile()).text(); } catch { return null; } };`;
  const agentWrite = (files) => evaluate(`(async () => { ${OPFS} for (const [p, t] of Object.entries(${JSON.stringify(files)})) await put(p, t); return true; })()`);
  const folderRead = (path) => evaluate(`(async () => { ${OPFS} return await get(${JSON.stringify(path)}); })()`);
  const panelText = () => evaluate(`document.querySelector('.desk-panel')?.innerText ?? ''`);

  await send('Page.enable');
  await send('Runtime.enable');

  // 1. 示例工作区（不是文件夹）：面板只给说明
  await navigate('/workspace');
  await waitFor(`document.querySelector('#dock-input')`);
  await clickAt('#dock-input');
  await waitFor(`document.querySelector('.dock-tabs')`);
  check('AI 框有「本机 agent」标签', await clickText('.dock-tabs button', '本机 agent'));
  await sleep(200);
  check('非文件夹工作区：说明只能用在本地文件夹', (await panelText()).includes('只能用在「本地文件夹」工作区'));

  // 2. 用 OPFS 目录句柄登记一个本地文件夹工作区
  const registered = await evaluate(`(async () => {
    const opfs = await navigator.storage.getDirectory();
    try { await opfs.removeEntry('vein-e2e', { recursive: true }); } catch {}
    ${OPFS}
    await put('notes/旧讲.md', '# 旧讲\\n');
    const db = await new Promise((ok, no) => { const r = indexedDB.open('vein-workspaces'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction(['workspaces', 'handles'], 'readwrite');
    tx.objectStore('workspaces').put({ id: '${WS_ID}', name: 'E2E 文件夹', glyph: 'E', origin: 'folder', folders: [] });
    tx.objectStore('handles').put({ id: '${WS_ID}', handle: root });
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    return true;
  })()`);
  check('登记 OPFS 文件夹工作区', registered);
  await navigate(`/workspace?ws=${WS_ID}`);
  await waitFor(`document.querySelector('.ws-tree .ft-list li')`);
  check('文件栏读出文件夹里的讲义', true);

  // 3. 发任务
  await clickAt('#dock-input');
  await waitFor(`document.querySelector('.dock-tabs')`);
  await clickText('.dock-tabs button', '本机 agent');
  await waitFor(`document.querySelector('.desk-panel.offload')`);
  await setValue('.desk-panel.offload textarea', '投影：投影');
  const execSelect = `.desk-panel.offload label.desk-field:last-of-type select`;
  const setExec = await evaluate(`(() => { const s = [...document.querySelectorAll('.desk-panel.offload select')].find((x) => [...x.options].some((o) => o.value === 'claude')); if (!s) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'claude'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  check('选执行者 Claude Code', setExec);
  void execSelect;
  check('目录预览出 1 讲', (await panelText()).includes('共 1 讲'));
  await clickText('.desk-panel.offload button', '发出任务');
  await waitFor(`document.querySelector('.offload-launch code')`);
  const cmd = await evaluate(`document.querySelector('.offload-launch code').textContent`);
  const jobId = /\.vein\/jobs\/(j[\w-]+)\/TASK\.md/.exec(cmd)?.[1];
  check('给出可复制的启动命令', cmd.startsWith('claude "读 .vein/jobs/') && Boolean(jobId), cmd);
  const task = await folderRead(`.vein/jobs/${jobId}/TASK.md`);
  check('任务包写进文件夹：TASK.md', Boolean(task?.includes('out/notes/投影.md')));
  check('任务包写进文件夹：prompt.md', ((await folderRead(`.vein/jobs/${jobId}/prompt.md`)) ?? '').length > 1000);
  check('初始状态是等待', (await panelText()).includes('等待 agent 开工'));
  await screenshot('offload-waiting-1366.png');

  // 4. 模拟 agent：进行中
  await agentWrite({ [`.vein/jobs/${jobId}/status.json`]: JSON.stringify({ state: 'running', steps: [{ title: '读资料', done: true }, { title: '写「投影」', done: false }], note: '正在写第 1 讲', updatedAt: new Date().toISOString() }) });
  await waitFor(`document.querySelector('.desk-panel')?.innerText.includes('进行中 · 1/2')`, 9000);
  check('面板轮询到进度 1/2', true);
  check('显示 agent 的当前说明', (await panelText()).includes('正在写第 1 讲'));

  // 5. 交付：一个合格、一个缺栏目
  await agentWrite({
    [`.vein/jobs/${jobId}/out/notes/投影.md`]: GOOD_LESSON,
    [`.vein/jobs/${jobId}/out/notes/旧讲.md`]: '# 旧讲\n\n## 旧讲\n\n只有正文。\n',
    [`.vein/jobs/${jobId}/out/REPORT.md`]: '做了两讲；旧讲没写栏目。',
    [`.vein/jobs/${jobId}/tmp/x.py`]: 'print(1)',
    [`.vein/jobs/${jobId}/status.json`]: JSON.stringify({ state: 'done', steps: [{ title: '读资料', done: true }, { title: '写「投影」', done: true }], note: '完成', updatedAt: new Date().toISOString() }),
  });
  await waitFor(`[...document.querySelectorAll('.desk-panel button')].some((b) => b.textContent.includes('全部接受（2 个文件）'))`, 12000);
  const delivered = await panelText();
  check('完成后列出 2 个可接受文件（REPORT 与 tmp 不算）', delivered.includes('交付：2 个文件'));
  check('交付后启动说明自动收起', await evaluate(`!document.querySelector('.offload-launch').open`));
  check('合格讲义标「通过」、缺栏目的标出问题数', delivered.includes('通过') && /\d+ 处问题/.test(delivered));
  await screenshot('offload-delivered-1366.png');

  // 6. 全部接受 → 文件进工作区、文件栏刷新
  await clickText('.desk-panel button', '全部接受');
  await waitFor(`[...document.querySelectorAll('.desk-panel button')].some((b) => b.textContent.includes('撤销接受'))`);
  check('接受后写进工作区：notes/投影.md', (await folderRead('notes/投影.md')) === GOOD_LESSON);
  check('接受后覆盖旧讲', ((await folderRead('notes/旧讲.md')) ?? '').includes('只有正文'));
  check('REPORT.md 不进工作区', (await folderRead('REPORT.md')) === null);
  await waitFor(`document.querySelector('.ws-tree')?.innerHTML.includes('投影')`);
  check('文件栏刷新出新讲义', true);
  await waitFor(`document.querySelector('.ws-main')?.innerText.includes('只有正文')`);
  check('打开着的讲义被覆盖后，阅读器显示新内容', true);

  // 7. 撤销
  await clickText('.desk-panel button', '撤销接受');
  await waitFor(`![...document.querySelectorAll('.desk-panel button')].some((b) => b.textContent.includes('撤销接受'))`);
  check('撤销：新文件删掉', (await folderRead('notes/投影.md')) === null);
  check('撤销：旧讲恢复原文', (await folderRead('notes/旧讲.md')) === '# 旧讲\n');
  await sleep(600);
  const reader = await evaluate(`document.querySelector('.ws-main')?.innerText ?? ''`);
  check('撤销后阅读器不报 Failed to fetch、显示原文', !reader.includes('Failed to fetch') && !reader.includes('只有正文') && reader.includes('旧讲'), reader.slice(0, 80));

  // 8. 返工
  await setValue('.desk-panel.offload textarea', '旧讲补齐四个栏目');
  await clickText('.desk-panel button', '返工');
  await waitFor(`document.querySelector('.desk-panel')?.innerText.includes('等待 agent 开工')`);
  const reworked = await folderRead(`.vein/jobs/${jobId}/TASK.md`);
  check('返工意见追加进 TASK.md', Boolean(reworked?.includes('## 返工（第 2 轮）') && reworked.includes('> 旧讲补齐四个栏目')));
  check('返工附上程序检查出的问题', Boolean(reworked?.includes('notes/旧讲.md：')));

  // 9. 窄屏
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(300);
  // 窄屏下文件栏是盖在页面上的抽屉：先收起，截到的才是面板
  await evaluate(`document.querySelector('.ws-tree .collapse-btn')?.click()`);
  await sleep(300);
  const narrow = await evaluate(`(() => { const p = document.querySelector('.desk-panel.offload').getBoundingClientRect(); return { right: p.right, vw: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }; })()`);
  check('窄屏面板不溢出', narrow.right <= narrow.vw + 1 && !narrow.overflow, JSON.stringify(narrow));
  await screenshot('offload-rework-420.png');

  const appErrors = browserErrors.filter((e) => !/favicon|React Devtools|Download the React/i.test(e));
  check('控制台无应用级错误', appErrors.length === 0, appErrors.join(' | ').slice(0, 300));
} catch (e) {
  failures.push(String(e.message ?? e));
  console.error(e);
} finally {
  try { await send?.('Browser.close'); } catch {}
  try { ws?.close(); } catch {}
  chrome.kill();
  await server.close();
}

async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(EVIDENCE, name), Buffer.from(data, 'base64'));
  console.log(`截图 ${name}`);
}

console.log(failures.length ? `FAILURES: ${failures.join(' / ')}` : 'ALL PASS');
process.exit(failures.length ? 1 : 0);
