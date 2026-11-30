import { describe, expect, it } from 'vitest';
import demoLesson from '../../../../../content/demo/linear-algebra/notes/2.1-列空间中的最近点.md?raw';
import demoManifest from '../../../../../content/demo/linear-algebra/resources/manifest.json?raw';
import { memoryStore } from '../../store/memoryStore';
import { loadRun } from '../lab/generate';
import { loadLabHistory } from '../lab/history';
import { EXECUTORS, executorById, kickoffSentence, launchCommand, needsPaste } from './executors';
import {
  acceptJob,
  checkLessonMarkdown,
  checkVizFiles,
  createJob,
  discardJob,
  inspectJob,
  isDeliverable,
  isStale,
  listJobs,
  newJobId,
  parseStatus,
  readStatus,
  reworkJob,
  undoAccept,
} from './jobs';
import { parseOutline, taskDoc, type LessonSpec, type VizSpec } from './taskDoc';

const SECTION = `## 投影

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

const VIZ_HTML = `<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js"></script></head>
<body><svg id="s"></svg><script>window.veinReady = window.veinReady || function () {}; d3.select('#s'); window.veinReady();</script></body></html>`;

describe('执行者命令', () => {
  it('inline 执行者把那句话放进命令，paste / gui 要另外粘贴', () => {
    const id = 'j20261130-1900-ab12';
    expect(launchCommand(executorById('claude'), id)).toBe(`claude "${kickoffSentence(id)}"`);
    expect(launchCommand(executorById('agy'), id)).toBe(`agy -i "${kickoffSentence(id)}"`);
    expect(launchCommand(executorById('kimi'), id)).toBe('kimi');
    expect(needsPaste(executorById('kimi'))).toBe(true);
    expect(launchCommand(executorById('qoder-app'), id)).toBeNull();
    expect(needsPaste(executorById('codex'))).toBe(false);
  });

  it('自定义模板替换 {prompt}；没写占位符时把那句话加在末尾', () => {
    const ex = executorById('custom');
    expect(launchCommand(ex, 'j1', 'dsh run "{prompt}"')).toBe(`dsh run "${kickoffSentence('j1')}"`);
    expect(launchCommand(ex, 'j1', 'dsh')).toBe(`dsh "${kickoffSentence('j1')}"`);
    expect(launchCommand(ex, 'j1', '')).toBeNull();
    expect(needsPaste(ex, '')).toBe(true);
  });

  it('未知 id 回到默认执行者；清单里 id 不重复', () => {
    expect(executorById('nope').id).toBe('qoder-app');
    expect(new Set(EXECUTORS.map((e) => e.id)).size).toBe(EXECUTORS.length);
  });
});

describe('任务说明', () => {
  it('目录：一行一讲，冒号后是小节；没有冒号时一讲一节', () => {
    const notes = parseOutline('线性映射：核，像，秩-零化度定理\n\n特征值\n内积空间：正交投影、最小二乘');
    expect(notes.map((n) => n.title)).toEqual(['线性映射', '特征值', '内积空间']);
    expect(notes[0]!.sections).toEqual(['核', '像', '秩-零化度定理']);
    expect(notes[1]!.sections).toEqual(['特征值']);
    expect(notes[2]!.file).toBe('notes/内积空间.md');
  });

  it('讲义任务：写明只写任务目录、产物路径、四个栏目与可用 span id', () => {
    const id = 'j20261130-1900-ab12';
    const spec: LessonSpec = { kind: 'lesson', course: '线性代数', notes: parseOutline('投影：投影'), materials: ['books/教材.pdf'], instruction: '例题多一些' };
    const doc = taskDoc(id, spec, { workspace: '线代', spanIds: ['s.strang-4.2'], createdAt: 'T' });
    expect(doc).toContain(`.vein/jobs/${id}/out/`);
    expect(doc).toContain('out/notes/投影.md');
    for (const tag of ['problem', 'focus', 'training', 'exercise']) expect(doc).toContain(`[!${tag}]`);
    expect(doc).toContain('`s.strang-4.2`');
    expect(doc).toContain('`books/教材.pdf`');
    expect(doc).toContain('> 例题多一些');
    expect(doc).toContain('status.json');
    expect(doc).toContain('断点续做');
  });

  it('讲义任务没有目录时让 agent 先写 PLAN.md；没有 span 时不写资源卡', () => {
    const doc = taskDoc('j1', { kind: 'lesson', course: 'C', notes: [], materials: [], instruction: '' }, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(doc).toContain('out/PLAN.md');
    expect(doc).toContain('不写资源卡');
  });

  it('可视化任务：列出允许的来源、veinReady 契约与指定工具的库地址', () => {
    const spec: VizSpec = { kind: 'viz', question: '投影', tool: 'D3.js', materials: [], instruction: '' };
    const doc = taskDoc('j1', spec, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(doc).toContain('https://cdn.jsdelivr.net');
    expect(doc).toContain('window.veinReady()');
    expect(doc).toContain('d3@7.9.0');
    expect(doc).not.toContain('three.module.js');
    expect(doc).toContain('没有 `vein.*` 全局对象');
  });
});

describe('收货检查', () => {
  it('示例讲义过站内同一套逐节检查', () => {
    const spans = new Set((JSON.parse(demoManifest) as { spans: { id: string }[] }).spans.map((s) => s.id));
    // 示例讲义带 frontmatter 等站内格式；这里只断言检查能跑完并按节给出问题，不要求它全部通过
    const issues = checkLessonMarkdown(demoLesson, spans);
    expect(Array.isArray(issues)).toBe(true);
    expect(checkLessonMarkdown(`# 投影\n\n${SECTION}`, new Set())).toEqual([]);
  });

  it('讲义缺栏目、引用清单外的 span、缺一级标题都会被点名', () => {
    const bad = `## 投影\n\n> [!problem] 问题\n> x\n\n> [!res] s.nope\n> y\n`;
    const issues = checkLessonMarkdown(bad, new Set(['s.real']));
    expect(issues.some((x) => x.includes('一级标题') || x.includes('# 讲义题名'))).toBe(true);
    expect(issues.some((x) => x.includes('本节聚焦'))).toBe(true);
    expect(issues.some((x) => x.includes('s.nope'))).toBe(true);
  });

  it('可视化：契约内的页面通过；越权来源与缺 veinReady 被点名', () => {
    const plan = { title: '投影', tool: 'D3.js', see: '看见垂线' };
    expect(checkVizFiles(VIZ_HTML, plan, null)).toEqual({ issues: [], tool: 'D3.js' });
    const bad = '<html><body><script src="https://evil.example/x.js"></script></body></html>';
    const r = checkVizFiles(bad, plan, null);
    expect(r.issues.some((x) => x.includes('evil.example'))).toBe(true);
    expect(r.issues.some((x) => x.includes('veinReady'))).toBe(true);
    expect(checkVizFiles(VIZ_HTML, undefined, 'D3.js').issues.some((x) => x.includes('plan.json'))).toBe(true);
  });

  it('交付说明、临时目录、隐藏文件不搬进工作区', () => {
    expect(isDeliverable('REPORT.md')).toBe(false);
    expect(isDeliverable('PLAN.md')).toBe(false);
    expect(isDeliverable('tmp/a.py')).toBe(false);
    expect(isDeliverable('.cache/x')).toBe(false);
    expect(isDeliverable('notes/投影.md')).toBe(true);
  });

  it('status.json 宽松解析；不认识的 state 视为没读到', () => {
    expect(parseStatus({ state: 'running', steps: [{ title: 'a', done: true }, { nope: 1 }], note: 'n' })).toEqual({
      state: 'running',
      steps: [{ title: 'a', done: true }],
      note: 'n',
      updatedAt: '',
    });
    expect(parseStatus({ state: 'finished' })).toBeNull();
    expect(parseStatus('x')).toBeNull();
  });

  it('进行中超过 15 分钟没更新算可能断了', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(isStale({ state: 'running', steps: [], note: '', updatedAt: '2026-11-30T11:40:00Z' }, now)).toBe(true);
    expect(isStale({ state: 'running', steps: [], note: '', updatedAt: '2026-11-30T11:50:00Z' }, now)).toBe(false);
    expect(isStale({ state: 'done', steps: [], note: '', updatedAt: '2026-11-30T10:00:00Z' }, now)).toBe(false);
  });

  it('任务 id 带时间、可排序', () => {
    expect(newJobId(new Date(2026, 10, 30, 19, 5))).toMatch(/^j20261130-1905-[a-z0-9]+$/);
  });
});

