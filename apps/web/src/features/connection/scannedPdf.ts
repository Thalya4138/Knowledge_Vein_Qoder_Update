import { chat, extractJson, ModelError, type ContentPart } from '../../ai/chat';
import { promptFor } from '../../ai/prompts';
import type { WorkspaceStore } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';
import { STOP, terms } from './exploreAi';
import { watermarkHint } from './pdf';
import { openDoc, openFileDoc, renderDocPages, type PdfDoc } from './pdfPages';

/**
 * 扫描版 PDF 的目录定位。整理与讲义两步直发全书页图，不再走目录（2026-11-28 简化）；
 * 目录两条路（书签 / 看图模型读最前面几页）与 matchSection 只留给问答面板 deskAsk。
 * 页转图与「按页码索引取书页」在 pdfPages.ts（拆出以免 mindGen 引 scannedPdf 成环），这里按旧路径再导出。
 * 水印不抹（抹了会把压住的正文一起丢），由提示词告诉模型忽略（watermarkHint）。
 */

export { ASK_PAGE_JPEG_QUALITY, ASK_PAGE_LONG_EDGE, pdfFilePages, renderFilePages, renderPages } from './pdfPages';

export interface TocEntry {
  title: string;
  /** PDF 页码（从 1 数），已把印刷页码换算好 */
  page: number;
}

export interface ScanToc {
  entries: TocEntry[];
  via: 'outline' | 'vision';
  /** vision 路线读了最前面几页书页图 */
  scanned?: number;
  /** 书的 PDF 总页数 */
  numPages: number;
  /** vision 路线渲染的目录页图（问答面板读目录时复用，不再渲染一遍） */
  tocPages?: ContentPart[];
}

export interface SectionHit {
  entry: TocEntry;
  from: number;
  to: number;
}

export const TOC_SCAN_PAGES = 14;

/* ---------- 目录路线一：PDF 自带书签 ---------- */

async function outlineEntries(doc: PdfDoc): Promise<TocEntry[] | null> {
  try {
    const root = await doc.getOutline();
    const out: TocEntry[] = [];
    const walk = async (items: typeof root) => {
      for (const it of items ?? []) {
        const title = it.title.trim();
        let page = 0;
        if (title && it.dest) {
          try {
            let dest: string | unknown[] | null = it.dest;
            if (typeof dest === 'string') dest = await doc.getDestination(dest);
            const ref = Array.isArray(dest) ? dest[0] : null;
            if (ref && typeof ref === 'object') page = (await doc.getPageIndex(ref as Parameters<PdfDoc['getPageIndex']>[0])) + 1;
          } catch {
            /* 这条书签指不到页，跳过 */
          }
        }
        if (title && page > 0 && page <= doc.numPages) out.push({ title, page });
        if (Array.isArray(it.items) && it.items.length) await walk(it.items as typeof root);
      }
    };
    await walk(root);
    return out.length >= 2 ? out : null;
  } catch {
    return null;
  }
}

/* ---------- 目录路线二：看图模型读最前面的书页图 ---------- */

interface RawTocEntry {
  title: string;
  printed?: number;
}

/** 没有页码的条目夹在有页码的条目之间时线性插值；首尾没有邻居就沿用最近的页码 */
function pagesFromEntries(entries: RawTocEntry[], offset: number, numPages: number): TocEntry[] {
  const known: number[] = [];
  entries.forEach((e, i) => {
    if (typeof e.printed === 'number' && Number.isFinite(e.printed)) known.push(i);
  });
  if (!known.length) throw new ModelError('模型读出的目录条目都没有页码，请重试。');
  const pages = entries.map((e, i) => {
    if (typeof e.printed === 'number' && Number.isFinite(e.printed)) return e.printed + offset;
    let prev = -1;
    let next = -1;
    for (const k of known) {
      if (k > i) {
        next = k;
        break;
      }
      prev = k;
    }
    if (next === -1) return entries[prev]!.printed! + offset;
    if (prev === -1) return entries[next]!.printed! + offset;
    const pa = entries[prev]!.printed! + offset;
    const pb = entries[next]!.printed! + offset;
    return Math.round(pa + ((pb - pa) * (i - prev)) / (next - prev));
  });
  return entries
    .map((e, i) => ({ title: e.title, page: pages[i]! }))
    .filter((e) => e.page >= 1 && e.page <= numPages);
}

