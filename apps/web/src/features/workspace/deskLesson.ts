import demoLesson from '../../../../../content/demo/linear-algebra/notes/2.1-列空间中的最近点.md?raw';
import { chat, extractJsonWithRepair, ModelError, type ChatMessage, type ContentPart } from '../../ai/chat';
import { promptFor } from '../../ai/prompts';
import { searchBocha } from '../../ai/search';
import { watermarkHint } from '../connection/pdf';
import { renderFilePages } from '../connection/scannedPdf';
import type { Attachment } from '../connection/exploreAi';
import { openStore, readJson } from '../../store/open';
import type { Workspace, WorkspaceStore } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';
import { SCAN_BATCH_IMAGES, SCAN_PAGE_LONG_EDGE, type OrganizeLesson, type ScanRef } from './deskOrganize';
import { bookKey, loadScanIndex, type ScanBookRecord } from './scanIndex';
import type { ChangeSet, FileChange } from './changes';

/**
 * 步骤 2 · 逐节资源发现 + 教材体讲义生成（workspace.resources / note.generate）。
 * 资源发现是**建议**不是采集（RESOURCE_DISCOVERY.md）：候选 status 永远是 candidate，
 * 采纳是读者的动作；候选登记进 resources/manifest.json，讲义只引用、不复制。
 * 资源发现三条路（#83）：有搜索 key → 博查实时检索（2026-11-26 实测跨域可用，候选许可标「待核对」）；
 * 无搜索 key 有模型 key → 模型提案候选；都没有 → 预置样例并标注「示例」。搜索失败不伪造结果，如实说明后降级。
 */

export const MANIFEST_PATH = 'resources/manifest.json';

export interface ResourceCandidate {
  id: string;
  kind: string;
  title: string;
  author: string;
  license: string;
  uri: string;
  trustWhy: string;
  fillsGap: string[];
  limitations: string;
  mappingHint: string;
}

export interface Discovery {
  candidates: ResourceCandidate[];
  stillMissing: string[];
  recommendation: string;
  sample: boolean;
  /** true = 博查实时检索结果（许可待核对） */
  live?: boolean;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const KINDS = new Set(['note', 'pdf', 'slide', 'transcript', 'web', 'video', 'video-course', 'paper', 'photo-of-notes', 'code']);

/** 规整候选：必须有题名与可核对的 uri，许可缺失时如实写「待核对」，status 一律 candidate。 */
export function parseCandidates(raw: unknown): { candidates: ResourceCandidate[]; stillMissing: string[]; recommendation: string } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const candidates: ResourceCandidate[] = (Array.isArray(o.candidates) ? o.candidates : [])
    .map((c, i) => {
      const x = (c ?? {}) as Record<string, unknown>;
      const uri = str(x.uri);
      const title = str(x.title);
      if (!title || !uri) return null;
      const kind = str(x.kind);
      return {
        id: /^res\./.test(str(x.id)) ? str(x.id) : `res.discovered.${i + 1}`,
        kind: KINDS.has(kind) ? kind : 'web',
        title,
        author: str(x.author),
        license: str(x.license) || '待核对',
        uri,
        trustWhy: str(x.trustWhy),
        fillsGap: strList(x.fillsGap),
        limitations: str(x.limitations) || '未注明局限，采纳前请自行核对许可与可访问性。',
        mappingHint: str(x.mappingHint),
      };
    })
    .filter((c): c is ResourceCandidate => c !== null)
    .slice(0, 20);
  return { candidates, stillMissing: strList(o.stillMissing), recommendation: str(o.recommendation) };
}