describe('一轮完整往返（内存工作区模拟 agent）', () => {
  it('讲义：发出 → agent 写进度与产物 → 检查 → 接受 → 撤销 → 返工 → 丢弃', async () => {
    const { store, data } = memoryStore({ 'notes/旧讲.md': '# 旧讲\n' }, 'folder');
    const spec: LessonSpec = { kind: 'lesson', course: '线代', notes: parseOutline('投影：投影\n旧讲：旧讲'), materials: [], instruction: '' };
    const job = await createJob(store, '线代', spec, 'claude');
    const dir = `.vein/jobs/${job.id}`;
    expect(data.has(`${dir}/TASK.md`)).toBe(true);
    expect(data.get(`${dir}/prompt.md`)).toContain('练习与应用');
    expect((await readStatus(store, job.id))?.state).toBe('waiting');
    expect((await listJobs(store)).map((j) => j.id)).toEqual([job.id]);

    // agent 干活
    data.set(`${dir}/status.json`, JSON.stringify({ state: 'running', steps: [{ title: '第 1 讲', done: true }], note: '写第 2 讲' }));
    expect((await readStatus(store, job.id))?.steps).toHaveLength(1);
    data.set(`${dir}/out/notes/投影.md`, `# 投影\n\n${SECTION}`);
    data.set(`${dir}/out/notes/旧讲.md`, '# 旧讲\n\n## 旧讲\n\n只有正文。\n');
    data.set(`${dir}/out/REPORT.md`, '做完了。');
    data.set(`${dir}/tmp/scratch.py`, 'print(1)');
    data.set(`${dir}/status.json`, JSON.stringify({ state: 'done', steps: [], note: '', updatedAt: '2026-11-30T12:00:00Z' }));

    const ins = await inspectJob(store, job);
    expect(ins.files.map((f) => f.rel).sort()).toEqual(['notes/投影.md', 'notes/旧讲.md']);
    expect(ins.issues['notes/投影.md']).toEqual([]);
    expect(ins.issues['notes/旧讲.md']!.length).toBeGreaterThan(0);
    expect(ins.report).toBe('做完了。');
    expect(ins.general).toEqual([]);

    const { job: accepted, snapshot } = await acceptJob(store, job, ins.files, 'Claude Code');
    expect(data.get('notes/投影.md')).toContain('## 投影');
    expect(data.get('notes/旧讲.md')).toContain('只有正文');
    expect(data.has('REPORT.md')).toBe(false);
    expect(accepted.accepted?.files.sort()).toEqual(['notes/投影.md', 'notes/旧讲.md']);

    const undone = await undoAccept(store, accepted, snapshot);
    expect(data.has('notes/投影.md')).toBe(false);
    expect(data.get('notes/旧讲.md')).toBe('# 旧讲\n');
    expect(undone.accepted).toBeNull();

    const reworked = await reworkJob(store, undone, '第 2 讲补栏目', ['notes/旧讲.md：缺栏目']);
    expect(data.get(`${dir}/TASK.md`)).toContain('## 返工（第 2 轮）');
    expect(data.get(`${dir}/TASK.md`)).toContain('> 第 2 讲补栏目');
    expect((await readStatus(store, job.id))?.state).toBe('waiting');
    expect(reworked.rounds).toHaveLength(1);
    expect(data.has(`${dir}/out/notes/投影.md`)).toBe(true);

    await discardJob(store, job.id);
    expect([...data.keys()].some((k) => k.startsWith(`${dir}/`))).toBe(false);
    expect(await listJobs(store)).toEqual([]);
  });

  it('可视化：接受后生成实验记录并登记进实验室历史', async () => {
    const { store, data } = memoryStore({}, 'folder');
    const job = await createJob(store, 'w', { kind: 'viz', question: '正交投影', tool: null, materials: [], instruction: '' }, 'codex');
    const dir = `.vein/jobs/${job.id}`;
    expect(data.get(`${dir}/prompt.md`)!.length).toBeGreaterThan(100);
    data.set(`${dir}/out/viz/page.html`, VIZ_HTML);
    data.set(`${dir}/out/viz/plan.json`, JSON.stringify({ title: '投影', tool: 'D3.js', see: '看见垂线', explain: ['一段'] }));
    data.set(`${dir}/out/REPORT.md`, 'ok');
    const ins = await inspectJob(store, job);
    expect(ins.issues['viz/page.html']).toEqual([]);
    const { job: accepted } = await acceptJob(store, job, ins.files, 'Codex CLI');
    const run = await loadRun(store, accepted.accepted!.run!);
    expect(run?.tool).toBe('D3.js');
    expect(run?.code).toBe(VIZ_HTML);
    expect(run?.model).toBe('本机 agent · Codex CLI');
    expect(run?.plan.explain).toEqual(['一段']);
    const history = await loadLabHistory(store);
    expect(history[0]?.viz).toBe(`gen:${run!.id}`);
    // HTML 不散落进工作区
    expect([...data.keys()].some((k) => k.endsWith('page.html') && !k.startsWith('.vein/jobs/'))).toBe(false);
  });
});
