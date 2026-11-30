import { promptFor, type PromptSlot } from '../../ai/prompts';
import { readJson, readText, writeJson, writeText } from '../../store/open';
import type { WorkspaceStore } from '../../store/types';
import type { GraphLike, MDoc } from '../atlas/mindDoc';
import { checkOutput, splitNote, type MindInput, type NoteSpan } from '../atlas/mindGen';
import { MEMORY_PATH, MIND_PATH } from '../atlas/maps';
import { checkResult, parseOutput, type Issue } from '../connection/explore';
import { uid, type Thread, type Turn } from '../connection/threads';
import { checkPlan, genUid, saveRun, type GenPlan, type GenRun } from '../lab/generate';
import { assemblePage, checkCore } from '../lab/shell';
import { capOf } from '../lab/toolCaps';
import { checkSectionDraft, loadManifest, MANIFEST_PATH, splitSections } from '../workspace/deskLesson';
import { EXPLORE_OUT, jobTitle, MIND_OUT, reworkSection, taskDoc, VIZ_CORE, VIZ_PLAN, type JobKind, type JobSpec, type VizSpec } from './taskDoc';

/**
 * 外挂任务：把长程任务打成任务包放进当前打开的本地文件夹，交给本机 agent 执行。
 *
 *   .vein/jobs/index.json          任务清单（只记 id，列任务时不必扫整个文件夹）
 *   .vein/jobs/<id>/job.json       知脉写：规格、执行者、返工轮次、接受记录
 *   .vein/jobs/<id>/TASK.md        知脉写：agent 读的任务说明（taskDoc.ts）
 *   .vein/jobs/<id>/prompt.md      知脉写：站内同一份提示词（含共用底线）
 *   .vein/jobs/<id>/preview.html   知脉写：可视化的组装预览（agent 自测用）
 *   .vein/jobs/<id>/status.json    agent 写：进度，断点续做靠它
 *   .vein/jobs/<id>/out/**         agent 写：产物
 *   .vein/jobs/<id>/undo/          知脉写：接受前的原文件备份，刷新页面后仍能撤销
 *
 * 浏览器不能启动本机程序，也不能监听文件变化：界面定时读 status.json。
 * 收货不做逐条预览（用户 2026-11-30 决定）：程序检查只报告、不拦；「全部接受」一次收进工作区。
 * 讲义 / 其他 / 导图直接写文件并可一步撤销；可视化与关联探索交给所在页面登记进它自己的历史
 * （页面会把内存里的历史写回文件，绕过页面直接改文件会被覆盖）。
 */

export const JOBS_DIR = '.vein/jobs';
const INDEX = `${JOBS_DIR}/index.json`;
export const jobDir = (id: string) => `${JOBS_DIR}/${id}`;
export const outDir = (id: string) => `${jobDir(id)}/out/`;
export const previewPath = (id: string) => `${jobDir(id)}/preview.html`;

/** out/ 里这些文件是交付说明，不收进工作区 */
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
  /** files = 写进工作区的路径；run / thread = 交给页面登记的实验记录 / 对话 */
  accepted: { at: string; files: string[]; run?: string; thread?: string; q?: string; mode?: string } | null;
}

const SLOT = (spec: JobSpec): PromptSlot =>
  spec.kind === 'viz' ? 'lab.visualize' : spec.kind === 'explore' ? (`connection.${spec.mode}` as PromptSlot) : spec.kind === 'mind' ? 'atlas.mindmap' : 'note.generate';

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

