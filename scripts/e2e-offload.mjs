// 本机 agent 端到端：四个板块各自的入口 → 发任务 → 模拟 agent 写进度与产物 → 检查 → 接受（讲义：撤销 / 返工）。
// 无头浏览器点不了文件夹选择器，这里用浏览器私有文件系统（OPFS）的真目录句柄登记一个「本地文件夹」工作区，
// 读写走的是与真实文件夹同一套 FileSystemDirectoryHandle 接口。
// 跑法：node scripts/e2e-offload.mjs。截图进 docs/evidence/。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

const DEMO_NOTE = 'notes/2.1-列空间中的最近点.md';
const demoNote = readFileSync(resolve('content/demo/linear-algebra', DEMO_NOTE), 'utf8');
const demoGraph = readFileSync(resolve('content/demo/linear-algebra/graph.json'), 'utf8');
const demoAnswer = readFileSync(resolve('content/demo/linear-algebra/explore/fragments.md'), 'utf8').replace(/^---[\s\S]*?---\n/, '');
const VIZ_PLAN = {
  title: '投影误差垂直于直线',
  tool: 'D3.js',
  whyTool: '平面几何',
  see: '误差线与直线垂直',
  controls: [{ key: 't', name: '候选点参数 t', min: -2, max: 2, step: 0.1, value: 0.5, unit: '', effect: '候选点沿直线移动' }],
  steps: [],
  facts: [],
  caveat: '',
  explain: ['一段阐释'],
};
const VIZ_CORE = `vein.onDraw((params) => {
  vein.stage.innerHTML = '';
  d3.select(vein.stage).append('svg').attr('width', 200).attr('height', 200).append('circle').attr('cx', 100).attr('cy', 100).attr('r', 20 + params.t * 5);
});`;
const MIND_DOC = {
  title: '列空间中的最近点',
  root: {
    id: 'root',
    text: '最近点',
    kids: [
      { id: 'a', text: '法方程', band: 0, src: `${DEMO_NOTE}#法方程`, kids: [] },
      { id: 'b', text: '编造', band: 1, src: 'notes/不存在.md#x', kids: [] },
    ],
  },
};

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
  const drawerText = () => evaluate(`document.querySelector('.offload-drawer')?.innerText ?? ''`);
  const panelText = drawerText;
  const openDrawer = async (selector) => {
    await waitFor(`document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await waitFor(`document.querySelector('.offload-drawer .desk-panel')`);
    await sleep(200);
  };
  const closeDrawer = async () => {
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.offload-drawer')`);
  };
  const createdJobId = async () => {
    await waitFor(`document.querySelector('.offload-launch code')`);
    const all = await evaluate(`[...document.querySelectorAll('.offload-launch code')].map((c) => c.textContent).join('\\n')`);
    return /\.vein\/jobs\/(j[\w-]+)\/TASK\.md/.exec(all)?.[1] ?? null;
  };
  const waitButton = (text, ms = 12000) => waitFor(`[...document.querySelectorAll('.offload-drawer button')].some((b) => b.textContent.trim() === ${JSON.stringify(text)} || b.textContent.includes(${JSON.stringify(text)}))`, ms);
  const done = (note = '完成') => JSON.stringify({ state: 'done', steps: [{ title: '做完', done: true }], note, updatedAt: new Date().toISOString() });

  await send('Page.enable');
  await send('Runtime.enable');

  // 1. 示例工作区（不是文件夹）：入口在工具栏，面板只给说明
  await navigate('/workspace');
  await openDrawer('.ws-toolbar .offload-entry');
  check('工作台工具栏有「本机 agent」入口', true);
  check('非文件夹工作区：说明只对本地文件夹开放', (await drawerText()).includes('只对「本地文件夹」工作区开放'));
  await closeDrawer();
  check('AI 框里不再有本机 agent 标签', !(await evaluate(`document.body.innerText.includes('本机 agent') && [...document.querySelectorAll('.dock-tabs button')].some((b) => b.textContent.includes('本机'))`)));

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

  // 3. 工作台：发讲义任务
  await openDrawer('.ws-toolbar .offload-entry');
  check('工作台抽屉有讲义 / 其他两类', (await drawerText()).includes('讲义') && (await drawerText()).includes('其他'));
  await setValue('.offload-drawer textarea', '投影：投影');
  const setExec = await evaluate(`(() => { const s = [...document.querySelectorAll('.offload-drawer select')].find((x) => [...x.options].some((o) => o.value === 'claude')); if (!s) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'claude'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  check('选执行者 Claude Code', setExec);
  check('执行者里有 DeepSeek Harness', await evaluate(`[...document.querySelectorAll('.offload-drawer option')].some((o) => o.value === 'dsh')`));
  check('目录预览出 1 讲', (await panelText()).includes('共 1 讲'));
  await clickText('.offload-drawer button', '发出任务');
  const jobId = await createdJobId();
  const cmd = await evaluate(`document.querySelector('.offload-launch code').textContent`);
  check('给出可复制的启动命令', cmd.startsWith('claude "读 .vein/jobs/') && Boolean(jobId), cmd);
  const task = await folderRead(`.vein/jobs/${jobId}/TASK.md`);
  check('任务包写进文件夹：TASK.md', Boolean(task?.includes('out/notes/投影.md')));
  check('任务包写进文件夹：prompt.md', ((await folderRead(`.vein/jobs/${jobId}/prompt.md`)) ?? '').length > 1000);
  check('初始状态是等待', (await panelText()).includes('等待 agent 开工'));
  await screenshot('offload-waiting-1366.png');

  // 4. 模拟 agent：进行中
  await agentWrite({ [`.vein/jobs/${jobId}/status.json`]: JSON.stringify({ state: 'running', steps: [{ title: '读资料', done: true }, { title: '写「投影」', done: false }], note: '正在写第 1 讲', updatedAt: new Date().toISOString() }) });
  await waitFor(`document.querySelector('.offload-drawer')?.innerText.includes('进行中 · 1/2')`, 9000);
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
  await waitButton('全部接受（2 个文件）');
  const delivered = await panelText();
  check('完成后列出 2 个可接受文件（REPORT 与 tmp 不算）', delivered.includes('交付：2 个文件'));
  check('交付后启动说明自动收起', await evaluate(`!document.querySelector('.offload-launch').open`));
  check('合格讲义标「通过」、缺栏目的标出问题数', delivered.includes('通过') && /\d+ 处问题/.test(delivered));
  await screenshot('offload-delivered-1366.png');

  // 6. 全部接受 → 文件进工作区、文件栏刷新
  await clickText('.offload-drawer button', '全部接受');
  await waitButton('撤销接受');
  check('接受后写进工作区：notes/投影.md', (await folderRead('notes/投影.md')) === GOOD_LESSON);
  check('接受后覆盖旧讲', ((await folderRead('notes/旧讲.md')) ?? '').includes('只有正文'));
  check('REPORT.md 不进工作区', (await folderRead('REPORT.md')) === null);
  await waitFor(`document.querySelector('.ws-tree')?.innerHTML.includes('投影')`);
  check('文件栏刷新出新讲义', true);
  await waitFor(`document.querySelector('.ws-main')?.innerText.includes('只有正文')`);
  check('打开着的讲义被覆盖后，阅读器显示新内容', true);

  // 6b. 整页重载：内存里的快照没了，撤销备份在任务目录的 undo/ 里，重开面板照样能撤销
  check('撤销备份落在任务目录', Boolean(await folderRead(`.vein/jobs/${jobId}/undo/index.json`)));
  await closeDrawer();
  await send('Page.reload');
  await sleep(500);
  await waitFor(`document.readyState === 'complete' && document.querySelector('.ws-tree .ft-list li')`);
  await openDrawer('.ws-toolbar .offload-entry');
  await waitButton('撤销接受');
  check('刷新页面后仍能撤销', true);

  // 7. 撤销（用的是从硬盘读回的备份）
  await clickText('.offload-drawer button', '撤销接受');
  await waitFor(`![...document.querySelectorAll('.offload-drawer button')].some((b) => b.textContent.includes('撤销接受'))`);
  check('撤销：新文件删掉', (await folderRead('notes/投影.md')) === null);
  check('撤销：旧讲恢复原文', (await folderRead('notes/旧讲.md')) === '# 旧讲\n');
  check('撤销后备份删掉', (await folderRead(`.vein/jobs/${jobId}/undo/index.json`)) === null);
  await sleep(600);
  const reader = await evaluate(`document.querySelector('.ws-main')?.innerText ?? ''`);
  check('撤销后阅读器不报 Failed to fetch、显示原文', !reader.includes('Failed to fetch') && !reader.includes('只有正文') && reader.includes('旧讲'), reader.slice(0, 80));

  // 8. 返工
  await setValue('.offload-drawer textarea', '旧讲补齐四个栏目');
  await clickText('.offload-drawer button', '返工');
  await waitFor(`document.querySelector('.offload-drawer')?.innerText.includes('等待 agent 开工')`);
  const reworked = await folderRead(`.vein/jobs/${jobId}/TASK.md`);
  check('返工意见追加进 TASK.md', Boolean(reworked?.includes('## 返工（第 2 轮）') && reworked.includes('> 旧讲补齐四个栏目')));
  check('返工附上程序检查出的问题', Boolean(reworked?.includes('notes/旧讲.md：')));

  // 9. 窄屏：抽屉贴底、不溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(400);
  const narrow = await evaluate(`(() => { const p = document.querySelector('.offload-drawer').getBoundingClientRect(); return { left: p.left, right: p.right, vw: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }; })()`);
  check('窄屏抽屉不溢出', narrow.left >= 0 && narrow.right <= narrow.vw + 1 && !narrow.overflow, JSON.stringify(narrow));
  await screenshot('offload-rework-420.png');
  await send('Emulation.clearDeviceMetricsOverride');
  await closeDrawer();

  // 其余三个板块要用到示例讲义与知识节点
  await agentWrite({ [DEMO_NOTE]: demoNote, 'graph.json': demoGraph });

  // 9b. 「其他」任务交了 graph.json：交付清单点名核心文件，第一次点接受只亮确认，第二次才写；撤销恢复原图
  await openDrawer('.ws-toolbar .offload-entry');
  await clickText('.offload-drawer button', '新任务');
  await clickText('.offload-kinds button', '其他');
  await setValue('.offload-drawer textarea', '统一术语，修订后的图谱按原路径交付');
  await clickText('.offload-drawer button', '发出任务');
  const freeId = await createdJobId();
  await agentWrite({
    [`.vein/jobs/${freeId}/out/graph.json`]: '{"nodes":[],"relations":[]}',
    [`.vein/jobs/${freeId}/out/REPORT.md`]: '改了图谱。',
    [`.vein/jobs/${freeId}/status.json`]: done(),
  });
  await waitButton('全部接受（1 个文件）');
  check('交付清单点名覆盖核心文件', (await drawerText()).includes('覆盖核心文件'));
  await clickText('.offload-drawer button', '全部接受');
  await waitButton('确认写入核心文件');
  check('第一次点接受只亮确认、不写文件', (await drawerText()).includes('四个板块都从它们读') && (await folderRead('graph.json')) === demoGraph);
  await screenshot('offload-core-confirm-1366.png');
  await clickText('.offload-drawer button', '确认写入核心文件');
  await waitButton('撤销接受');
  check('确认后才写入 graph.json', (await folderRead('graph.json')) === '{"nodes":[],"relations":[]}');
  await clickText('.offload-drawer button', '撤销接受');
  await waitFor(`![...document.querySelectorAll('.offload-drawer button')].some((b) => b.textContent.includes('撤销接受'))`);
  check('撤销恢复原图谱', (await folderRead('graph.json')) === demoGraph);
  await closeDrawer();

  // 10. 实验室：任务类型固定为可视化；agent 只交计划与核心，知脉组装预览页；接受后直接在实验室打开
  await navigate(`/lab?ws=${encodeURIComponent(WS_ID)}`);
  await openDrawer('.lab-corner .offload-entry');
  check('实验室抽屉只有可视化，没有讲义', (await drawerText()).includes('想看懂什么') && !(await drawerText()).includes('目录（一行一讲'));
  await setValue('.offload-drawer input:not([type])', '投影误差为什么垂直于直线');
  await clickText('.offload-drawer button', '发出任务');
  const vizId = await createdJobId();
  check('可视化任务包要求交 core.js 与 plan.json', ((await folderRead(`.vein/jobs/${vizId}/TASK.md`)) ?? '').includes('out/viz/core.js'));
  await agentWrite({
    [`.vein/jobs/${vizId}/out/viz/plan.json`]: JSON.stringify(VIZ_PLAN),
    [`.vein/jobs/${vizId}/out/viz/core.js`]: VIZ_CORE,
    [`.vein/jobs/${vizId}/status.json`]: JSON.stringify({ state: 'running', steps: [{ title: '写核心', done: true }, { title: '自测', done: false }], note: '自测中', updatedAt: new Date().toISOString() }),
  });
  for (let i = 0; i < 60 && !(await folderRead(`.vein/jobs/${vizId}/preview.html`)); i++) await sleep(250);
  const preview = await folderRead(`.vein/jobs/${vizId}/preview.html`);
  check('进行中时组装出预览页（模板壳 + agent 的核心）', Boolean(preview?.includes('vein.onDraw') && preview.includes('<!doctype html')));
  await agentWrite({ [`.vein/jobs/${vizId}/out/REPORT.md`]: '自测通过。', [`.vein/jobs/${vizId}/status.json`]: done() });
  await waitButton('接受');
  check('可视化检查通过', (await drawerText()).includes('程序检查全部通过'));
  await screenshot('offload-lab-1366.png');
  await clickText('.offload-drawer button', '接受');
  await waitFor(`location.search.includes('run=')`);
  await waitFor(`document.querySelector('.lab-bar-name')?.textContent.includes(${JSON.stringify(VIZ_PLAN.title)})`);
  check('接受后实验室打开这张可视化', true);
  await sleep(800);
  check('实验室会话历史记下这一条', ((await folderRead('.vein/lab/threads.json')) ?? '').includes('gen:'));
  // 实验打开后顶栏只留视图操作（e2e-lab-fit 的规矩），入口只在实验室首页
  check('打开的实验顶栏不放入口', await evaluate(`!document.querySelector('.lab-bar-end .offload-entry')`));

  // 11. 关联探索：交付讲义体 Markdown + 图块；接受后登记进本页的对话历史并打开
  await navigate(`/connection?ws=${encodeURIComponent(WS_ID)}`);
  await openDrawer('.cx-head-end .offload-entry');
  check('关联探索抽屉有模式选择', await evaluate(`[...document.querySelectorAll('.offload-drawer option')].some((o) => o.value === 'meta')`));
  await setValue('.offload-drawer textarea', '最小二乘、点到平面、异面直线的最短距离是同一个问题吗');
  await clickText('.offload-drawer button', '发出任务');
  const cxId = await createdJobId();
  await agentWrite({ [`.vein/jobs/${cxId}/out/explore/answer.md`]: demoAnswer, [`.vein/jobs/${cxId}/out/REPORT.md`]: '写完了。', [`.vein/jobs/${cxId}/status.json`]: done() });
  await waitButton('接受');
  await clickText('.offload-drawer button', '接受');
  await waitFor(`document.querySelector('.offload-drawer')?.innerText.includes('已收进对话历史')`);
  await waitFor(`document.querySelector('.cx')?.innerText.includes('三种最短距离，同一个垂直条件')`);
  check('接受后关联探索打开这条对话', true);
  await sleep(1200);
  check('对话由本页写回 .vein/explore/threads.json', ((await folderRead('.vein/explore/threads.json')) ?? '').includes('三种最短距离'));
  await closeDrawer();

  // 12. 图谱：没有导图时空状态也有入口；接受写 maps/mind.json 并重读
  await navigate(`/atlas?ws=${encodeURIComponent(WS_ID)}`);
  await openDrawer('.atlas-offload .offload-entry');
  check('图谱抽屉是导图任务', (await drawerText()).includes('要求（可空）'));
  await clickText('.offload-drawer button', '发出任务');
  const mindId = await createdJobId();
  await agentWrite({ [`.vein/jobs/${mindId}/out/maps/mind.json`]: JSON.stringify(MIND_DOC), [`.vein/jobs/${mindId}/out/REPORT.md`]: '导图做完。', [`.vein/jobs/${mindId}/status.json`]: done() });
  await waitButton('接受');
  await clickText('.offload-drawer button', '接受');
  await waitFor(`document.body.innerText.includes('选一张图')`);
  check('接受后图谱重读出导图', true);
  const mind = JSON.parse((await folderRead('maps/mind.json')) ?? '{}');
  check('maps/mind.json 写入且编造的出处被删', mind.root?.text === '最近点' && !JSON.stringify(mind).includes('不存在.md'));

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
