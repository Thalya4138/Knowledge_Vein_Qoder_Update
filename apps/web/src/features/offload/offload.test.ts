import { describe, expect, it } from 'vitest';
import demoLesson from '../../../../../content/demo/linear-algebra/notes/2.1-列空间中的最近点.md?raw';
import demoManifest from '../../../../../content/demo/linear-algebra/resources/manifest.json?raw';
import demoGraph from '../../../../../content/demo/linear-algebra/graph.json?raw';
import demoFragments from '../../../../../content/demo/linear-algebra/explore/fragments.md?raw';
import { memoryStore } from '../../store/memoryStore';
import { loadRun } from '../lab/generate';
import { EXECUTORS, executorById, kickoffSentence, launchCommand, needsPaste } from './executors';
import {
  acceptJob,
  buildViz,
  checkLessonMarkdown,
  createJob,
  discardJob,
  editedSinceAccept,
  inspectJob,
  isCoreFile,
  isDeliverable,
  isStale,
  listJobs,
  loadSnapshot,
  newJobId,
  parseStatus,
  previewPath,
  readStatus,
  refreshPreview,
  reworkJob,
  undoAccept,
} from './jobs';
import { BOARD_KINDS, parseOutline, taskDoc, type LessonSpec, type VizSpec } from './taskDoc';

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