function spanIdsOf(manifest: { spans?: unknown } | null): string[] {
  return (Array.isArray(manifest?.spans) ? manifest!.spans : [])
    .map((s) => (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' ? (s as { id: string }).id : ''))
    .filter(Boolean);
}

export async function createJob(store: WorkspaceStore, workspaceName: string, spec: JobSpec, executor: string): Promise<JobRecord> {
  const id = newJobId();
  const createdAt = nowIso();
  const spanIds = spec.kind === 'lesson' ? spanIdsOf(await loadManifest(store)) : [];
  const prompt = await promptFor(SLOT(spec), store);
  const job: JobRecord = { id, kind: spec.kind, title: jobTitle(spec), spec, executor, createdAt, rounds: [], accepted: null };
  const dir = jobDir(id);
  await writeText(store, `${dir}/TASK.md`, taskDoc(id, spec, { workspace: workspaceName, spanIds, createdAt }), 'text/markdown');
  await writeText(store, `${dir}/prompt.md`, prompt.text + '\n', 'text/markdown');
  await writeJson(store, `${dir}/status.json`, { state: 'waiting', steps: [], note: '等待本机 agent 开工', updatedAt: createdAt } satisfies JobStatus);
  await writeJson(store, `${dir}/job.json`, job);
  await writeJson(store, INDEX, [id, ...(await loadIndex(store)).filter((x) => x !== id)]);
  return job;
}

export async function listJobs(store: WorkspaceStore, kinds?: readonly JobKind[]): Promise<JobRecord[]> {
  const out: JobRecord[] = [];
  for (const id of await loadIndex(store)) {
    try {
      const j = await readJson<JobRecord>(store, `${jobDir(id)}/job.json`);
      if (j && j.id === id && (!kinds || kinds.includes(j.kind))) out.push(j);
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

function parseJsonLoose(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/* ---------- 工作区上下文：核对出处与节点 id 用 ---------- */

const NOTE_FILE = /\.(md|markdown|txt)$/i;
const SKIP = /^(maps|\.vein|探索|node_modules)\//;

async function readGraph(store: WorkspaceStore): Promise<GraphLike | null> {
  try {
    const g = await readJson<GraphLike>(store, 'graph.json');
    return g && Array.isArray(g.nodes) ? { nodes: g.nodes, relations: Array.isArray(g.relations) ? g.relations : [] } : null;
  } catch {
    return null;
  }
}

/** 工作区里全部讲义的片段（agent 能读整个文件夹，核对时也按整个文件夹算，不按站内检索的预算截） */
async function allSpans(store: WorkspaceStore): Promise<{ spans: NoteSpan[]; paths: Set<string> }> {
  const entries = (await store.list('')).filter((e) => !SKIP.test(e.path));
  const spans: NoteSpan[] = [];
  for (const e of entries.filter((x) => NOTE_FILE.test(x.path))) {
    const text = await readText(store, e.path);
    if (text) spans.push(...splitNote(e.path, text));
  }
  return { spans, paths: new Set(entries.map((e) => e.path)) };
}

/** 正文里引用到的 `某.pdf#page=N`：文件确实在工作区里就承认（PDF 页不逐页抽字，只核对文件存在） */
function pdfAnchors(text: string, paths: ReadonlySet<string>): string[] {
  return [...text.matchAll(/([^\s"'`()（）《》「」，。；]+\.pdf)#page=(\d+)/gi)].filter((m) => paths.has(m[1]!)).map((m) => `${m[1]}#page=${m[2]}`);
}

/* ---------- 收货：列产物、检查 ---------- */

export interface OutFile {
  /** out/ 下的相对路径（讲义 / 其他：= 接受后在工作区里的路径） */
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
  /** 能否接受：必需的产物在、且能解析（问题只报告不拦，缺东西才拦） */
  acceptable: boolean;
  /** 接受时会覆盖的已有文件（讲义 / 其他） */
  overwrites: string[];
  /** 交付里的核心文件：图谱、导图、资源清单。界面上要再确认一次才写 */
  core: string[];
}

/**
 * 核心文件：四个板块都从它们读，覆盖一次影响全站，不只是一篇讲义。
 * 「其他」类任务按原路径交付，agent 交了同名文件就会把它们整个换掉，所以单独点名。
 */
const CORE_FILES = new Set(['graph.json', MIND_PATH, MEMORY_PATH, MANIFEST_PATH]);
export function isCoreFile(path: string): boolean {
  return CORE_FILES.has(path) || path.startsWith('maps/');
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

/** 可视化：计划过站内计划检查（工具必须是浏览器工具），核心过站内运行前检查，组装成页 */
export function buildViz(planRaw: unknown, core: string | null, spec: Pick<VizSpec, 'tool'>, lang: 'zh' | 'en' = 'zh'): { plan: GenPlan | null; page: string | null; issues: string[]; tool: string | null } {
  const issues: string[] = [];
  let plan: GenPlan | null = null;
  if (planRaw === undefined) issues.push(`没有 out/${VIZ_PLAN}。`);
  else if (planRaw === null) issues.push(`out/${VIZ_PLAN} 不是合法的 JSON。`);
  else {
    try {
      plan = checkPlan(planRaw, spec.tool);
    } catch (e) {
      issues.push(`plan.json：${(e as Error).message}`);
    }
  }
  const cap = plan ? capOf(plan.tool) : null;
  if (plan && (!cap || cap.tier !== 'browser')) {
    issues.push(`plan.json 里的工具「${plan.tool}」不是能在浏览器里直接运行的工具。`);
    return { plan, page: null, issues, tool: plan.tool };
  }
  if (core === null) issues.push(`没有 out/${VIZ_CORE}。`);
  if (!plan || !cap || core === null) return { plan, page: null, issues, tool: plan?.tool ?? null };
  issues.push(...checkCore(core, cap));
  return { plan, page: assemblePage(plan, cap, core, lang), issues, tool: cap.name };
}

/** 关联探索：拆出正文与图块，过站内同一套 checkResult（出处与节点 id 按整个工作区核对） */
export async function checkExplore(store: WorkspaceStore, mode: Parameters<typeof checkResult>[1]['mode'], text: string) {
  const [graph, { spans, paths }] = await Promise.all([readGraph(store), allSpans(store)]);
  const anchors = new Set([...spans.map((s) => s.anchor), ...pdfAnchors(text, paths)]);
  const ctx = { mode, nodeIds: new Set((graph?.nodes ?? []).map((n) => n.id)), anchors };
  return checkResult(parseOutput(text), ctx);
}

const issueText = (i: Issue) => (i.level === 'removed' ? `已删：${i.text}` : i.level === 'changed' ? `已改：${i.text}` : i.text);

/** 导图：组一份与站内相同结构的输入（讲义取整个文件夹），过站内同一套 checkOutput */
export async function checkMind(store: WorkspaceStore, raw: unknown, request: string): Promise<{ doc: MDoc | null; issues: string[] }> {
  const [graph, { spans }] = await Promise.all([readGraph(store), allSpans(store)]);
  let existingMap: MDoc | null = null;
  try {
    const m = await readJson<MDoc>(store, MIND_PATH);
    // 损坏或旧格式的导图（没有 root）不当底图，按新生成处理
    existingMap = m && typeof m === 'object' && m.root && typeof m.root === 'object' ? m : null;
  } catch {
    existingMap = null;
  }
  const input: MindInput = {
    kb: null,
    nodes: (graph?.nodes ?? []).map((n) => ({ id: n.id, title: n.title, kind: n.kind, aliases: n.aliases ?? [] })),
    relations: (graph?.relations ?? []).map(({ id, from, to, type, explanation, assumptions, epistemic }) => ({ id, from, to, type, explanation, assumptions, epistemic })),
    notes: spans,
    existingMap,
    userRequest: request || '生成一张思维导图',
    scanBooks: [],
  };
  try {
    const checked = checkOutput(raw, input);
    return { doc: checked.doc, issues: [...checked.fixes.map((x) => `已改：${x}`), ...checked.warnings] };
  } catch (e) {
    return { doc: null, issues: [(e as Error).message] };
  }
}

export async function inspectJob(store: WorkspaceStore, job: JobRecord): Promise<Inspection> {
  const prefix = outDir(job.id);
  const entries = await store.list(prefix);
  const files = entries
    .filter((e) => e.path.startsWith(prefix))
    .map((e) => ({ rel: e.path.slice(prefix.length), size: e.size }))
    .filter((f) => isDeliverable(f.rel));
  const report = await readText(store, `${prefix}REPORT.md`);
  const issues: Record<string, string[]> = {};
  const general: string[] = [];
  if (report === null) general.push('没有 REPORT.md 交付说明。');
  let acceptable = files.length > 0;
  const spec = job.spec;

  if (spec.kind === 'lesson') {
    const spans = spanIdsOf(await loadManifest(store));
    const spanIds = spans.length ? new Set(spans) : null;
    for (const f of files) {
      if (!/\.md$/i.test(f.rel)) continue;
      const md = await readText(store, prefix + f.rel);
      issues[f.rel] = md === null ? ['读不到文件。'] : checkLessonMarkdown(md, spanIds);
    }
    for (const n of spec.notes) if (!files.some((f) => f.rel === n.file)) general.push(`目录里的「${n.title}」没有交付（应为 out/${n.file}）。`);
  } else if (spec.kind === 'viz') {
    const v = buildViz(parseJsonLoose(await readText(store, prefix + VIZ_PLAN)), await readText(store, prefix + VIZ_CORE), spec);
    issues[VIZ_CORE] = v.issues;
    acceptable = v.page !== null;
  } else if (spec.kind === 'explore') {
    const text = await readText(store, prefix + EXPLORE_OUT);
    if (text === null) {
      general.push(`没有 out/${EXPLORE_OUT}。`);
      acceptable = false;
    } else {
      issues[EXPLORE_OUT] = (await checkExplore(store, spec.mode, text)).issues.map(issueText);
    }
  } else if (spec.kind === 'mind') {
    const raw = parseJsonLoose(await readText(store, prefix + MIND_OUT));
    if (raw === undefined || raw === null) {
      general.push(raw === undefined ? `没有 out/${MIND_OUT}。` : `out/${MIND_OUT} 不是合法的 JSON。`);
      acceptable = false;
    } else {
      const m = await checkMind(store, raw, spec.request);
      issues[MIND_OUT] = m.issues;
      acceptable = m.doc !== null;
    }
  }
  if (!files.length) general.push('out/ 里没有可接受的产物。');
  let overwrites: string[] = [];
  let core: string[] = [];
  if (spec.kind === 'lesson' || spec.kind === 'free') {
    const existing = new Set((await store.list('')).map((e) => e.path));
    overwrites = files.map((f) => f.rel).filter((rel) => existing.has(rel));
    core = files.map((f) => f.rel).filter(isCoreFile);
  }
  return { files, report, issues, general, acceptable, overwrites, core };
}

/** 可视化：plan 与 core 都在时组装预览页写进任务目录，供 agent 自测。内容没变就不写。返回是否写了 */
export async function refreshPreview(store: WorkspaceStore, job: JobRecord, lang: 'zh' | 'en' = 'zh'): Promise<boolean> {
  if (job.spec.kind !== 'viz') return false;
  const prefix = outDir(job.id);
  const core = await readText(store, prefix + VIZ_CORE);
  const planRaw = parseJsonLoose(await readText(store, prefix + VIZ_PLAN));
  if (core === null || !planRaw) return false;
  const { page } = buildViz(planRaw, core, job.spec, lang);
  if (!page) return false;
  if ((await readText(store, previewPath(job.id))) === page) return false;
  await writeText(store, previewPath(job.id), page, 'text/html');
  return true;
}

/* ---------- 接受 / 撤销 / 返工 / 丢弃 ---------- */

export interface SnapshotEntry {
  path: string;
  /** 接受前的内容（null = 原来没有） */
  data: Blob | null;
  /** 接受时写进去的内容的 SHA-256：撤销前用它判断用户后来有没有改过 */
  after: string;
}

export interface AcceptSnapshot {
  before: SnapshotEntry[];
}

/** 接受的结果：页面据此刷新或登记 */
export type AcceptOutcome =
  | { kind: 'files'; files: string[] }
  | { kind: 'mind' }
  | { kind: 'run'; run: GenRun }
  | { kind: 'thread'; thread: Thread };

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

async function digest(data: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* 撤销备份落盘：undo/index.json 记路径与哈希，undo/<序号> 是原文件字节。刷新页面、换标签页都还在 */
const undoDir = (id: string) => `${jobDir(id)}/undo`;
const undoIndex = (id: string) => `${undoDir(id)}/index.json`;
interface UndoIndex {
  entries: { path: string; saved: string | null; after: string }[];
}

async function clearUndo(store: WorkspaceStore, id: string): Promise<void> {
  const prefix = `${undoDir(id)}/`;
  for (const e of await store.list(prefix)) if (e.path.startsWith(prefix)) await store.remove(e.path).catch(() => undefined);
}

async function saveSnapshot(store: WorkspaceStore, id: string, snapshot: AcceptSnapshot): Promise<void> {
  await clearUndo(store, id);
  const entries: UndoIndex['entries'] = [];
  for (const [i, b] of snapshot.before.entries()) {
    const saved = b.data === null ? null : `${undoDir(id)}/${i}`;
    if (saved && b.data) await store.write(saved, b.data);
    entries.push({ path: b.path, saved, after: b.after });
  }
  // 索引最后写：中途断了就没有索引，等于没有备份，不会拿半份备份去撤销
  await writeJson(store, undoIndex(id), { entries } satisfies UndoIndex);
}

/** 读回落盘的撤销备份；没有或读不全时返回 null（宁可不给撤销，也不拿残缺的备份去覆盖） */
export async function loadSnapshot(store: WorkspaceStore, id: string): Promise<AcceptSnapshot | null> {
  let idx: UndoIndex | null;
  try {
    idx = await readJson<UndoIndex>(store, undoIndex(id));
  } catch {
    return null;
  }
  if (!idx || !Array.isArray(idx.entries) || !idx.entries.length) return null;
  const before: SnapshotEntry[] = [];
  for (const e of idx.entries) {
    if (typeof e?.path !== 'string' || typeof e.after !== 'string') return null;
    if (e.saved === null) {
      before.push({ path: e.path, data: null, after: e.after });
      continue;
    }
    const data = await readBlob(store, e.saved);
    if (!data) return null;
    before.push({ path: e.path, data, after: e.after });
  }
  return { before };
}

/** 接受之后又被改过（或删掉）的文件：撤销会把这些改动一起冲掉，界面要先说清楚 */
export async function editedSinceAccept(store: WorkspaceStore, snapshot: AcceptSnapshot): Promise<string[]> {
  const out: string[] = [];
  for (const b of snapshot.before) {
    const now = await readBlob(store, b.path);
    if (!now || (await digest(now)) !== b.after) out.push(b.path);
  }
  return out;
}

/**
 * 先备份、后覆盖：原内容与哈希全部落盘后才动工作区。
 * 同一个任务返工后再接受，已备份过的路径保留最早那份原文件——撤销回到 agent 动手之前。
 */
async function writeAll(store: WorkspaceStore, id: string, writes: { path: string; data: Blob }[]): Promise<AcceptSnapshot> {
  const earlier = await loadSnapshot(store, id);
  const before: SnapshotEntry[] = [];
  for (const w of writes) {
    const kept = earlier?.before.find((b) => b.path === w.path);
    before.push({ path: w.path, data: kept ? kept.data : await readBlob(store, w.path), after: await digest(w.data) });
  }
  for (const b of earlier?.before ?? []) if (!writes.some((w) => w.path === b.path)) before.push(b);
  const snapshot = { before };
  await saveSnapshot(store, id, snapshot);
  for (const w of writes) await store.write(w.path, w.data);
  return snapshot;
}

export async function acceptJob(
  store: WorkspaceStore,
  job: JobRecord,
  files: OutFile[],
  executorName: string,
  lang: 'zh' | 'en' = 'zh',
): Promise<{ job: JobRecord; snapshot: AcceptSnapshot; outcome: AcceptOutcome }> {
  const prefix = outDir(job.id);
  let snapshot: AcceptSnapshot = { before: [] };
  const spec = job.spec;
  const by = `本机 agent · ${executorName}`;
  let outcome: AcceptOutcome;
  let accepted: NonNullable<JobRecord['accepted']>;

  if (spec.kind === 'viz') {
    const core = (await readText(store, prefix + VIZ_CORE)) ?? '';
    const v = buildViz(parseJsonLoose(await readText(store, prefix + VIZ_PLAN)), core, spec, lang);
    if (!v.plan || !v.page || !v.tool) throw new Error(v.issues.join('；') || '可视化产物不完整。');
    const run: GenRun = {
      id: genUid(),
      q: spec.question,
      requested: spec.tool,
      tool: v.tool,
      tier: 'browser',
      plan: v.plan,
      code: v.page,
      core,
      lang: 'html',
      status: 'running',
      errors: checkCore(core, capOf(v.tool)!),
      repairs: 0,
      at: Date.now(),
      model: by,
    };
    await saveRun(store, run);
    outcome = { kind: 'run', run };
    accepted = { at: nowIso(), files: [], run: run.id, q: run.q };
  } else if (spec.kind === 'explore') {
    const text = (await readText(store, prefix + EXPLORE_OUT)) ?? '';
    const { result, issues } = await checkExplore(store, spec.mode, text);
    const turn: Turn = { id: uid('u'), ask: spec.ask, files: spec.materials.map((name) => ({ kind: 'workspace', name })), result, issues, at: Date.now(), origin: 'model', model: by };
    const thread: Thread = { id: uid('t'), mode: spec.mode, title: result.title, at: turn.at, turns: [turn] };
    outcome = { kind: 'thread', thread };
    accepted = { at: nowIso(), files: [], thread: thread.id, mode: spec.mode };
  } else if (spec.kind === 'mind') {
    const m = await checkMind(store, parseJsonLoose(await readText(store, prefix + MIND_OUT)), spec.request);
    if (!m.doc) throw new Error(m.issues.join('；') || '导图产物不完整。');
    snapshot = await writeAll(store, job.id, [{ path: MIND_PATH, data: new Blob([JSON.stringify(m.doc)], { type: 'application/json' }) }]);
    outcome = { kind: 'mind' };
    accepted = { at: nowIso(), files: [MIND_PATH] };
  } else {
    const writes: { path: string; data: Blob }[] = [];
    for (const f of files) {
      const data = await readBlob(store, prefix + f.rel);
      if (!data) throw new Error(`读不到 out/${f.rel}。`);
      writes.push({ path: f.rel, data });
    }
    snapshot = await writeAll(store, job.id, writes);
    const written = writes.map((w) => w.path);
    outcome = { kind: 'files', files: written };
    accepted = { at: nowIso(), files: written };
  }
  const next: JobRecord = { ...job, accepted };
  await saveJob(store, next);
  return { job: next, snapshot, outcome };
}

/** 一步撤销：写回接受前的内容（原来没有的删掉），再删掉备份。只对写了文件的任务有意义。 */
export async function undoAccept(store: WorkspaceStore, job: JobRecord, snapshot: AcceptSnapshot): Promise<JobRecord> {
  for (const b of [...snapshot.before].reverse()) {
    if (b.data === null) await store.remove(b.path).catch(() => undefined);
    else await store.write(b.path, b.data);
  }
  await clearUndo(store, job.id);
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
