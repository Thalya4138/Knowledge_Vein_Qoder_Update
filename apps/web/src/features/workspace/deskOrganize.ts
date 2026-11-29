import { chat, extractJsonWithRepair, ModelError, type ContentPart, type StreamProgress } from '../../ai/chat';
import { promptFor } from '../../ai/prompts';
import { openStore } from '../../store/open';
import type { Workspace } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';
import { readUrl, type Attachment } from '../connection/exploreAi';
import { watermarkHint } from '../connection/pdf';
import { pdfFilePages, renderFilePages } from '../connection/scannedPdf';
import type { ChangeSet, FileChange } from './changes';
import { bookKey, loadScanIndex, recordScanBook, type ScanBookRecord, type ScanIndex } from './scanIndex';

/**
 * 步骤 1 · 整理资料与拟讲义目录（workspace.organize）。
 * 读附件（文本 / PDF 正文 / 网页 / 截图）与工作区文件清单是确定性的；
 * 「建哪些文件夹、改什么名、目录怎么排」交给模型，程序把方案做成 FileChange 提案，
 * 用户预览差异、确认后才落盘（changes.ts），可一步撤销。无 key 时给标注「示例」的确定性方案。
 * 扫描版 PDF（2026-11-28 简化指令）：不读目录、不按点名章节选页——整本书按页渲染成图直发，
 * 超出一次请求就分批读页出片段、最后纯文字合并；每节用哪几页由模型在方案里直接报，程序只验不越界。
 * 读出的页码记进页码索引（scanIndex.ts），续轮不再重发整本书页图：模型按方案 JSON 里记的页码修正。
 */

export interface OrganizeMove {
  from: string;
  to: string;
  why: string;
}

/** 讲义一节对应的教材页区间（模型在整理方案里报 PDF 页码，程序只验不超出书页数） */
export interface LessonPages {
  from: number;
  to: number;
}

export interface OrganizeLesson {
  file: string;
  title: string;
  sections: string[];
  /** 与 sections 下标对齐的教材页区间；null = 这一节没有书页图支撑 */
  pages?: (LessonPages | null)[];
}