const PLAN = {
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
const CORE = `vein.onDraw((params) => {
  vein.stage.innerHTML = '';
  d3.select(vein.stage).append('svg').attr('width', 200).attr('height', 200).append('circle').attr('r', 10 + params.t * 5);
});`;

const DEMO_NOTE_PATH = 'notes/2.1-列空间中的最近点.md';

describe('执行者命令', () => {
  it('inline 执行者把那句话放进命令，paste / gui 要另外粘贴', () => {
    const id = 'j20261130-1900-ab12';
    expect(launchCommand(executorById('claude'), id)).toBe(`claude "${kickoffSentence(id)}"`);
    expect(launchCommand(executorById('agy'), id)).toBe(`agy -i "${kickoffSentence(id)}"`);
    expect(launchCommand(executorById('dsh'), id)).toBe(`dsh --profile headless "${kickoffSentence(id)}"`);
    expect(launchCommand(executorById('kimi'), id)).toBe('kimi');
    expect(needsPaste(executorById('kimi'))).toBe(true);
    expect(launchCommand(executorById('qoder-app'), id)).toBeNull();
    expect(needsPaste(executorById('codex'))).toBe(false);
  });

  it('自定义模板替换 {prompt}；没写占位符时把那句话加在末尾', () => {
    const ex = executorById('custom');
    expect(launchCommand(ex, 'j1', 'mycli run "{prompt}"')).toBe(`mycli run "${kickoffSentence('j1')}"`);
    expect(launchCommand(ex, 'j1', 'mycli')).toBe(`mycli "${kickoffSentence('j1')}"`);
    expect(launchCommand(ex, 'j1', '')).toBeNull();
    expect(needsPaste(ex, '')).toBe(true);
  });

  it('未知 id 回到默认执行者；清单里 id 不重复', () => {
    expect(executorById('nope').id).toBe('qoder-app');
    expect(new Set(EXECUTORS.map((e) => e.id)).size).toBe(EXECUTORS.length);
  });
});

describe('任务说明', () => {
  it('每个板块的任务类型互不重叠，五种都有入口', () => {
    const all = Object.values(BOARD_KINDS).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(all)).toEqual(new Set(['lesson', 'free', 'viz', 'explore', 'mind']));
  });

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
    expect(doc).toContain('断点续做');
    expect(doc).toContain('不要估计');
  });

  it('讲义任务没有目录时让 agent 先写 PLAN.md；没有 span 时不写资源卡', () => {
    const doc = taskDoc('j1', { kind: 'lesson', course: 'C', notes: [], materials: [], instruction: '' }, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(doc).toContain('out/PLAN.md');
    expect(doc).toContain('不写资源卡');
  });

  it('可视化任务：只交计划与画图核心，指向预览页；指定工具时只列它的库', () => {
    const spec: VizSpec = { kind: 'viz', question: '投影', tool: 'D3.js', materials: [], instruction: '' };
    const doc = taskDoc('j1', spec, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(doc).toContain('out/viz/core.js');
    expect(doc).toContain('out/viz/plan.json');
    expect(doc).toContain('vein.onDraw');
    expect(doc).toContain('.vein/jobs/j1/preview.html');
    expect(doc).toContain('d3@7.9.0');
    expect(doc).not.toContain('three.module.js');
  });

  it('关联探索：按模式带站内阶段要求，写明出处的两种写法', () => {
    const frag = taskDoc('j1', { kind: 'explore', mode: 'fragments', ask: '三种最短距离', materials: [], instruction: '' }, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(frag).toContain('out/explore/answer.md');
    expect(frag).toContain('vein-graph');
    expect(frag).toContain('#page=');
    const meta = taskDoc('j1', { kind: 'explore', mode: 'meta', ask: '线代主干', materials: [], instruction: '' }, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(meta).toContain('三步');
  });

  it('导图：带站内输出契约，产物是 maps/mind.json', () => {
    const doc = taskDoc('j1', { kind: 'mind', request: '', materials: [] }, { workspace: 'w', spanIds: [], createdAt: 'T' });
    expect(doc).toContain('out/maps/mind.json');
    expect(doc).toContain('"root"');
    expect(doc).toContain('graph.json');
  });
});

describe('收货检查', () => {
  it('示例讲义能跑完逐节检查；合格的一节零问题', () => {
    const spans = new Set((JSON.parse(demoManifest) as { spans: { id: string }[] }).spans.map((s) => s.id));
    expect(Array.isArray(checkLessonMarkdown(demoLesson, spans))).toBe(true);
    expect(checkLessonMarkdown(`# 投影\n\n${SECTION}`, new Set())).toEqual([]);
  });

  it('讲义缺栏目、引用清单外的 span、缺一级标题都会被点名', () => {
    const bad = `## 投影\n\n> [!problem] 问题\n> x\n\n> [!res] s.nope\n> y\n`;
    const issues = checkLessonMarkdown(bad, new Set(['s.real']));
    expect(issues.some((x) => x.includes('# 讲义题名'))).toBe(true);
    expect(issues.some((x) => x.includes('本节聚焦'))).toBe(true);
    expect(issues.some((x) => x.includes('s.nope'))).toBe(true);
  });

  it('可视化：合格的计划与核心组装成模板页；缺 onDraw、越权地址、非浏览器工具被点名', () => {
    const ok = buildViz(PLAN, CORE, { tool: null });
    expect(ok.issues).toEqual([]);
    expect(ok.tool).toBe('D3.js');
    expect(ok.page).toContain(CORE.slice(0, 30));
    const bad = buildViz(PLAN, 'fetch("https://evil.example/x.js")', { tool: null });
    expect(bad.issues.some((x) => x.includes('onDraw'))).toBe(true);
    expect(bad.issues.some((x) => x.includes('evil.example'))).toBe(true);
    // 用户点名本地工具：拒绝；计划里自选了清单外的工具：与站内一样退回 D3.js
    expect(buildViz({ ...PLAN, tool: 'Manim' }, CORE, { tool: 'Manim' }).page).toBeNull();
    expect(buildViz({ ...PLAN, tool: 'Manim' }, CORE, { tool: null }).tool).toBe('D3.js');
    expect(buildViz(undefined, CORE, { tool: null }).issues.some((x) => x.includes('plan.json'))).toBe(true);
    expect(buildViz(PLAN, null, { tool: null }).issues.some((x) => x.includes('core.js'))).toBe(true);
  });

  it('交付说明、临时目录、隐藏文件不收进工作区', () => {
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
    expect((await listJobs(store, BOARD_KINDS.workspace)).map((j) => j.id)).toEqual([job.id]);
    expect(await listJobs(store, BOARD_KINDS.lab)).toEqual([]);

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
    expect(ins.acceptable).toBe(true);

    const { job: accepted, snapshot, outcome } = await acceptJob(store, job, ins.files, 'Claude Code');
    expect(outcome.kind).toBe('files');
    expect(data.get('notes/投影.md')).toContain('## 投影');
    expect(data.get('notes/旧讲.md')).toContain('只有正文');
    expect(data.has('REPORT.md')).toBe(false);

    const undone = await undoAccept(store, accepted, snapshot);
    expect(data.has('notes/投影.md')).toBe(false);
    expect(data.get('notes/旧讲.md')).toBe('# 旧讲\n');
    expect(undone.accepted).toBeNull();

    const reworked = await reworkJob(store, undone, '第 2 讲补栏目', ['notes/旧讲.md：缺栏目']);
    expect(data.get(`${dir}/TASK.md`)).toContain('## 返工（第 2 轮）');
    expect(data.get(`${dir}/TASK.md`)).toContain('> 第 2 讲补栏目');
    expect((await readStatus(store, job.id))?.state).toBe('waiting');
    expect(reworked.rounds).toHaveLength(1);

    await discardJob(store, job.id);
    expect([...data.keys()].some((k) => k.startsWith(`${dir}/`))).toBe(false);
    expect(await listJobs(store)).toEqual([]);
  });

  it('可视化：预览页随产物生成；接受后得到套模板壳的实验记录（不写历史，交给实验室页登记）', async () => {
    const { store, data } = memoryStore({}, 'folder');
    const job = await createJob(store, 'w', { kind: 'viz', question: '正交投影', tool: null, materials: [], instruction: '' }, 'codex');
    const dir = `.vein/jobs/${job.id}`;
    expect(data.get(`${dir}/prompt.md`)).toContain('vein.onDraw');
    expect(await refreshPreview(store, job)).toBe(false);
    data.set(`${dir}/out/viz/plan.json`, JSON.stringify(PLAN));
    data.set(`${dir}/out/viz/core.js`, CORE);
    expect(await refreshPreview(store, job)).toBe(true);
    expect(data.get(previewPath(job.id))).toContain('vein.onDraw');
    expect(await refreshPreview(store, job)).toBe(false); // 没变不重写

    const ins = await inspectJob(store, job);
    expect(ins.issues['viz/core.js']).toEqual([]);
    expect(ins.acceptable).toBe(true);
    const { job: accepted, outcome } = await acceptJob(store, job, ins.files, 'Codex CLI');
    expect(outcome.kind).toBe('run');
    const run = await loadRun(store, accepted.accepted!.run!);
    expect(run?.core).toBe(CORE);
    expect(run?.code).toBe(data.get(previewPath(job.id)));
    expect(run?.model).toBe('本机 agent · Codex CLI');
    expect(data.has('.vein/lab/threads.json')).toBe(false);
  });

  it('可视化缺核心时不可接受', async () => {
    const { store, data } = memoryStore({}, 'folder');
    const job = await createJob(store, 'w', { kind: 'viz', question: 'q', tool: null, materials: [], instruction: '' }, 'codex');
    data.set(`.vein/jobs/${job.id}/out/viz/plan.json`, JSON.stringify(PLAN));
    const ins = await inspectJob(store, job);
    expect(ins.acceptable).toBe(false);
  });

  it('关联探索：示例答案按整个工作区核对出处与节点，接受后得到一条对话', async () => {
    const { store, data } = memoryStore({ [DEMO_NOTE_PATH]: demoLesson, 'graph.json': demoGraph }, 'folder');
    const job = await createJob(store, 'w', { kind: 'explore', mode: 'fragments', ask: '三种最短距离是同一个问题吗', materials: [], instruction: '' }, 'claude');
    const dir = `.vein/jobs/${job.id}`;
    expect(data.get(`${dir}/prompt.md`)).toContain('vein-graph');
    data.set(`${dir}/out/explore/answer.md`, demoFragments.replace(/^---[\s\S]*?---\n/, ''));
    const ins = await inspectJob(store, job);
    expect(ins.acceptable).toBe(true);
    expect(Array.isArray(ins.issues['explore/answer.md'])).toBe(true);
    const { outcome } = await acceptJob(store, job, ins.files, 'Claude Code');
    expect(outcome.kind).toBe('thread');
    if (outcome.kind !== 'thread') return;
    expect(outcome.thread.mode).toBe('fragments');
    expect(outcome.thread.title).toBe('三种最短距离，同一个垂直条件');
    expect(outcome.thread.turns[0]!.result.graph.edges.length).toBeGreaterThan(0);
    expect(outcome.thread.turns[0]!.model).toBe('本机 agent · Claude Code');
    // 不直接改对话历史文件：由关联探索页登记
    expect(data.has('.vein/explore/threads.json')).toBe(false);
  });

  it('导图：编造的公式与出处被核对删掉；接受写 maps/mind.json，撤销恢复原图', async () => {
    const { store, data } = memoryStore({ [DEMO_NOTE_PATH]: demoLesson, 'graph.json': demoGraph, 'maps/mind.json': '{"old":true}' }, 'folder');
    const job = await createJob(store, 'w', { kind: 'mind', request: '', materials: [] }, 'kimi');
    const dir = `.vein/jobs/${job.id}`;
    const anchor = `${DEMO_NOTE_PATH}#法方程`;
    const doc = {
      title: '列空间中的最近点',
      root: {
        id: 'root',
        text: '最近点',
        kids: [
          { id: 'a', text: '法方程', band: 0, src: anchor, kids: [] },
          { id: 'b', text: '编造', band: 1, src: 'notes/不存在.md#x', f: ['E=mc^2'], kids: [] },
        ],
      },
    };
    data.set(`${dir}/out/maps/mind.json`, JSON.stringify(doc));
    const ins = await inspectJob(store, job);
    expect(ins.acceptable).toBe(true);
    expect(ins.issues['maps/mind.json']!.length).toBeGreaterThan(0);
    const { job: accepted, snapshot, outcome } = await acceptJob(store, job, ins.files, 'Kimi Code');
    expect(outcome.kind).toBe('mind');
    const written = JSON.parse(data.get('maps/mind.json')!) as { root: { kids: { id: string; src?: string; f?: string[] }[] } };
    const b = written.root.kids.find((k) => k.id === 'b');
    expect(b?.src).toBeUndefined();
    expect(b?.f ?? []).toEqual([]);
    await undoAccept(store, accepted, snapshot);
    expect(data.get('maps/mind.json')).toBe('{"old":true}');
  });

  it('导图产物不是 JSON 时不可接受', async () => {
    const { store, data } = memoryStore({}, 'folder');
    const job = await createJob(store, 'w', { kind: 'mind', request: '', materials: [] }, 'kimi');
    data.set(`.vein/jobs/${job.id}/out/maps/mind.json`, '{not json');
    const ins = await inspectJob(store, job);
    expect(ins.acceptable).toBe(false);
    expect(ins.general.some((x) => x.includes('不是合法的 JSON'))).toBe(true);
  });

  it('其他：交付里的核心文件与会覆盖的已有文件被点名；讲义不算核心', async () => {
    const { store, data } = memoryStore({ 'graph.json': demoGraph, 'notes/a.md': '# a\n' }, 'folder');
    const job = await createJob(store, 'w', { kind: 'free', goal: '统一术语', materials: [] }, 'claude');
    const dir = `.vein/jobs/${job.id}`;
    data.set(`${dir}/out/graph.json`, '{"nodes":[],"relations":[]}');
    data.set(`${dir}/out/notes/a.md`, '# a 改\n');
    data.set(`${dir}/out/notes/b.md`, '# b\n');
    data.set(`${dir}/out/REPORT.md`, '好了');
    const ins = await inspectJob(store, job);
    expect(ins.core).toEqual(['graph.json']);
    expect([...ins.overwrites].sort()).toEqual(['graph.json', 'notes/a.md']);
    expect(isCoreFile('maps/memory.json')).toBe(true);
    expect(isCoreFile('resources/manifest.json')).toBe(true);
    expect(isCoreFile('notes/graph.json')).toBe(false);
  });

  it('撤销备份落在任务目录：模拟刷新页面后读回快照照样能撤销，撤销后备份删掉', async () => {
    const { store, data } = memoryStore({ 'graph.json': '{"old":1}' }, 'folder');
    const job = await createJob(store, 'w', { kind: 'free', goal: 'g', materials: [] }, 'claude');
    const dir = `.vein/jobs/${job.id}`;
    data.set(`${dir}/out/graph.json`, '{"new":1}');
    data.set(`${dir}/out/notes/新.md`, '# 新\n');
    const ins = await inspectJob(store, job);
    const { job: accepted } = await acceptJob(store, job, ins.files, 'Claude Code');
    expect(data.get('graph.json')).toBe('{"new":1}');

    // 刷新：内存里的快照没了，只剩硬盘
    const restored = await loadSnapshot(store, job.id);
    expect(restored?.before.map((b) => b.path).sort()).toEqual(['graph.json', 'notes/新.md']);
    expect(await editedSinceAccept(store, restored!)).toEqual([]);

    await undoAccept(store, accepted, restored!);
    expect(data.get('graph.json')).toBe('{"old":1}');
    expect(data.has('notes/新.md')).toBe(false);
    expect([...data.keys()].some((k) => k.startsWith(`${dir}/undo/`))).toBe(false);
    expect(await loadSnapshot(store, job.id)).toBeNull();
  });

  it('接受后又手改过的文件，撤销前能查出来', async () => {
    const { store, data } = memoryStore({}, 'folder');
    const job = await createJob(store, 'w', { kind: 'free', goal: 'g', materials: [] }, 'claude');
    data.set(`.vein/jobs/${job.id}/out/notes/x.md`, '# x\n');
    data.set(`.vein/jobs/${job.id}/out/notes/y.md`, '# y\n');
    const ins = await inspectJob(store, job);
    const { snapshot } = await acceptJob(store, job, ins.files, 'Claude Code');
    data.set('notes/x.md', '# x\n\n我后来补的一段。\n');
    data.delete('notes/y.md');
    expect((await editedSinceAccept(store, snapshot)).sort()).toEqual(['notes/x.md', 'notes/y.md']);
  });

  it('返工后再接受：撤销回到 agent 第一次动手之前', async () => {
    const { store, data } = memoryStore({ 'notes/a.md': '原版' }, 'folder');
    const job = await createJob(store, 'w', { kind: 'free', goal: 'g', materials: [] }, 'claude');
    const out = `.vein/jobs/${job.id}/out/notes/a.md`;
    data.set(out, '第一版');
    const first = await acceptJob(store, job, (await inspectJob(store, job)).files, 'Claude Code');
    const reworked = await reworkJob(store, first.job, '再改', []);
    data.set(out, '第二版');
    const second = await acceptJob(store, reworked, (await inspectJob(store, reworked)).files, 'Claude Code');
    expect(data.get('notes/a.md')).toBe('第二版');
    await undoAccept(store, second.job, (await loadSnapshot(store, job.id))!);
    expect(data.get('notes/a.md')).toBe('原版');
  });
});
