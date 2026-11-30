import { promptFor, type PromptSlot } from '../../ai/prompts';
import { readJson, readText, writeJson, writeText } from '../../store/open';
import type { WorkspaceStore } from '../../store/types';
import { checkHtml, checkPlan, genUid, saveRun, type GenRun } from '../lab/generate';
import { labUid, loadLabHistory, saveLabHistory, upsertTurn } from '../lab/history';
import { capOf } from '../lab/toolCaps';
import { checkSectionDraft, loadManifest, splitSections } from '../workspace/deskLesson';
import { jobTitle, reworkSection, taskDoc, type JobKind, type JobSpec } from './taskDoc';

/**
 * 外挂任务：把长程任务（整本讲义、高难度可视化）打成任务包放进工作区文件夹，交给本机 agent 执行。
 *
 *   .vein/jobs/index.json          任务清单（只记 id，列任务时不必扫整个文件夹）
 *   .vein/jobs/<id>/job.json       知脉写：规格、执行者、返工轮次、接受记录
 *   .vein/jobs/<id>/TASK.md        知脉写：agent 读的任务说明（taskDoc.ts）
 *   .vein/jobs/<id>/prompt.md      知脉写：站内同一份提示词（含共用底线）
 *   .vein/jobs/<id>/status.json    agent 写：进度，断点续做靠它
 *   .vein/jobs/<id>/out/**         agent 写：产物，路径 = 接受后在工作区里的路径
 *
 * 浏览器不能启动本机程序，也不能监听文件变化：界面定时读 status.json。
 * 收货不做逐条预览（用户 2026-11-30 决定）：程序检查只报告、不拦；「全部接受」一次写入并可一步撤销。
 */

export const JOBS_DIR = '.vein/jobs';
const INDEX = `${JOBS_DIR}/index.json`;
export const jobDir = (id: string) => `${JOBS_DIR}/${id}`;
export const outDir = (id: string) => `${jobDir(id)}/out/`;

/** out/ 里这些文件是交付说明，不搬进工作区 */
const REPORT_FILES = new Set(['REPORT.md', 'PLAN.md']);

export type JobState = 'waiting' | 'running' | 'done' | 'failed';

export interface JobStatus {
  state: JobState;
  steps: { title: string; done: boolean }[];
  note: string;
  updatedAt: string;
}

export interface JobRecord {
  id: string;
  kind: JobKind;
  title: string;
  spec: JobSpec;
  executor: string;
  createdAt: string;
  rounds: { at: string; note: string }[];
  accepted: { at: string; files: string[]; run?: string } | null;
}

const SLOT: Record<JobKind, PromptSlot> = { lesson: 'note.generate', viz: 'lab.visualize', free: 'note.generate' };

/** j + 月日时分 + 4 位随机：人能读出先后，也不会撞 */
export function newJobId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `j${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}-${Math.random().toString(36).slice(2, 6)}`;
}

const isJobId = (id: string) => /^j\d{8}-\d{4}-[a-z0-9]{1,8}$/.test(id);

/** agent 写的 status.json 宽松解析：格式瑕疵不当失败，只认得出的字段 */
export function parseStatus(raw: unknown): JobStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const state = typeof o.state === 'string' && ['waiting', 'running', 'done', 'failed'].includes(o.state) ? (o.state as JobState) : null;
  if (!state) return null;
  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : null))
    .filter((s): s is Record<string, unknown> => s !== null && typeof s.title === 'string')
    .map((s) => ({ title: String(s.title).slice(0, 120), done: s.done === true }));
  return { state, steps, note: typeof o.note === 'string' ? o.note.slice(0, 400) : '', updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : '' };
}

const nowIso = () => new Date().toISOString();

async function loadIndex(store: WorkspaceStore): Promise<string[]> {
  try {
    const ids = await readJson<string[]>(store, INDEX);
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && isJobId(x)) : [];
  } catch {
    return [];
  }
}