export interface OrganizePlan {
  status: 'ok' | 'insufficient';
  summary: string;
  folders: string[];
  moves: OrganizeMove[];
  lessons: OrganizeLesson[];
  stillMissing: string[];
  /** 模型直接问读者要的资料 / 指令（显示在面板里，读者可以续轮回复） */
  ask?: string[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** 模型报的一节页区间：两个页码都取整、from >= 1、to >= from，否则视为非法（null） */
const range = (v: unknown): LessonPages | null => {
  const x = (v ?? {}) as Record<string, unknown>;
  const n = (u: unknown): number =>
    typeof u === 'number' ? Math.round(u) : typeof u === 'string' && /^\d+$/.test(u.trim()) ? parseInt(u.trim(), 10) : NaN;
  const from = n(x.from);
  const to = n(x.to);
  return Number.isFinite(from) && Number.isFinite(to) && from >= 1 && to >= from ? { from, to } : null;
};

/** 把模型返回的 JSON 规整成方案：丢掉非法项，限制数量，绝不因为格式瑕疵而抛错丢内容。 */
export function parsePlan(raw: unknown): OrganizePlan {
  const o = (raw ?? {}) as Record<string, unknown>;
  const moves: OrganizeMove[] = (Array.isArray(o.moves) ? o.moves : [])
    .map((m) => {
      const x = (m ?? {}) as Record<string, unknown>;
      return { from: str(x.from), to: str(x.to), why: str(x.why) };
    })
    .filter((m) => m.from && m.to && m.from !== m.to)
    .slice(0, 60);
  const lessons: OrganizeLesson[] = (Array.isArray(o.lessons) ? o.lessons : [])
    .map((l) => {
      const x = (l ?? {}) as Record<string, unknown>;
      const title = str(x.title);
      const file = str(x.file) || (title ? `notes/${title}.md` : '');
      const sections = strList(x.sections).slice(0, 12);
      const pages = Array.isArray(x.pages)
        ? sections.map((_, i) => range((x.pages as unknown[])[i] ?? null))
        : undefined;
      return { file, title: title || file.replace(/^notes\//, '').replace(/\.md$/, ''), sections, pages };
    })
    .filter((l) => l.file && /\.md$/i.test(l.file))
    .slice(0, 20);
  return {
    status: o.status === 'insufficient' ? 'insufficient' : 'ok',
    summary: str(o.summary),
    folders: strList(o.folders).slice(0, 30),
    moves,
    lessons,
    stillMissing: strList(o.stillMissing).slice(0, 20),
    ask: strList(o.ask).slice(0, 10),
  };
}

/** 附件的可读正文拼成给模型的一段话；截图作为图片随附。 */
export function organizeContent(listing: string[], attachments: Attachment[], instruction: string): ContentPart[] {
  const parts: string[] = ['## 当前工作区的文件清单', listing.length ? listing.map((p) => `- ${p}`).join('\n') : '（空工作区）'];
  const att: string[] = [];
  for (const f of attachments) {
    if (f.kind === 'text') att.push(`### 文件：${f.name}${f.cut ? '（太长，只附前一部分）' : ''}\n\`\`\`\n${f.text}\n\`\`\``);
    if (f.kind === 'pdf') att.push(`### PDF：${f.name}（共 ${f.total} 页）\n${f.pages.slice(0, 8).map((t, i) => `[第 ${i + 1} 页]\n${t}`).join('\n\n')}`);
    if (f.kind === 'url') att.push(f.text ? `### 网页：${f.name}\n${f.text}` : `### 网页：${f.name}\n（没有读到正文，只有地址）`);
    if (f.kind === 'image') att.push(`### 截图：${f.name}（见随附图片）`);
    if (f.kind === 'binary') att.push(`### 文件：${f.name}（读不了正文：${f.note}）`);
    if (f.kind === 'pdfscan') att.push(`### 扫描版 PDF：${f.name}（没有文字层；程序把整本书按页渲染成书页图，按消息里的分批说明发送）`);
  }
  if (att.length) parts.push(`## 读者放入的资料\n${att.join('\n\n')}`);
  parts.push(`## 读者的整理要求\n${instruction.trim() || '（没有写要求，按资料内容自行判断）'}`);
  parts.push('## 这一次要输出的\n只输出整理方案 JSON（status / summary / folders / moves / lessons / stillMissing），不要别的话。');
  const content: ContentPart[] = [{ type: 'text', text: parts.join('\n\n') }];
  for (const f of attachments) if (f.kind === 'image') content.push({ type: 'image', mediaType: f.mediaType, data: f.data });
  return content;
}

/* ---------- 扫描版 PDF：整本书直发（2026-11-28 简化指令，不再读目录、不再按章节选页） ---------- */

/** 一条消息的图片上限（1100px 长边页图，真实供应商上限待用户 key 实测） */
export const SCAN_BATCH_IMAGES = 40;
/** 整本书页图的长边像素（目录读图实测够用） */
export const SCAN_PAGE_LONG_EDGE = 1100;

/** 整理步骤带出来的扫描件句柄：讲义生成一步按方案里模型报的页区间逐节渲染书页 */
export interface ScanRef {
  name: string;
  file: File;
  numPages: number;
}

interface ScanBlock {
  name: string;
  file: File;
  numPages: number;
}

/** 附件里的扫描版 PDF：只打开取总页数（不渲染，哪个批次用就哪个批次渲染） */
async function buildScanBlocks(attachments: Attachment[], onStatus?: (s: string) => void): Promise<ScanBlock[]> {
  const out: ScanBlock[] = [];
  for (const f of attachments) {
    if (f.kind !== 'pdfscan') continue;
    onStatus?.(`正在打开《${f.name}》…`);
    out.push({ name: f.name, file: f.file, numPages: await pdfFilePages(f.file) });
  }
  return out;
}

/** 整本书按每批最多 SCAN_BATCH_IMAGES 页切成多个连续的 PDF 页区间 */
export function scanRanges(numPages: number): LessonPages[] {
  const out: LessonPages[] = [];
  for (let from = 1; from <= numPages; from += SCAN_BATCH_IMAGES) out.push({ from, to: Math.min(numPages, from + SCAN_BATCH_IMAGES - 1) });
  return out;
}

/** 一条消息的页图说明：书是哪本、这批是哪几页、PDF 页码怎么数（从第 1 页连续数，不是印刷页码） */
function bookPagesNote(block: ScanBlock, r: LessonPages, base: number): string {
  const n = r.to - r.from + 1;
  const whole = block.numPages <= SCAN_BATCH_IMAGES;
  return [
    `### 扫描版 PDF：${block.name}（全书共 ${block.numPages} 页，没有文字层；程序已把整本书按页渲染成书页图${whole ? '，这一次全部随消息发出' : '，分批发送'}）`,
    `这条消息的第 [${base + 1}]–[${base + n}] 张依次是 PDF 第 ${r.from}–${r.to} 页的书页图。`,
    'PDF 页码 = 整本书从第 1 页连续数的页码，不是书页上印的印刷页码。',
  ].join('\n\n');
}

/** 分批消息的文字说明：读者要求 + 本批页图说明；模型只回这一条消息对应的片段 JSON */
function batchText(instruction: string, block: ScanBlock, r: LessonPages): string {
  return [
    `## 读者的整理要求\n\n${instruction.trim() || '（没有写要求，按资料内容自行判断）'}`,
    bookPagesNote(block, r, 0),
    '按提示词输出这条消息对应的片段 JSON（fragments），不要别的话。',
  ].join('\n\n');
}

interface Fragment {
  range: string;
  notes: string[];
  lessons: { title: string; sections: string[] }[];
  missing: string[];
}

/** 分批读出的片段 JSON（宽松解析，格式瑕疵不丢内容） */
function parseFragments(raw: unknown): { fragments: Fragment[]; tocNotes: string[] } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const fragments: Fragment[] = (Array.isArray(o.fragments) ? o.fragments : [])
    .map((f) => {
      const x = (f ?? {}) as Record<string, unknown>;
      const lessons = (Array.isArray(x.lessons) ? x.lessons : [])
        .map((l) => {
          const y = (l ?? {}) as Record<string, unknown>;
          return { title: str(y.title), sections: strList(y.sections).slice(0, 12) };
        })
        .filter((l) => l.title)
        .slice(0, 6);
      return { range: str(x.range) || str(x.pages) || str(x.chapter), notes: strList(x.notes).slice(0, 10), lessons, missing: strList(x.missing).slice(0, 10) };
    })
    .filter((f) => f.range);
  return { fragments, tocNotes: strList(o.tocNotes).slice(0, 10) };
}

/** 最终请求（或单条消息）的正文：文件清单 + 资料 + 要求 + 片段 */
function mergeContent(
  listing: string[],
  attachments: Attachment[],
  instruction: string,
  blocks: ScanBlock[],
  fragmentJsons: string[],
): ContentPart[] {
  const extras: string[] = [];
  if (blocks.length) {
    extras.push('## 扫描版 PDF（本轮的整本书页图已在前面的分批消息里全部发过，这条合并消息不再重附图；下面的「书页片段」就是依据那些图读出的）');
    for (const b of blocks) extras.push(`### ${b.name}（全书共 ${b.numPages} 页）`);
  }
  if (fragmentJsons.length) {
    extras.push('## 此前各条消息读出的书页片段（JSON 原文，合并时以这些片段为准，不要重写它们没提的内容）');
    extras.push(...fragmentJsons);
  }
  extras.push('## 这一次要输出的\n按提示词合并，只输出整理方案 JSON，不要别的话。');
  const base = organizeContent(listing, attachments, instruction);
  const text = ((base.find((p) => p.type === 'text') as { type: 'text'; text: string }).text).replace(/\n*## 这一次要输出的[\s\S]*$/, '').trimEnd();
  const content: ContentPart[] = [{ type: 'text', text: `${text}\n\n${extras.join('\n\n')}` }];
  for (const p of base) if (p.type === 'image') content.push(p);
  return content;
}

/** 单条消息读懂全部书页：正文（清单 / 资料 / 要求）+ 页图说明 + 截图 + 整本书页图 */
function singleBatchContent(
  listing: string[],
  attachments: Attachment[],
  instruction: string,
  item: { block: ScanBlock; range: LessonPages; pages: ContentPart[] },
): ContentPart[] {
  const base = organizeContent(listing, attachments, instruction);
  const text = ((base.find((p) => p.type === 'text') as { type: 'text'; text: string }).text).replace(/\n*## 这一次要输出的[\s\S]*$/, '').trimEnd();
  const screenshotN = base.filter((p) => p.type === 'image').length;
  const body = [text, bookPagesNote(item.block, item.range, screenshotN)].join('\n\n');
  const content: ContentPart[] = [{ type: 'text', text: `${body}\n\n## 这一次要输出的\n只输出整理方案 JSON，不要别的话。` }];
  for (const p of base) if (p.type === 'image') content.push(p);
  content.push(...item.pages);
  return content;
}

/** 页码索引里当前这本书的记录（按「书名:大小」匹配）；没附扫描件或没记过就 null */
function scanBookRecord(index: ScanIndex, blocks: ScanBlock[]): ScanBookRecord | null {
  if (!blocks.length) return null;
  return index.books[bookKey(blocks[0]!.name, blocks[0]!.file.size)] ?? null;
}

/** 把这本书各节页码列成一段文字返还给模型（不发书页图时，模型标页码就用它） */
function recordedPagesNote(rec: ScanBookRecord | null): string | null {
  if (!rec || !Array.isArray(rec.lessons) || !rec.lessons.length) return null;
  const lines = rec.lessons.map((l) => {
    const sections = Array.isArray(l.sections) ? l.sections : [];
    const pages = Array.isArray(l.pages) ? l.pages : [];
    const secs = sections.map((s, i) => {
      const p = pages[i];
      return p && typeof p.from === 'number' && typeof p.to === 'number' ? `「${s}」PDF 第 ${p.from}–${p.to} 页` : `「${s}」未记页码`;
    });
    return `- ${l.title}${secs.length ? `：${secs.join('；')}` : ''}`;
  });
  return `《${rec.name}》（全书共 ${rec.numPages} 页，页码按整本书从第 1 页连续数，不是印刷页码）\n${lines.join('\n')}`;
}

/** 续轮正文：整本书页图不再重发，页码优先用索引里记下的记录返还；模型按已有方案 + 新要求修正 */
function followupContent(
  listing: string[],
  attachments: Attachment[],
  instruction: string,
  prior: { instruction: string; plan: string }[],
  recordedPages: string | null,
): ContentPart[] {
  // 扫描件这一轮不发书页图，正文里不再列「整本书按页渲染」；截图等其他资料照旧
  const base = organizeContent(listing, attachments.filter((a) => a.kind !== 'pdfscan'), instruction);
  const text = ((base.find((p) => p.type === 'text') as { type: 'text'; text: string }).text).replace(/\n*## 这一次要输出的[\s\S]*$/, '').trimEnd();
  const extras = [
    '## 此前的对话（续轮：读者又补充了指令或资料；整本书页图不再重发，页码以方案 JSON 里 lessons[].pages 记的为准，按它修正）',
    ...prior.map((p) => `读者：${p.instruction}\n\n你给的方案 JSON：\n${p.plan}`),
  ];
  if (recordedPages) {
    extras.push(`## 页码记录（本机索引）\n此前读整本书时已把各节对应页码记下，现在返还给你，按它标页码：\n${recordedPages}`);
  } else {
    extras.push('## 扫描版 PDF\n这一轮没有书页图，页码索引里也没有这本书记下的有效页码。需要页码就写进 ask（请读者重新附上书页图），不要编页码。');
  }
  extras.push('## 这一次要输出的\n按提示词修正，只输出整理方案 JSON，不要别的话。');
  const content: ContentPart[] = [{ type: 'text', text: `${text}\n\n${extras.join('\n\n')}` }];
  for (const p of base) if (p.type === 'image') content.push(p);
  return content;
}

/** 讲义逐节页区间：模型在方案里直接报 PDF 页码，程序只验不超出书页数（越界置 null）；没附扫描件就清空 */
export function attachLessonPages(plan: OrganizePlan, blocks: ScanBlock[]): OrganizePlan {
  if (!blocks.length) return { ...plan, lessons: plan.lessons.map((l) => ({ ...l, pages: undefined })) };
  // 多本书时用第一本的页数校验（一次整理多本扫描件的页数校验待实际使用再扩展）
  const numPages = blocks[0]!.numPages;
  return {
    ...plan,
    lessons: plan.lessons.map((l) => ({ ...l, pages: l.pages?.map((p) => (p && p.to <= numPages ? p : null)) })),
  };
}

/** 无 key 的示例方案：明确标注，给评委一个可预览、可撤销的具体提案，不冒充针对资料生成。 */
export function samplePlan(): OrganizePlan {
  return {
    status: 'ok',
    summary: '示例方案：接入你自己的模型后，会按你放入的资料给出整理方案与讲义目录。下面这份目录是预置示例，不是针对你的资料生成。',
    folders: ['notes'],
    moves: [],
    lessons: [{ file: 'notes/正交投影与最小二乘法.md', title: '正交投影与最小二乘法', sections: ['正交投影', '法方程与解的唯一性'] }],
    stillMissing: ['这是示例目录。接入模型后，缺哪些先修、哪些断言没有来源，会按你的资料如实列出。'],
  };
}

export async function deskOrganize(
  m: ModelConfig | null,
  ws: Workspace,
  attachments: Attachment[],
  instruction: string,
  signal?: AbortSignal,
  onDelta?: (p: StreamProgress) => void,
  onStatus?: (s: string) => void,
  prior?: { instruction: string; plan: string }[],
): Promise<{ plan: OrganizePlan; sample: boolean; scans: ScanRef[] }> {
  if (!m) return { plan: samplePlan(), sample: true, scans: [] };
  const opened = await openStore(ws);
  if (opened.status === 'auth') throw new ModelError('要先在左栏重新授权这个本地文件夹，才能读你的文件清单。');
  if (opened.status === 'missing') throw new ModelError(opened.message);
  const listing = (await opened.store.list('')).map((e) => e.path).filter((p) => !p.split('/').some((s) => s.startsWith('.')));
  const scanBlocks = await buildScanBlocks(attachments, onStatus);
  const scans: ScanRef[] = scanBlocks.map((b) => ({ name: b.name, file: b.file, numPages: b.numPages }));
  const prompt = await promptFor('workspace.organize', opened.store);
  prompt.text = `${prompt.text}\n\n${watermarkHint()}`;

  const call = async (content: ContentPart[], step: string): Promise<string> =>
    await chat(m, [{ role: 'system', content: prompt.text }, { role: 'user', content }], signal, 8192, onDelta, step, { noContinue: true });
  /** 把模型的最终回答规整成方案，页码照索引记下（第一次读整书后落盘；续轮照旧刷新），并带出扫描件句柄 */
  const finish = async (raw: string): Promise<{ plan: OrganizePlan; sample: false; scans: ScanRef[] }> => {
    const parsed = parsePlan(await extractJsonWithRepair(m, raw, signal, onDelta, 'workspace.organize'));
    const plan = scanBlocks.length ? attachLessonPages(parsed, scanBlocks) : parsed;
    if (scanBlocks.length && plan.lessons.length) {
      await recordScanBook(
        { name: scanBlocks[0]!.name, size: scanBlocks[0]!.file.size, numPages: scanBlocks[0]!.numPages },
        plan.lessons,
      ).catch(() => undefined);
    }
    return { plan, sample: false, scans };
  };

  // 续轮：整本书已在第一轮读过、页码记在方案 JSON 里，这一轮不再渲染/重发书页图，模型按页码修正
  if (prior?.length) {
    onStatus?.('正在按之前的方案与页码修正…');
    // 页码索引是读整本书时记下的完整成果：模型这一轮拿不到书页图，需要页码时按「书名:大小」匹配返还
    const index = await loadScanIndex();
    return await finish(await call(followupContent(listing, attachments, instruction, prior, recordedPagesNote(scanBookRecord(index, scanBlocks))), 'workspace.organize'));
  }

  // 重载后凭索引免重发整书：续轮 history 丢了，但索引里还记着这本书（书名:大小对上），
  // 把记下的方案与页码返还给模型，不再重发整本书页图
  if (scanBlocks.length) {
    const index = await loadScanIndex();
    const rec = scanBookRecord(index, scanBlocks);
    if (rec && Array.isArray(rec.lessons) && rec.lessons.length) {
      onStatus?.('已凭页码索引恢复这本书的页码，不再重发整本书页图…');
      const priorFromIndex = [
        {
          instruction: '（此前读整本书整理过一次，方案记在页码索引里）',
          plan: JSON.stringify({ status: 'ok', summary: '（页码索引里记下的此前方案）', folders: [], moves: [], lessons: rec.lessons, stillMissing: [] }),
        },
      ];
      return await finish(await call(followupContent(listing, attachments, instruction, priorFromIndex, recordedPagesNote(rec)), 'workspace.organize'));
    }
  }

  const batched = scanBlocks.flatMap((b) => scanRanges(b.numPages).map((range) => ({ block: b, range })));

  // 整本书图超出一次请求：逐批渲染书页并读出片段，最后一条只带文字与片段做最终合并
  if (batched.length > 1) {
    const fragmentJsons: string[] = [];
    const steps = batched.length + 1;
    for (let k = 0; k < batched.length; k++) {
      const { block, range: r } = batched[k]!;
      onStatus?.(`正在发《${block.name}》书页图并解读（第 ${k + 1}/${steps} 步，PDF 第 ${r.from}–${r.to} 页）…`);
      const pages = await renderFilePages(block.file, r.from, r.to, SCAN_PAGE_LONG_EDGE);
      const raw = await call([{ type: 'text', text: batchText(instruction, block, r) }, ...pages], `workspace.organize.batch.${k + 1}/${batched.length}`);
      const { fragments, tocNotes } = parseFragments(await extractJsonWithRepair(m, raw, signal, onDelta, `workspace.organize.batch.${k + 1}/${batched.length}`));
      fragmentJsons.push(JSON.stringify({ fragments, tocNotes }));
    }
    onStatus?.(`正在合并整理方案（第 ${steps}/${steps} 步）…`);
    return await finish(await call(mergeContent(listing, attachments, instruction, scanBlocks, fragmentJsons), 'workspace.organize'));
  }

  let content: ContentPart[];
  if (batched.length) {
    const { block, range: r } = batched[0]!;
    onStatus?.(`正在发《${block.name}》整本书页图（第 1–${block.numPages} 页）…`);
    const pages = await renderFilePages(block.file, r.from, r.to, SCAN_PAGE_LONG_EDGE);
    content = singleBatchContent(listing, attachments, instruction, { block, range: r, pages });
  } else {
    content = mergeContent(listing, attachments, instruction, scanBlocks, []);
  }
  return await finish(await call(content, 'workspace.organize'));
}

/** 网页地址先尽力读正文（跨站读不到时如实标注），再交给整理。 */
export async function urlsToAttachments(urls: string[], signal?: AbortSignal): Promise<Attachment[]> {
  return Promise.all(urls.map((u) => readUrl(u, signal)));
}

const skeleton = (l: OrganizeLesson): string =>
  [
    `# ${l.title}`,
    '',
    '> [!unsourced] 本讲义由工作台按目录生成骨架，正文待逐节填写；尚无外部来源，待核对。',
    '',
    ...l.sections.flatMap((s) => [`## ${s}`, '', '（待生成：接入模型后按资料逐节写成教材体讲义。）', '']),
  ].join('\n');

/**
 * 方案 → 提案。改名只动清单里真实存在、且目标未被占用的文件；
 * 讲义骨架只新建不存在的文件，绝不覆盖读者已写的内容。
 */
export function organizeChanges(plan: OrganizePlan, existing: Set<string>): ChangeSet {
  const changes: FileChange[] = [];
  const taken = new Set(existing);
  for (const mv of plan.moves) {
    if (!existing.has(mv.from) || taken.has(mv.to)) continue;
    changes.push({ op: 'rename', from: mv.from, to: mv.to, reason: mv.why || '按整理方案改名' });
    taken.delete(mv.from);
    taken.add(mv.to);
  }
  for (const l of plan.lessons) {
    if (taken.has(l.file)) continue;
    changes.push({ op: 'create', path: l.file, content: skeleton(l), reason: `按目录新建讲义骨架：${l.title}` });
    taken.add(l.file);
  }
  return { title: '整理资料与讲义目录', changes };
}