/** 校验并换算模型读出的目录 JSON（导出给测试）。bodyStart 的偏移 = 正文第一页的图片编号 − 印刷页码 */
export function parseToc(raw: unknown, numPages: number): TocEntry[] {
  const j = (raw ?? {}) as { entries?: unknown; bodyStart?: unknown };
  if (!Array.isArray(j.entries)) throw new ModelError('模型没有按要求返回目录 JSON。');
  const entries: RawTocEntry[] = [];
  for (const e of j.entries) {
    const item = e as { title?: unknown; printed?: unknown } | null;
    if (!item || typeof item.title !== 'string' || !item.title.trim()) continue;
    entries.push({
      title: item.title.trim(),
      printed: typeof item.printed === 'number' && Number.isFinite(item.printed) ? Math.round(item.printed) : undefined,
    });
  }
  if (entries.length < 2) throw new ModelError('模型从书页里读出的目录条目太少（不足 2 条），请重试或换一个支持看图的模型。');
  const bs = j.bodyStart as { printed?: unknown; image?: unknown } | null | undefined;
  if (!bs || typeof bs.printed !== 'number' || typeof bs.image !== 'number')
    throw new ModelError('模型没有读出目录的正文起始页（bodyStart），请重试。');
  const offset = Math.round(bs.image) - Math.round(bs.printed);
  const out = pagesFromEntries(entries, offset, numPages);
  if (out.length < 2) throw new ModelError('按目录换算出的页码没有落在书里，请重试。');
  return out;
}

const tocCache = new Map<string, Promise<ScanToc>>();

/** 打开后的文档：书签优先；没有就把最前面的书页渲染成图让看图模型读目录（按缓存键缓存） */
async function scanTocFromDoc(model: ModelConfig, store: WorkspaceStore, doc: Promise<PdfDoc>, cacheKey: string, signal?: AbortSignal): Promise<ScanToc> {
  const d = await doc;
  const outline = await outlineEntries(d);
  if (outline) return { entries: outline, via: 'outline' as const, numPages: d.numPages };
  const n = Math.min(TOC_SCAN_PAGES, d.numPages);
  const pages = await renderDocPages(d, 1, n, 1100);
  const prompt = await promptFor('workspace.scan-toc', store);
  prompt.text = `${prompt.text}\n\n${watermarkHint()}`;
  const text = await chat(
    model,
    [
      { role: 'system', content: prompt.text },
      { role: 'user', content: [{ type: 'text', text: `下面是这本书最前面的 ${n} 页书页图，按顺序编号。请按提示词读出目录，整个回答只给 JSON。` }, ...pages] },
    ],
    signal,
    4096,
    undefined,
    'workspace.scan-toc',
  );
  return { entries: parseToc(extractJson(text), d.numPages), via: 'vision' as const, scanned: n, numPages: d.numPages, tocPages: pages };
}

/** 拿一本工作区里的扫描版 PDF 的目录：书签优先，没有就用看图模型读最前面几页书页图（按文件缓存） */
export function scanToc(model: ModelConfig, store: WorkspaceStore, path: string, key: string, signal?: AbortSignal): Promise<ScanToc> {
  const k = `${path}:${key}`;
  const hit = tocCache.get(k);
  if (hit) return hit;
  const job = scanTocFromDoc(model, store, openDoc(store, path, key), k, signal);
  tocCache.set(k, job);
  job.catch(() => tocCache.delete(k));
  return job;
}

/** 同上，但源是用户放进来的 PDF 文件（整理面板） */
export function scanTocFromFile(model: ModelConfig, store: WorkspaceStore, file: File, signal?: AbortSignal): Promise<ScanToc> {
  const k = `file:${file.name}:${file.size}:${file.lastModified}`;
  const hit = tocCache.get(k);
  if (hit) return hit;
  const job = scanTocFromDoc(model, store, openFileDoc(file), k, signal);
  tocCache.set(k, job);
  job.catch(() => tocCache.delete(k));
  return job;
}

/* ---------- 问题 → 目录条目（确定性匹配） ---------- */