export async function createJob(store: WorkspaceStore, workspaceName: string, spec: JobSpec, executor: string): Promise<JobRecord> {
  const id = newJobId();
  const createdAt = nowIso();
  const manifest = spec.kind === 'lesson' ? await loadManifest(store) : null;
  const spanIds = (Array.isArray(manifest?.spans) ? manifest!.spans : [])
    .map((s) => (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' ? (s as { id: string }).id : ''))
    .filter(Boolean);
  const prompt = await promptFor(SLOT[spec.kind], store);
  const job: JobRecord = { id, kind: spec.kind, title: jobTitle(spec), spec, executor, createdAt, rounds: [], accepted: null };
  const dir = jobDir(id);
  await writeText(store, `${dir}/TASK.md`, taskDoc(id, spec, { workspace: workspaceName, spanIds, createdAt }), 'text/markdown');
  await writeText(store, `${dir}/prompt.md`, prompt.text + '\n', 'text/markdown');
  await writeJson(store, `${dir}/status.json`, { state: 'waiting', steps: [], note: '等待本机 agent 开工', updatedAt: createdAt } satisfies JobStatus);
  await writeJson(store, `${dir}/job.json`, job);
  await writeJson(store, INDEX, [id, ...(await loadIndex(store)).filter((x) => x !== id)]);
  return job;
}

export async function listJobs(store: WorkspaceStore): Promise<JobRecord[]> {
  const out: JobRecord[] = [];
  for (const id of await loadIndex(store)) {
    try {
      const j = await readJson<JobRecord>(store, `${jobDir(id)}/job.json`);
      if (j && j.id === id) out.push(j);
    } catch {
      /* 被手动删掉的任务跳过 */
    }
  }
  return out;
}

export async function readStatus(store: WorkspaceStore, id: string): Promise<JobStatus | null> {
  try {
    return parseStatus(await readJson<unknown>(store, `${jobDir(id)}/status.json`));
  } catch {
    // agent 正在写、读到半个文件：当作这一轮没读到，下一轮再读
    return null;
  }
}

export async function saveJob(store: WorkspaceStore, job: JobRecord): Promise<void> {
  await writeJson(store, `${jobDir(job.id)}/job.json`, job);
}

/* ---------- 收货：列产物、检查 ---------- */

export interface OutFile {
  /** out/ 下的相对路径 = 接受后在工作区里的路径 */
  rel: string;
  size: number;
}

export interface Inspection {
  files: OutFile[];
  /** 交付说明 REPORT.md 全文（没有则 null） */
  report: string | null;
  /** 每个文件的检查问题；空数组 = 过 */
  issues: Record<string, string[]>;
  /** 整体问题（缺必需文件等） */
  general: string[];
}

export function isDeliverable(rel: string): boolean {
  if (REPORT_FILES.has(rel)) return false;
  return !rel.split('/').some((p) => p.startsWith('.') || p === 'tmp');
}

/** 讲义文件的检查：逐节跑站内同一套 checkSectionDraft，问题前面带上节名 */
export function checkLessonMarkdown(md: string, spanIds: ReadonlySet<string> | null): string[] {
  const issues: string[] = [];
  const { preamble, sections } = splitSections(md);
  if (!/^#\s+\S/m.test(preamble)) issues.push('文件开头没有「# 讲义题名」。');
  if (!sections.length) issues.push('没有任何「## 节」。');
  for (const s of sections) {
    for (const x of checkSectionDraft(`## ${s.heading}\n\n${s.body}`, { spanIds, scan: null })) issues.push(`「${s.heading}」：${x}`);
  }
  return issues;
}

/** 可视化：page.html 过实验室的运行前检查，plan.json 过计划检查 */
export function checkVizFiles(html: string | null, planRaw: unknown, requested: string | null): { issues: string[]; tool: string } {
  const issues: string[] = [];
  let tool = requested ?? 'D3.js';
  if (planRaw === undefined) issues.push('没有 out/viz/plan.json（讲解栏会是空的）。');
  else {
    try {
      tool = checkPlan(planRaw, requested).tool;
    } catch (e) {
      issues.push(`plan.json：${(e as Error).message}`);
    }
  }
  const cap = capOf(tool);
  if (!cap || cap.tier !== 'browser') {
    issues.push(`plan.json 里的工具「${tool}」不是能在浏览器里直接运行的工具。`);
    tool = 'WebGL';
  }
  if (html === null) issues.push('没有 out/viz/page.html。');
  else issues.push(...checkHtml(html, capOf(tool)!));
  return { issues, tool };
}

function parseJsonLoose(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function inspectJob(store: WorkspaceStore, job: JobRecord): Promise<Inspection> {
  const prefix = outDir(job.id);
  const entries = await store.list(prefix);
  const all = entries.filter((e) => e.path.startsWith(prefix)).map((e) => ({ rel: e.path.slice(prefix.length), size: e.size }));
  const files = all.filter((f) => isDeliverable(f.rel));
  const report = await readText(store, `${prefix}REPORT.md`);
  const issues: Record<string, string[]> = {};
  const general: string[] = [];
  if (!files.length) general.push('out/ 里没有可接受的产物。');
  if (report === null) general.push('没有 REPORT.md 交付说明。');

  if (job.spec.kind === 'lesson') {
    const manifest = await loadManifest(store);
    const spans = Array.isArray(manifest?.spans) ? manifest!.spans : null;
    const spanIds = spans
      ? new Set(spans.map((s) => (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' ? (s as { id: string }).id : '')).filter(Boolean))
      : null;
    for (const f of files) {
      if (!/\.md$/i.test(f.rel)) continue;
      const md = await readText(store, prefix + f.rel);
      issues[f.rel] = md === null ? ['读不到文件。'] : checkLessonMarkdown(md, spanIds);
    }
    for (const n of job.spec.notes) if (!files.some((f) => f.rel === n.file)) general.push(`目录里的「${n.title}」没有交付（应为 out/${n.file}）。`);
  } else if (job.spec.kind === 'viz') {
    const html = await readText(store, `${prefix}viz/page.html`);
    const plan = parseJsonLoose(await readText(store, `${prefix}viz/plan.json`));
    issues['viz/page.html'] = checkVizFiles(html, plan, job.spec.tool).issues;
  }
  return { files, report, issues, general };
}

/* ---------- 接受 / 撤销 / 返工 / 丢弃 ---------- */

export interface AcceptSnapshot {
  /** 工作区路径 → 接受前的内容（null = 原来没有） */
  before: { path: string; data: Blob | null }[];
  /** 可视化：新建的实验记录 id */
  run?: string;
}

/**
 * 读出文件内容的**副本**。本地文件夹的 read() 返回的是 getFile() 的惰性 File：
 * 硬盘上的文件一改，这个 File 就读不出来了（NotReadableError）。撤销快照必须在覆盖前把字节读进内存。
 */
async function readBlob(store: WorkspaceStore, path: string): Promise<Blob | null> {
  let file: Blob;
  try {
    file = await store.read(path);
  } catch {
    return null;
  }
  return new Blob([await file.arrayBuffer()], { type: file.type });
}

/**
 * 全部接受。讲义 / 自由任务：out/ 下每个文件按原路径写进工作区（二进制原样）。
 * 可视化：不往工作区放 HTML，而是生成一条实验记录（.vein/lab/runs）并登记进实验室历史，直接在实验室打开。
 */
export async function acceptJob(store: WorkspaceStore, job: JobRecord, files: OutFile[], executorName: string): Promise<{ job: JobRecord; snapshot: AcceptSnapshot }> {
  const prefix = outDir(job.id);
  const snapshot: AcceptSnapshot = { before: [] };
  const written: string[] = [];
  if (job.spec.kind === 'viz') {
    const html = (await readText(store, `${prefix}viz/page.html`)) ?? '';
    const planRaw = parseJsonLoose(await readText(store, `${prefix}viz/plan.json`));
    const { issues, tool } = checkVizFiles(html, planRaw, job.spec.tool);
    let plan;
    try {
      plan = checkPlan(planRaw, tool);
    } catch {
      plan = checkPlan({ title: job.title, see: job.spec.question }, tool);
    }
    const cap = capOf(tool)!;
    const run: GenRun = {
      id: genUid(),
      q: job.spec.question,
      requested: job.spec.tool,
      tool,
      tier: cap.tier,
      plan,
      code: html,
      lang: 'html',
      status: 'running',
      errors: issues.filter((x) => !x.startsWith('plan.json') && !x.startsWith('没有 out/viz/plan.json')),
      repairs: 0,
      at: Date.now(),
      model: `本机 agent · ${executorName}`,
    };
    await saveRun(store, run);
    const history = await loadLabHistory(store);
    await saveLabHistory(store, upsertTurn(history, { id: labUid(), q: run.q, viz: `gen:${run.id}`, at: run.at, origin: 'ask' }));
    snapshot.run = run.id;
    written.push(`.vein/lab/runs/${run.id}.json`);
  } else {
    for (const f of files) {
      const data = await store.read(prefix + f.rel);
      snapshot.before.push({ path: f.rel, data: await readBlob(store, f.rel) });
      await store.write(f.rel, data);
      written.push(f.rel);
    }
  }
  const next: JobRecord = { ...job, accepted: { at: nowIso(), files: written, run: snapshot.run } };
  await saveJob(store, next);
  return { job: next, snapshot };
}

/** 一步撤销：写回接受前的内容（原来没有的删掉）。可视化的实验记录留着，只从任务上摘掉「已接受」。 */
export async function undoAccept(store: WorkspaceStore, job: JobRecord, snapshot: AcceptSnapshot): Promise<JobRecord> {
  for (const b of [...snapshot.before].reverse()) {
    if (b.data === null) await store.remove(b.path).catch(() => undefined);
    else await store.write(b.path, b.data);
  }
  const next: JobRecord = { ...job, accepted: null };
  await saveJob(store, next);
  return next;
}

/** 返工：意见与检查问题追加进 TASK.md，状态改回等待；out/ 保留，agent 在已有产物上改 */
export async function reworkJob(store: WorkspaceStore, job: JobRecord, note: string, issues: string[]): Promise<JobRecord> {
  const dir = jobDir(job.id);
  const round = job.rounds.length + 2;
  const task = (await readText(store, `${dir}/TASK.md`)) ?? '';
  await writeText(store, `${dir}/TASK.md`, task.replace(/\s*$/, '\n') + reworkSection(round, note, issues), 'text/markdown');
  const prev = await readStatus(store, job.id);
  await writeJson(store, `${dir}/status.json`, {
    state: 'waiting',
    steps: [...(prev?.steps ?? []), { title: `返工（第 ${round} 轮）`, done: false }],
    note: '等待本机 agent 返工',
    updatedAt: nowIso(),
  } satisfies JobStatus);
  const next: JobRecord = { ...job, rounds: [...job.rounds, { at: nowIso(), note }], accepted: null };
  await saveJob(store, next);
  return next;
}

/** 丢弃：删掉任务包里的文件并从清单摘掉（空目录留着无妨，浏览器的文件夹接口删不了非空目录） */
export async function discardJob(store: WorkspaceStore, id: string): Promise<void> {
  const prefix = `${jobDir(id)}/`;
  for (const e of await store.list(prefix)) if (e.path.startsWith(prefix)) await store.remove(e.path).catch(() => undefined);
  await writeJson(store, INDEX, (await loadIndex(store)).filter((x) => x !== id));
}

/** status.json 多久没更新算「可能断了」：长任务一节写几分钟很正常，给足余量 */
export const STALE_MS = 15 * 60 * 1000;

export function isStale(status: JobStatus | null, now = Date.now()): boolean {
  if (!status || status.state !== 'running' || !status.updatedAt) return false;
  const t = Date.parse(status.updatedAt);
  return Number.isFinite(t) && now - t > STALE_MS;
}