/** 无 key 的预置候选：取自示例知识库已核对的公开来源，明确标注示例。 */
export function sampleCandidates(): Discovery {
  return {
    sample: true,
    stillMissing: ['这是示例候选。接入模型后，会按这一节的内容与缺口提出候选，并如实写出找不到什么。'],
    recommendation: '示例：先采纳一两条公开公开课作为对照，讲义仍以本项目原创论述为主干，不要因为补了来源就删掉自己的推导。',
    candidates: [
      {
        id: 'res.discovered.mit1806sc-l15',
        kind: 'video',
        title: 'MIT 18.06SC · Lecture 15: Projections onto Subspaces',
        author: 'Gilbert Strang / MIT OpenCourseWare',
        license: 'CC BY-NC-SA 4.0',
        uri: 'https://ocw.mit.edu/courses/18-06sc-linear-algebra-fall-2011/resources/lecture-15-projections-onto-subspaces/',
        trustWhy: '大学公开课，与投影主题直接对应；英文，需自己定位到具体讲次。',
        fillsGap: ['本节无外部来源'],
        limitations: '许可为 NC，不得用于商业用途；引用需注明出处。',
        mappingHint: '第 15 讲讨论投影与最小二乘',
      },
      {
        id: 'res.discovered.wiki-linear-least-squares',
        kind: 'web',
        title: 'Linear least squares — Wikipedia',
        author: 'Wikipedia contributors',
        license: 'CC BY-SA 4.0',
        uri: 'https://en.wikipedia.org/wiki/Linear_least_squares',
        trustWhy: '百科全书条目，可作英文原始表述对照；不宜作为唯一依据。',
        fillsGap: ['缺英文原始表述'],
        limitations: 'CC BY-SA 要求署名并以相同许可共享；条目质量随编辑变化。',
        mappingHint: '投影矩阵 P = A(AᵀA)⁻¹Aᵀ 的定义',
      },
    ],
  };
}

export interface ManifestResource {
  id: string;
  origin: 'discovered';
  kind: string;
  title: string;
  author: string;
  license: string;
  uri: string;
  status: 'candidate';
  note: string;
}

export function candidateToResource(c: ResourceCandidate): ManifestResource {
  return {
    id: c.id,
    origin: 'discovered',
    kind: c.kind,
    title: c.title,
    author: c.author,
    license: c.license,
    uri: c.uri,
    status: 'candidate',
    note: [c.trustWhy, c.mappingHint && `对应：${c.mappingHint}`, c.fillsGap.length && `填补：${c.fillsGap.join('、')}`, `局限：${c.limitations}`]
      .filter(Boolean)
      .join(' '),
  };
}

export interface Manifest {
  schemaVersion: string;
  kbId: string;
  resources: ManifestResource[];
  spans: unknown[];
  [k: string]: unknown;
}

/** 把采纳的候选并进清单：按 id 与 uri 去重，保留原有 spans / coverage，不覆盖读者已登记的内容。 */
export function mergeManifest(existing: Manifest | null, adopted: ResourceCandidate[], kbId: string): Manifest {
  const base: Manifest = existing ?? { schemaVersion: '1.1', kbId, resources: [], spans: [] };
  const resources = [...base.resources];
  const seenId = new Set(resources.map((r) => r.id));
  const seenUri = new Set(resources.map((r) => r.uri).filter(Boolean));
  for (const c of adopted) {
    if (seenId.has(c.id) || seenUri.has(c.uri)) continue;
    resources.push(candidateToResource(c));
    seenId.add(c.id);
    seenUri.add(c.uri);
  }
  return { ...base, kbId: base.kbId || kbId, resources };
}

export async function discoverResources(
  m: ModelConfig | null,
  ws: Workspace,
  lesson: OrganizeLesson,
  gaps: string[],
  searchKey?: string,
  signal?: AbortSignal,
  onDelta?: (p: { text: string; thinking: number }) => void,
): Promise<Discovery> {
  let searchNote = '';
  if (searchKey) {
    const query = [lesson.title, ...gaps].join(' ').slice(0, 120);
    try {
      const hits = await searchBocha(searchKey, query, signal);
      if (hits.length) {
        return {
          sample: false,
          live: true,
          candidates: hits.map((h, i) => ({
            id: `res.web.${i + 1}`,
            kind: 'web',
            title: h.title,
            author: h.siteName,
            license: '待核对',
            uri: h.url,
            trustWhy: `联网检索命中${h.siteName ? `（${h.siteName}）` : ''}${h.date ? `，${h.date.slice(0, 10)}` : ''}。`,
            fillsGap: gaps.length ? gaps : ['本节无外部来源'],
            limitations: '联网检索结果：内容与许可未核对，采纳前请自行核对；讲义只引用不复制。',
            mappingHint: h.snippet.slice(0, 80),
          })),
          stillMissing: [],
          recommendation: '以上为实时联网检索候选，许可待核对；采纳后讲义只引用不复制，不要因为补了来源就删掉自己的推导。',
        };
      }
      searchNote = '联网检索没有找到相关网页。';
    } catch (e) {
      if (signal?.aborted) throw e;
      searchNote = `联网检索不可用（${(e as Error).message}）`;
    }
  }
  if (!m) {
    const s = sampleCandidates();
    return searchNote ? { ...s, stillMissing: [`${searchNote}以下为预置样例候选。`, ...s.stillMissing] } : s;
  }
  const opened = await openStore(ws);
  if (opened.status === 'auth') throw new ModelError('要先在左栏重新授权这个本地文件夹。');
  if (opened.status === 'missing') throw new ModelError(opened.message);
  const prompt = await promptFor('workspace.resources', opened.store);
  const input = {
    intent: `为讲义「${lesson.title}」补齐公开、有许可的对照来源`,
    chapter: { title: lesson.title, goal: lesson.sections.join('；') },
    gaps: gaps.length ? gaps : ['本节无外部来源'],
    policy: { allowWeb: true, allowPaid: false, languages: ['zh', 'en'] },
  };
  const messages: ChatMessage[] = [
    { role: 'system', content: prompt.text },
    { role: 'user', content: `## 输入\n${JSON.stringify(input, null, 2)}\n\n## 这一次要输出的\n只输出资源发现 JSON（status / candidates / stillMissing / recommendation）。每条候选必须有 uri 与 license，status 一律 candidate；找不到就如实写 stillMissing。` },
  ];
  const parsed = parseCandidates(await extractJsonWithRepair(m, await chat(m, messages, signal, 8192, onDelta, 'workspace.discover', { noContinue: true }), signal, onDelta, 'workspace.discover'));
  return { ...parsed, sample: false, recommendation: searchNote ? `${searchNote} ${parsed.recommendation}` : parsed.recommendation };
}

