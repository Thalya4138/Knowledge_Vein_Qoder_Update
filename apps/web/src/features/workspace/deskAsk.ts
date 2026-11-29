import { chat, ModelError, type ChatMessage, type ContentPart, type StreamProgress } from '../../ai/chat';
import { promptFor } from '../../ai/prompts';
import { openStore } from '../../store/open';
import type { Workspace, WsFile } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';
import type { NoteSpan } from '../atlas/mindGen';
import { gatherContext } from '../connection/exploreAi';
import { ASK_PAGE_JPEG_QUALITY, ASK_PAGE_LONG_EDGE, matchSection, renderPages, scanToc, type SectionHit } from '../connection/scannedPdf';
import { watermarkHint } from '../connection/pdf';

/**
 * 工作台问答（workspace.ask，SMART_SEARCH.md「先定位，后回答」）：
 * 程序先在当前工作区里检索段落并编号，模型只负责讲解、用 [n] 标出处；
 * 「在你的笔记里」的位置列表由程序按编号生成，模型给不出不存在的位置。
 */

export interface DeskSource {
  n: number;
  anchor: string;
  /** 能在工作台里打开的文件；PDF 页等打不开的为 undefined，只显示不跳转 */
  fileId?: string;
  heading: string;
  label: string;
}

export interface DeskAnswer {
  text: string;
  sources: DeskSource[];
}

export interface PriorQA {
  q: string;
  a: string;
}

/** 片段锚点 `path#标题` → 工作台里的文件与标题 */
export function sourceOf(span: NoteSpan, n: number, files: WsFile[]): DeskSource {
  const cut = span.anchor.indexOf('#');
  const path = cut < 0 ? span.anchor : span.anchor.slice(0, cut);
  const heading = cut < 0 ? '' : span.anchor.slice(cut + 1);
  const file = files.find((f) => f.path === path || (f.sourceUrl && decodeURI(f.sourceUrl).endsWith('/' + path)));
  const name = file?.name ?? path.split('/').pop() ?? path;
  // 讲义的一级标题常与文件名是同一句话（只差全角 / 半角空格），这时不重复写两遍
  const same = (x: string) => x.replace(/[\s　]+/g, '');
  const label = heading && same(heading) !== same(name) ? `${name} / ${heading}` : name;
  return { n, anchor: span.anchor, fileId: file?.id, heading, label };
}

/** 回答里实际引用到的编号；一个都没引用时返回空（不把没用上的检索结果冒充出处） */
export function citedNumbers(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\[(\d{1,2})\]/g)) out.add(Number(m[1]));
  return out;
}

export function buildAsk(q: string, spans: NoteSpan[], prior: PriorQA[]): string {
  const parts: string[] = [];
  if (prior.length) {
    parts.push('## 此前的对话（供理解追问，不必重复）');
    for (const p of prior.slice(-3)) parts.push(`读者：${p.q}\n\n你：${p.a.length > 1500 ? p.a.slice(0, 1500) + '…' : p.a}`);
  }
  parts.push('## 从读者工作区检索到的段落');
  parts.push(spans.length ? spans.map((s, i) => `[${i + 1}] 位置：${s.anchor}\n${s.text}`).join('\n\n') : '（没有找到相关段落）');
  parts.push(`## 读者的问题\n\n${q}`);
  return parts.join('\n\n');
}

/* ---------- 扫描版 PDF：目录定位 → 按页发图 ---------- */

function buildAskScan(q: string, name: string, hit: SectionHit, pages: ContentPart[], prior: PriorQA[]): ContentPart[] {
  const parts: string[] = [];
  if (prior.length) {
    parts.push('## 此前的对话（供理解追问，不必重复）');
    for (const p of prior.slice(-3)) parts.push(`读者：${p.q}\n\n你：${p.a.length > 1500 ? p.a.slice(0, 1500) + '…' : p.a}`);
  }
  parts.push(`## 读者的问题\n\n${q}`);
  parts.push(
    `## 书页图\n《${name}》目录里「${hit.entry.title}」这一节的书页，从 PDF 第 ${hit.from} 页到第 ${hit.to} 页，按顺序编号 [1]–[${pages.length}]（[1] 是第 ${hit.from} 页，最后一张是第 ${hit.to} 页）。`,
  );
  return [{ type: 'text', text: parts.join('\n\n') }, ...pages];
}