const norm = (s: string) => s.toLowerCase().replace(/[\s.．·:：,，、()（）\-—―…~～]/g, '');
const nums = (s: string) => s.match(/\d+(?:\.\d+)*/g) ?? [];

const CN_DIGITS = '一二三四五六七八九';

/** 「2」「第二章」「二十一」→ 数字；认不出返回 null。只支持 1–99 的中文数字。 */
export function cn2int(s: string): number | null {
  const t = s.replace(/\s/g, '');
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  if (!t || t.length > 4 || !/^[一二三四五六七八九十]+$/.test(t)) return null;
  const d = (c: string) => CN_DIGITS.indexOf(c) + 1;
  if (t.length === 1 && t !== '十') return d(t);
  if (t === '十') return 10;
  if (t.startsWith('十')) return 10 + d(t[1]!);
  if (t.endsWith('十')) return d(t[0]!) * 10;
  const i = t.indexOf('十');
  if (i > 0) return d(t[0]!) * 10 + d(t[i + 1]!);
  return null;
}

/** 标题是不是章级条目（「第 2 章」「第二章」「2 章」开头，不带小节号） */
export function isChapterTitle(t: string): boolean {
  const s = t.replace(/\s/g, '');
  if (s.includes('.')) return false;
  return /^第?[0-9]+[章篇部分]/.test(s) || /^第[一二三四五六七八九十]+[章篇部分]/.test(s);
}

/** 标题的首层编号：节号（1.4 → 1）或章号（第 2 章 → 2）；都不是返回 null */
export function topNumber(t: string): number | null {
  const s = t.replace(/\s/g, '');
  const sec = /^(\d+)\.\d/.exec(s);
  if (sec) return parseInt(sec[1]!, 10);
  if (isChapterTitle(s)) {
    const m = /^第?([0-9]+|[一二三四五六七八九十]+)[章篇部分]/.exec(s);
    return m ? cn2int(m[1]!) : null;
  }
  return null;
}

/** 标题的层级深度：章 = 0，节「1.4」= 1，小节「1.4.1」= 2；认不出编号的条目记 -1（当最浅处理，会结束上一节） */
function depthOf(t: string): number {
  const s = t.replace(/\s/g, '');
  if (isChapterTitle(s)) return 0;
  const m = /^(\d+(?:\.\d+)*)/.exec(s);
  if (!m) return -1;
  return m[1]!.split('.').length - 1;
}

/** 命中条目的页区间：只让同层或更高层的标题结束本节（§1.5 结束 §1.4；§1.4.1 不结束，算 §1.4 正文），章到下一章前，末章/目录结尾到书尾 */
function rangeOf(entries: TocEntry[], best: number, numPages?: number): { from: number; to: number } {
  const entry = entries[best]!;
  const depth = depthOf(entry.title);
  let to = numPages ?? entry.page;
  for (const e of entries.slice(best + 1)) {
    if (e.page <= entry.page) continue;
    if (depthOf(e.title) > depth) continue; // 更深的子标题（如 §1.4.1）是本节的正文，不结束
    to = e.page - 1;
    break;
  }
  return { from: entry.page, to: Math.max(to, entry.page) };
}

/** 编号全等最强，其次整节名包含，再次词重合；命中后取整节（章级条目取整章到下一章前） */
export function matchSection(q: string, entries: TocEntry[], numPages?: number): SectionHit | null {
  const qn = norm(q);
  const qnums = nums(q);
  const qt = [...terms(q)].filter((t) => !STOP.has(t));
  let best = -1;
  let bestScore = 0;
  entries.forEach((e, i) => {
    const en = norm(e.title);
    let score = 0;
    for (const a of qnums)
      for (const b of nums(e.title)) {
        if (a === b) score += 100;
        // 前缀按层级加权：问 1.5.2 时「1.5」压过「1」
        else if (a.startsWith(`${b}.`) || b.startsWith(`${a}.`)) score += 40 * b.split('.').length;
      }
    if (en.length >= 4 && qn.includes(en)) score += 60;
    else if (qn.length >= 4 && en.includes(qn)) score += 30;
    for (const t of qt) if (t.length >= 2 && en.includes(t)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  const need = qn.length <= 4 ? 2 : 4;
  if (best < 0 || bestScore < need) return null;
  const entry = entries[best]!;
  return { entry, ...rangeOf(entries, best, numPages) };
}