/* ---------- 讲义生成 ---------- */

export interface LessonDraft {
  status: 'ok' | 'insufficient' | 'needs-scope';
  markdown: string;
  unresolved: string[];
  sample: boolean;
}

export function parseDraft(raw: unknown): { status: LessonDraft['status']; markdown: string; unresolved: string[] } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const status = o.status === 'insufficient' || o.status === 'needs-scope' ? o.status : 'ok';
  return { status, markdown: str(o.markdown), unresolved: strList(o.unresolved) };
}

/** 无 key 的示例讲义：示例知识库里人工核对过的教材体讲义，明确标注示例。 */
export function sampleLesson(): string {
  return demoLesson.replace(/\r\n/g, '\n');
}

const norm = (s: string): string => s.replace(/[\s　]+/g, '');

/** 把现有讲义按二级标题切节，保留首个二级标题前的引子（frontmatter / 章标题 / 导语）。 */
export function splitSections(md: string | null): { preamble: string; sections: { heading: string; body: string }[] } {
  if (!md) return { preamble: '', sections: [] };
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const preamble: string[] = [];
  const sections: { heading: string; body: string }[] = [];
  let cur: { heading: string; body: string[] } | null = null;
  for (const line of lines) {
    const m = /^##\s+(.*)$/.exec(line);
    if (m) {
      if (cur) sections.push({ heading: cur.heading, body: cur.body.join('\n').trim() });
      cur = { heading: m[1]!.trim(), body: [] };
    } else if (cur) cur.body.push(line);
    else preamble.push(line);
  }
  if (cur) sections.push({ heading: cur.heading, body: cur.body.join('\n').trim() });
  return { preamble: preamble.join('\n').trim(), sections };
}