function buildAskScanMiss(q: string, name: string, tocList: string, prior: PriorQA[]): string {
  const parts: string[] = [];
  if (prior.length) {
    parts.push('## 此前的对话（供理解追问，不必重复）');
    for (const p of prior.slice(-3)) parts.push(`读者：${p.q}\n\n你：${p.a.length > 1500 ? p.a.slice(0, 1500) + '…' : p.a}`);
  }
  parts.push(`## 读者的问题\n\n${q}`);
  parts.push(`## 这本书的目录（《${name}》，扫描版，程序已定位好每节的 PDF 页码）\n\n${tocList}`);
  parts.push('## 这次要做的\n问题没有对上目录里的某一节。先用一两句说明这一点，再按目录指出这本书里哪一节最可能讲到，最后用通用知识直接回答。');
  return parts.join('\n\n');
}

export async function deskAsk(m: ModelConfig, ws: Workspace, files: WsFile[], q: string, prior: PriorQA[], signal?: AbortSignal, onDelta?: (p: StreamProgress) => void): Promise<DeskAnswer> {
  const opened = await openStore(ws);
  if (opened.status === 'auth') throw new ModelError('要先在左栏重新授权这个本地文件夹，才能读你的讲义。');
  if (opened.status === 'missing') throw new ModelError(opened.message);
  // 追问常省略主语（「那它为什么唯一？」）：检索时带上上一问
  const query = prior.length ? `${prior[prior.length - 1]!.q} ${q}` : q;
  const [ctx, prompt] = await Promise.all([gatherContext(opened.store, null, query), promptFor('workspace.ask', opened.store)]);
  prompt.text = `${prompt.text}\n\n${watermarkHint()}`;
  // 没有命中任何笔记段落、且工作区里有扫描版 PDF：先读目录定位章节，只把那几页的书页图发给模型
  const scanPath = ctx.spans.length ? undefined : ctx.scanned[0];
  if (scanPath) {
    const entry = files.find((f) => f.path === scanPath);
    const name = entry?.name ?? scanPath.split('/').pop() ?? scanPath;
    const fe = (await opened.store.list('')).find((e) => e.path === scanPath);
    const key = `${scanPath}:${fe?.hash || fe?.size || ''}`;
    const toc = await scanToc(m, opened.store, scanPath, key, signal);
    const hit = matchSection(q, toc.entries, toc.numPages);
    if (!hit) {
      const tocList = toc.entries.map((e) => `- 第 ${e.page} 页起：${e.title}`).join('\n');
      const text = await chat(
        m,
        [
          { role: 'system', content: prompt.text },
          { role: 'user', content: buildAskScanMiss(q, name, tocList, prior) },
        ],
        signal,
        4096,
        onDelta,
        'workspace.ask.scan-miss',
        { thinking: 'off' },
      );
      return { text, sources: [] };
    }
    const pages = await renderPages(opened.store, scanPath, key, hit.from, hit.to, ASK_PAGE_LONG_EDGE, ASK_PAGE_JPEG_QUALITY);
    if (!pages.length) throw new ModelError(`《${name}》的第 ${hit.from}–${hit.to} 页渲染不出来，请重试。`);
    const messages: ChatMessage[] = [
      { role: 'system', content: prompt.text },
      { role: 'user', content: buildAskScan(q, name, hit, pages, prior) },
    ];
    const text = await chat(m, messages, signal, 4096, onDelta, 'workspace.ask.scan', { thinking: 'off' });
    const cited = citedNumbers(text);
    const sources = pages
      .map((_, i) => ({
        n: i + 1,
        anchor: `${scanPath}#page=${hit.from + i}`,
        fileId: undefined,
        heading: `第 ${hit.from + i} 页`,
        label: `${name} / 第 ${hit.from + i} 页`,
      }))
      .filter((s) => cited.has(s.n));
    return { text, sources };
  }
  const messages: ChatMessage[] = [
    { role: 'system', content: prompt.text },
    { role: 'user', content: buildAsk(q, ctx.spans, prior) },
  ];
  const text = await chat(m, messages, signal, 4096, onDelta, 'workspace.ask', { thinking: 'off' });
  const cited = citedNumbers(text);
  const sources = ctx.spans.map((s, i) => sourceOf(s, i + 1, files)).filter((s) => cited.has(s.n));
  return { text, sources };
}
