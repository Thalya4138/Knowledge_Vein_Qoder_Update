import { idbGet, idbPut } from '../../store/idb';
import type { LessonPages, OrganizeLesson } from './deskOrganize';

/**
 * 页码索引（IndexedDB 的 scanIndex 库）：第一次读整本扫描版 PDF 时，把「每节讲义用哪几页」记下来，
 * 之后取分支的任务（续轮、讲义、问答、关联探索）先查索引复用页码，不再重读整本书。
 * 索引是衍生数据：不存在或损坏就从空索引开始（下次读整书时重建），绝不因为索引坏掉卡住流程。
 * 存浏览器本机而非工作区文件：同一本书（书名+大小对上）跨工作区复用，不随文件夹导出。
 */

export interface ScanBookRecord {
  name: string;
  numPages: number;
  /** 整理方案里各讲义节 → 页区间（与 lessons 数组按下标对齐） */
  lessons?: { title: string; file: string; sections: string[]; pages?: (LessonPages | null)[] }[];
  /** 记录时间（毫秒），只留最近读过的书 */
  at: number;
}

export interface ScanIndex {
  schemaVersion: 1;
  books: Record<string, ScanBookRecord>;
}

/** 只留最近读过的书，避免索引无限膨胀 */
const KEEP = 20;

const INDEX_ID = 'scan-index';
type Stored = ScanIndex & { id: string };

export const bookKey = (name: string, size: number): string => `${name}:${size}`;

const empty = (): ScanIndex => ({ schemaVersion: 1, books: {} });

/** 读索引；不存在或损坏都返回空索引 */
export async function loadScanIndex(): Promise<ScanIndex> {
  try {
    const raw = await idbGet<Stored>('scanIndex', INDEX_ID);
    if (!raw || typeof raw !== 'object' || !raw.books || typeof raw.books !== 'object' || Array.isArray(raw.books)) return empty();
    return { schemaVersion: 1, books: raw.books };
  } catch {
    return empty();
  }
}

/* ---------- 按查询从一本书的页码记录里找出最相关的一节页区间 ---------- */

const norm = (s: string): string => s.toLowerCase().replace(/[\s.．·:：,，、()（）\-—―…~～]/g, '');

const QUERY_STOP = new Set(['什么', '怎么', '为什么', '是不', '不是', '一个', '这个', '那个', '他们', '它们', '之间', '关系', '联系', '问题', '可以', '如何', '还是', '是同', '同一', '到底', '研究', '层次', '哪个', '哪些', '哪里', '能不能']);

/** 与 exploreAi.terms 同口径的二元组切词；scanIndex 不引 exploreAi（否则 pdfPages→scanIndex→exploreAi→mindGen 成环），本地写一份 */
function qTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? []) out.add(w);
  for (const run of text.match(/[一-鿿]+/g) ?? []) for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
  return out;
}

export interface BookPageHit {
  lesson: string;
  section: string;
  from: number;
  to: number;
}

/**
 * 从一本书的页码记录里，按查询找出最相关的一节页区间（供关联探索 / 可视化实验室 / 思维导图取分支用）。
 * 评分：节名/讲名被查询整段包含最强，其次查询被节名包含，再按词重合计分；查询对不上（或记录里没有页码）返回 null。
 */
export function findBookPages(rec: ScanBookRecord | null | undefined, query: string): BookPageHit | null {
  if (!rec || !Array.isArray(rec.lessons) || !rec.lessons.length) return null;
  const qn = norm(query);
  if (!qn) return null;
  const qt = [...qTerms(query)].filter((t) => !QUERY_STOP.has(t));
  let best: BookPageHit | null = null;
  let bestScore = 0;
  for (const l of rec.lessons) {
    const lessonTitle = norm(l.title);
    const sections = Array.isArray(l.sections) ? l.sections : [];
    const pages = Array.isArray(l.pages) ? l.pages : [];
    let minFrom = Infinity;
    let maxTo = 0;
    for (let i = 0; i < sections.length; i += 1) {
      const p = pages[i];
      if (!p || typeof p.from !== 'number' || typeof p.to !== 'number') continue;
      minFrom = Math.min(minFrom, p.from);
      maxTo = Math.max(maxTo, p.to);
      const secTitle = norm(sections[i] ?? '');
      const full = norm(`${l.title} ${sections[i] ?? ''}`);
      let score = 0;
      if (secTitle.length >= 4 && qn.includes(secTitle)) score += 80;
      else if (qn.length >= 4 && secTitle.includes(qn)) score += 40;
      else if (lessonTitle.length >= 4 && qn.includes(lessonTitle)) score += 30;
      else if (qn.length >= 4 && lessonTitle.includes(qn)) score += 15;
      for (const t of qt) if (t.length >= 2 && full.includes(t)) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = { lesson: l.title, section: sections[i] ?? l.title, from: p.from, to: p.to };
      }
    }
    // 讲级兜底：查询命中讲名但没命中具体节时，返回整讲（各节并集）的页码跨度
    if (minFrom !== Infinity && maxTo >= minFrom) {
      let score = 0;
      if (lessonTitle.length >= 4 && qn.includes(lessonTitle)) score += 60;
      else if (qn.length >= 4 && lessonTitle.includes(qn)) score += 30;
      if (score > bestScore) {
        bestScore = score;
        best = { lesson: l.title, section: l.title, from: minFrom, to: maxTo };
      }
    }
  }
  const need = qn.length <= 4 ? 2 : 4;
  if (!best || bestScore < need) return null;
  return best;
}

/** 记一本书的页码（同键覆盖刷新），只保留最近 KEEP 本 */
export async function recordScanBook(
  book: { name: string; size: number; numPages: number },
  lessons: OrganizeLesson[],
): Promise<void> {
  const index = await loadScanIndex();
  index.books[bookKey(book.name, book.size)] = {
    name: book.name,
    numPages: book.numPages,
    lessons: lessons.map((l) => ({ title: l.title, file: l.file, sections: l.sections, pages: l.pages })),
    at: Date.now(),
  };
  index.books = Object.fromEntries(Object.entries(index.books).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
  await idbPut<Stored>('scanIndex', { id: INDEX_ID, ...index });
}