/** 骨架兜底：确保一节以二级标题开头。模型漏写或写成一级标题时程序补齐/降级，正文一字不动。 */
export function ensureHeading(section: string, md: string): string {
  const t = md.trim();
  if (/^##\s/.test(t)) return t;
  const lines = t.split('\n');
  if (/^#\s/.test(lines[0]!)) {
    lines[0] = '#' + lines[0];
    return lines.join('\n');
  }
  return `## ${section}\n\n${t}`;
}

/** 取一节正文的第一句散文做摘要，供下一节承接——有界上下文，不重发前序全文。 */
export function firstSentence(md: string): string {
  const line = md
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !/^[#>|[-]/.test(l) && !l.startsWith('!') && !l.startsWith('^')) ?? '';
  return line.length > 120 ? line.slice(0, 120) + '…' : line;
}

/** 程序拼装：章引子（修订时保留旧 frontmatter/标题）＋逐节正文＋目录未覆盖的旧节全文（保真，不丢内容）。 */
export function assembleLesson(title: string, parts: string[], leftover: { heading: string; body: string }[], preamble = ''): string {
  const head = preamble.trim() ? preamble.trim() : `# ${title}`;
  const body = parts.filter((p) => p.trim()).join('\n\n');
  const tail = leftover.map((s) => `## ${s.heading}\n\n${s.body}`).join('\n\n');
  return [head, body, tail].filter((x) => x.trim()).join('\n\n') + '\n';
}

/* ---------- 逐节确定性检查（agent 工作方式的「检查＋修复」：结构性问题程序自己抓，不靠模型自觉） ---------- */

export interface SectionCheckCtx {
  /** 清单 spans 里的 span id；null = 没读到清单（按「没有任何片段」处理） */
  spanIds: ReadonlySet<string> | null;
  /** 扫描件教材名与该节给定页区间：页码引用必须落在里面；null = 本节无书页 */
  scan: { name: string; from: number; to: number } | null;
}

/** 栏目骨架里必需的四个块（NOTE_GENERATION §3.5/R14），允许 focus 的 + 与 exercise/training 答案折叠的 - 变体。 */
const REQUIRED_BLOCKS = [
  ['problem', '问题探讨'],
  ['focus', '本节聚焦'],
  ['training', '思维训练'],
  ['exercise', '练习与应用'],
] as const;

/** 摘掉围栏代码块再查结构，避免示例代码里的标记误报。 */
const stripFences = (md: string): string => md.replace(/```[\s\S]*?```/g, '');

/** 逐节草稿的确定性检查：栏目齐全、资源卡 span id 存在、不伪造页码、不带 frontmatter/章标题。返回问题清单，空 = 过。 */
export function checkSectionDraft(md: string, ctx: SectionCheckCtx): string[] {
  const issues: string[] = [];
  const body = stripFences(md.trim());
  for (const [tag, name] of REQUIRED_BLOCKS) {
    if (!new RegExp(`^>\\s*\\[!${tag}\\][+\\-]?`, 'm').test(body)) issues.push(`缺必需栏目「${name}」（> [!${tag}]）。`);
  }
  const cards = [...body.matchAll(/^>\s*\[!res\][+\-]?[^\S\n]*([^\s@\]]+)?/gm)].map((m) => m[1]);
  for (const id of cards) {
    if (!id || !/^s\.[\w-]+$/.test(id)) {
      issues.push('资源卡 > [!res] 后面没有紧跟 span id（形如 s.xxx）。');
      continue;
    }
    if (ctx.spanIds && !ctx.spanIds.has(id)) issues.push(`资源卡引用的 span id「${id}」不在清单里。`);
    else if (!ctx.spanIds) issues.push(`资源卡引用了「${id}」，但清单里没有任何片段（spans 为空）。`);
  }
  if (ctx.scan) {
    const { name, from, to } = ctx.scan;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of body.matchAll(new RegExp(`《?${esc}》?\\s*第\\s*(\\d+)\\s*页`, 'g'))) {
      const p = Number(m[1]);
      if (p < from || p > to) issues.push(`页码引用《${name}》第 ${p} 页不在本节给定页区间（第 ${from}–${to} 页）。`);
    }
  }
  if (/^---\s*$/.test(body.split('\n')[0] ?? '')) issues.push('这一节不该带 frontmatter（开头是 --- 分隔线）。');
  if (/^#\s/m.test(body)) issues.push('正文里出现了一级标题（# 章标题），这一节只能以「## 节标题」开头。');
  return issues;
}

export type LessonProgress = (done: number, total: number, section: string, delta?: { chars: number; thinking: number }) => void;

/* ---------- 扫描件书页（2026-11-28 简化指令：页区间由整理方案里模型直接报，程序照区间渲染发图） ---------- */

/** 读书页带回的要点 JSON（宽松解析，格式瑕疵不丢内容） */
export function parseNotes(raw: unknown): { notes: string[]; missing: string[] } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean) : []);
  return { notes: list(o.notes).slice(0, 30), missing: list(o.missing).slice(0, 10) };
}

interface SectionScan {
  scan: ScanRef;
  label: string;
  from: number;
  to: number;
  parts: ContentPart[];
}

/**
 * 为当前这节取教材书页并渲染：页区间优先取整理方案里模型直接报的 pages[i]（B 方案）；
 * pages[i] 缺省（方案没带页码，如续轮方案漏报或整页重载后方案丢失）时，退回页码索引
 * （本机索引）里同一本书、同一讲记下的页区间。程序只按区间渲染书页图 @1100px；
 * pages[i] 为 null（模型明确说这节没有书页图支撑）就跳过，不拿索引里的旧页码覆盖。
 */
async function sectionScan(lesson: OrganizeLesson, sectionIndex: number, scans: ScanRef[], index: ScanBookRecord | null): Promise<SectionScan | null> {
  const scan = scans[0];
  if (!scan || !scan.file) return null;
  const own = lesson.pages?.[sectionIndex];
  const fromIndex =
    own === undefined
      ? (index?.lessons?.find((l) => l.file === lesson.file || l.title === lesson.title)?.pages?.[sectionIndex] ?? null)
      : null;
  const range = own ?? fromIndex;
  if (!range) return null;
  const label = lesson.sections[sectionIndex] ?? lesson.title;
  const parts = await renderFilePages(scan.file, range.from, range.to, SCAN_PAGE_LONG_EDGE);
  return { scan, label, from: range.from, to: range.to, parts };
}

/** 用户放进讲义面板的资料 → 每节请求里附的文字说明（图片另作 ContentPart 附带，见 generateLesson） */
function describeUserMaterial(attachments: Attachment[]): string {
  const lines: string[] = ['## 你放进讲义面板的资料'];
  for (const f of attachments) {
    if (f.kind === 'text') lines.push(`### 文件：${f.name}${f.cut ? '（太长，只附前一部分）' : ''}\n\`\`\`\n${f.text}\n\`\`\``);
    else if (f.kind === 'pdf') lines.push(`### PDF：${f.name}（共 ${f.total} 页）\n${f.pages.slice(0, 8).map((t, i) => `[第 ${i + 1} 页]\n${t}`).join('\n\n')}`);
    else if (f.kind === 'url') lines.push(f.text ? `### 网页：${f.name}\n${f.text}` : `### 网页：${f.name}\n（没有读到正文，只有地址${f.note ? `：${f.note}` : ''}）`);
    else if (f.kind === 'image') lines.push(`### 截图：${f.name}（见随附图片）`);
    else if (f.kind === 'binary') lines.push(`### 文件：${f.name}（读不了正文：${f.note}）`);
    else lines.push(`### 扫描版 PDF：${f.name}（没有文字层；这一节若要用到它的书页，请先经「整理」步骤带出页区间）`);
  }
  return lines.join('\n\n');
}

/**
 * 逐节生成：程序按目录搭轻骨架（节标题/栏目顺序由 §3.5 固定），模型在每节有界请求里自由写正文。
 * 每节只带「全目录目标＋本节资源＋前序各节一句话摘要」，避免单次从零写整篇撞输出上限熔断。
 * 修订按节定位：只把该节旧文作为 existing_note 传给模型，目录未覆盖的旧节由程序原样保留（保真优先）。
 * 单节失败不拖垮整篇：保留旧节全文或标注待补，其余节照常生成。
 * scans（整理步骤带出的扫描件句柄）非空时：每节按整理方案里模型报的页区间（pages[i]）渲染书页图随消息发送，
 * pages[i] 缺省时退回页码索引（本机索引）里同一本书记下的页区间（讲义生成不重读整书）；
 * 一节书页超过 SCAN_BATCH_IMAGES 张时先分批读书页要点，再把要点随正文请求发出（图不重发）。
 * refine（续轮的补充指令）非空时写进每节请求的 user_context.refine_instruction。
 * attachments（讲义面板里用户自己放进的资料）非空时：作为 user-import 来源登记，正文/网页文字随每节请求附上，截图作为图片附带。
 */
export async function generateLesson(
  m: ModelConfig | null,
  ws: Workspace,
  lesson: OrganizeLesson,
  adopted: ResourceCandidate[],
  existingNote: string | null,
  signal?: AbortSignal,
  onProgress?: LessonProgress,
  scans?: ScanRef[],
  refine?: string,
  attachments?: Attachment[],
): Promise<LessonDraft> {
  if (!m) return { status: 'ok', markdown: sampleLesson(), unresolved: ['示例讲义：取自示例知识库，不是针对你的资料生成。'], sample: true };
  const opened = await openStore(ws);
  if (opened.status === 'auth') throw new ModelError('要先在左栏重新授权这个本地文件夹。');
  if (opened.status === 'missing') throw new ModelError(opened.message);
  const prompt = await promptFor('note.generate', opened.store);
  if (scans?.length) prompt.text = `${prompt.text}\n\n${watermarkHint()}`;
  const manifest = await loadManifest(opened.store);
  const spanIds: ReadonlySet<string> | null = manifest
    ? new Set(
        (Array.isArray(manifest.spans) ? manifest.spans : [])
          .map((s) => (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' ? (s as { id: string }).id : ''))
          .filter(Boolean),
      )
    : null;
  // 页码索引兜底：方案 pages[i] 缺省时按「书名:大小」找回这本书、同一讲记下的页区间（讲义生成不重读整书）
  const scanIndex = scans?.length ? await loadScanIndex() : null;
  const scanRec = ((): ScanBookRecord | null => {
    if (!scans?.length || !scanIndex) return null;
    const f = scans[0]!.file;
    if (!f || typeof f.size !== 'number') return null;
    const rec = scanIndex.books[bookKey(scans[0]!.name, f.size)];
    return rec && Array.isArray(rec.lessons) ? rec : null;
  })();
  const sections = lesson.sections.length ? lesson.sections : [lesson.title];
  const existing = splitSections(existingNote);
  const sources = [
    ...adopted.map((c) => ({ id: c.id, origin: 'discovered', kind: c.kind, title: c.title, license: c.license, uri: c.uri, permission: 'paraphrase-only' })),
    ...(attachments ?? []).flatMap((a, i) => {
      if (a.kind === 'binary' || a.kind === 'pdfscan') return [];
      const kind = a.kind === 'text' ? 'note' : a.kind === 'pdf' ? 'pdf' : a.kind === 'url' ? 'web' : 'photo-of-notes';
      return [{ id: `user.material.${i + 1}`, origin: 'user-import', kind, title: a.name, license: '读者自有资料（不公开）', uri: '', permission: 'paraphrase-only' }];
    }),
  ];
  const used = new Set<string>();
  const parts: string[] = [];
  const unresolved: string[] = [];
  const prior: { title: string; takeaways: string[] }[] = [];
  let okCount = 0;

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i]!;
    onProgress?.(i, sections.length, section);
    const prev = existing.sections.find((s) => norm(s.heading) === norm(section));
    if (prev) used.add(prev.heading);
    const stepBase = `workspace.lesson.${i + 1}/${sections.length}`;
    const scanInfo = scans?.length ? await sectionScan(lesson, i, scans, scanRec) : null;
    const src = [...sources];
    if (scanInfo) {
      // 扫描件教材也进 sources：私有教材只转述；没有采纳资源时 sources 不为空，模型才动笔
      src.push({
        id: `scan.${scanInfo.scan.name}.${scanInfo.from}-${scanInfo.to}`,
        origin: 'user-import',
        kind: 'pdf',
        title: `${scanInfo.scan.name} 第 ${scanInfo.from}–${scanInfo.to} 页`,
        license: '读者自有教材（不公开）',
        uri: '',
        permission: 'paraphrase-only',
      });
    }
    const request = {
      task: prev ? 'revise' : 'create',
      course: { title: ws.name, level: '本科' },
      chapter: { title: section, goal: section },
      prior_chapters: prior.slice(-3),
      sources: src,
      user_context: { existing_note: prev?.body ?? null, protect_anchors: [], refine_instruction: refine ?? null },
      depth: 'standard',
      locale: 'zh-CN',
    };
    const noteText = `## NoteRequest\n${JSON.stringify(request, null, 2)}\n\n## 这一次要输出的\n只写「${section}」这一节，返回 NoteDraft JSON（status / markdown / unresolved）。markdown 以「## ${section}」开头，含本节栏目（问题探讨 / 本节聚焦 / 正文 / 思维训练 / 练习与应用）、资源卡（> [!res] span id）与证据标注；不要 frontmatter、不要章标题、不要写其他节。这是整篇讲义「${lesson.title}」的第 ${i + 1}/${sections.length} 节，前序各节摘要见 prior_chapters，正文开头要承接上一节留下的问题。资源只引用不复制；没有来源的断言标 original-explanation 或 > [!unsourced]，不伪造出处。`;
    const ownImages: ContentPart[] = [];
    let ownText = '';
    if (attachments?.length) {
      ownText = `\n\n${describeUserMaterial(attachments)}`;
      for (const a of attachments) if (a.kind === 'image') ownImages.push({ type: 'image', mediaType: a.mediaType, data: a.data });
    }
    let content: string | ContentPart[] = ownImages.length ? [{ type: 'text', text: noteText + ownText }, ...ownImages] : noteText + ownText;
    if (scanInfo) {
      const { scan, label, from, to, parts } = scanInfo;
      if (parts.length > SCAN_BATCH_IMAGES) {
        // 一节书页超出一条消息：先分批读书页要点，再把要点随正文请求发出（图不重发）
        const chunks = Math.ceil(parts.length / SCAN_BATCH_IMAGES);
        const notes: string[] = [];
        const missing: string[] = [];
        for (let k = 0; k < chunks; k++) {
          const slice = parts.slice(k * SCAN_BATCH_IMAGES, (k + 1) * SCAN_BATCH_IMAGES);
          const fromP = from + k * SCAN_BATCH_IMAGES;
          const toP = fromP + slice.length - 1;
          const readLabel = `${section}（读书页 ${k + 1}/${chunks}）`;
          onProgress?.(i, sections.length, readLabel);
          const readText = `## 扫描版教材书页：《${scan.name}》第 ${fromP}–${toP} 页（本批用于「${label}」这一节）\n\n图片编号从这条消息的第一张图起连续数：第 [1]–[${slice.length}] 张依次是 PDF 第 ${fromP}–${toP} 页。\n\n按提示词输出这批书页的要点 JSON（notes / missing），只输出 JSON，不要别的话。`;
          try {
            const parsed = parseNotes(
              await extractJsonWithRepair(
                m,
                await chat(
                  m,
                  [
                    { role: 'system', content: prompt.text },
                    { role: 'user', content: [{ type: 'text', text: readText }, ...slice] },
                  ],
                  signal,
                  8192,
                  (p) => onProgress?.(i, sections.length, readLabel, { chars: p.text.length, thinking: p.thinking }),
                  `${stepBase}.read.${k + 1}/${chunks}`,
                  { noContinue: true },
                ),
                signal,
                (p) => onProgress?.(i, sections.length, readLabel, { chars: p.text.length, thinking: p.thinking }),
                `${stepBase}.read.${k + 1}/${chunks}`,
              ),
            );
            notes.push(...parsed.notes);
            missing.push(...parsed.missing);
          } catch (e) {
            if (signal?.aborted) throw e;
            missing.push(`第 ${fromP}–${toP} 页书页读出失败：${(e as Error).message}`);
          }
        }
        const summary = `## 本节的教材书页（书页图太多，程序已分批读过，图片不重发）\n\n- 《${scan.name}》第 ${from}–${to} 页（本批用于「${label}」这一节）。\n- 已读出的要点：\n${notes.map((n) => `  - ${n}`).join('\n') || '  （要点为空）'}\n${missing.length ? `- 书页读不出的地方：${missing.join('；')}\n` : ''}\n写作只按这些要点与给定页码写，不编造书页里没有的内容。`;
        content = ownImages.length ? [{ type: 'text', text: `${noteText}\n\n${summary}${ownText}` }, ...ownImages] : `${noteText}\n\n${summary}${ownText}`;
      } else {
        const scanText = `## 本节的教材书页\n\n《${scan.name}》第 ${from}–${to} 页（本批用于「${label}」这一节），共 ${parts.length} 张图。图片编号从这条消息的第一张图起连续数：第 [1]–[${parts.length}] 张依次是 PDF 第 ${from}–${to} 页。按书页写本节，引用教材就用这些真实页码，不换算印刷页码、不编造页码。`;
        content = [{ type: 'text', text: `${noteText}\n\n${scanText}${ownText}` }, ...parts, ...ownImages];
      }
    }
    const messages: ChatMessage[] = [
      { role: 'system', content: prompt.text },
      { role: 'user', content },
    ];
    let draft: ReturnType<typeof parseDraft>;
    try {
      draft = parseDraft(
        await extractJsonWithRepair(
          m,
          await chat(
            m,
            messages,
            signal,
            8192,
            (p) => onProgress?.(i, sections.length, section, { chars: p.text.length, thinking: p.thinking }),
            stepBase,
            { noContinue: true },
          ),
          signal,
          (p) => onProgress?.(i, sections.length, section, { chars: p.text.length, thinking: p.thinking }),
          stepBase,
        ),
      );
    } catch (e) {
      if (signal?.aborted) throw e;
      unresolved.push(`「${section}」生成失败：${(e as Error).message}`);
      parts.push(prev ? `## ${prev.heading}\n\n${prev.body}` : `## ${section}\n\n> [!unsourced] 本节生成失败，待重试。`);
      continue;
    }
    if (draft.status === 'ok' && draft.markdown.trim()) {
      let md = ensureHeading(section, draft.markdown);
      const checkCtx: SectionCheckCtx = { spanIds, scan: scanInfo ? { name: scanInfo.scan.name, from: scanInfo.from, to: scanInfo.to } : null };
      let issues = checkSectionDraft(draft.markdown, checkCtx);
      if (issues.length) {
        // 检查没过的节单独重写一次：问题清单随该节原文交回模型（书页图在对话上文里，不重发）
        const fixStep = `${stepBase}.rewrite`;
        const fixLabel = `${section}（检查未过，重写）`;
        onProgress?.(i, sections.length, fixLabel);
        try {
          const spanHint = spanIds?.size
            ? `## 清单里现有的 span id（资源卡只能引用这些）\n${[...spanIds].slice(0, 24).join('、')}${spanIds.size > 24 ? ' 等' : ''}\n`
            : `## 清单里没有可引用的片段\n这节没有外部来源支撑时不要写资源卡，无来源的断言标 > [!unsourced]。\n`;
          const fixText = `## 上一版这一节\n${md}\n\n## 程序检查没通过的问题\n${issues.map((x) => `- ${x}`).join('\n')}\n\n${spanHint}\n## 这一次要做的\n按上面的问题重写「${section}」这一节，返回 NoteDraft JSON（status / markdown / unresolved），其余契约与格式不变，markdown 仍以「## ${section}」开头、只写这一节。`;
          const raw = await chat(
            m,
            [...messages, { role: 'user', content: fixText }],
            signal,
            8192,
            (p) => onProgress?.(i, sections.length, fixLabel, { chars: p.text.length, thinking: p.thinking }),
            fixStep,
            { noContinue: true },
          );
          const fixed = parseDraft(
            await extractJsonWithRepair(m, raw, signal, (p) => onProgress?.(i, sections.length, fixLabel, { chars: p.text.length, thinking: p.thinking }), fixStep),
          );
          if (fixed.status === 'ok' && fixed.markdown.trim()) {
            const md2 = ensureHeading(section, fixed.markdown);
            const issues2 = checkSectionDraft(fixed.markdown, checkCtx);
            if (issues2.length < issues.length) {
              md = md2;
              issues = issues2;
            }
          }
        } catch (e) {
          if (signal?.aborted) throw e;
          unresolved.push(`「${section}」检查未过（${issues.join('；')}），重写失败（${(e as Error).message}），保留原节。`);
          issues = [];
        }
        if (issues.length) unresolved.push(`「${section}」重写后仍有问题：${issues.join('；')}`);
      }
      parts.push(md);
      okCount++;
      const summary = firstSentence(md);
      prior.push({ title: section, takeaways: summary ? [summary] : [] });
      unresolved.push(...draft.unresolved);
    } else {
      unresolved.push(`「${section}」：${draft.unresolved.join('；') || '模型认为资料不足，没有写这一节。'}`);
      parts.push(prev ? `## ${prev.heading}\n\n${prev.body}` : `## ${section}\n\n> [!unsourced] 本节资料不足，待补。`);
    }
  }
  onProgress?.(sections.length, sections.length, '');
  const leftover = existing.sections.filter((s) => !used.has(s.heading));
  if (!okCount && !existing.sections.length) return { status: 'insufficient', markdown: '', unresolved, sample: false };
  return { status: 'ok', markdown: assembleLesson(lesson.title, parts, leftover, existing.preamble), unresolved, sample: false };
}

/** 讲义 + 采纳的资源清单 → 一组提案（讲义新建或更新，清单合并），共用一道预览与撤销。 */
export function lessonChanges(
  lessonFile: string,
  markdown: string,
  noteExists: boolean,
  manifest: Manifest | null,
  adopted: ResourceCandidate[],
  kbId: string,
): ChangeSet {
  const changes: FileChange[] = [
    { op: noteExists ? 'update' : 'create', path: lessonFile, content: markdown, reason: `生成教材体讲义：${lessonFile}` },
  ];
  if (adopted.length) {
    const merged = mergeManifest(manifest, adopted, kbId);
    changes.push({ op: manifest ? 'update' : 'create', path: MANIFEST_PATH, content: JSON.stringify(merged, null, 2) + '\n', reason: `登记 ${adopted.length} 条候选资源（status=candidate，采纳与否仍由你决定）` });
  }
  return { title: '生成讲义与资源卡', changes };
}

/** 读现有清单（不存在或损坏时返回 null，不抛错丢内容）。 */
export async function loadManifest(store: WorkspaceStore): Promise<Manifest | null> {
  try {
    return await readJson<Manifest>(store, MANIFEST_PATH);
  } catch {
    return null;
  }
}