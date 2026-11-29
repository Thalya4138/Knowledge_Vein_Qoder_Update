import { ModelError, type ContentPart } from '../../ai/chat';
import type { WorkspaceStore } from '../../store/types';
import { bookKey, findBookPages, loadScanIndex, type ScanIndex } from '../workspace/scanIndex';
import { pdfjsLib } from './pdf';

/**
 * PDF 页转图（pdf.js）与「按页码索引取书页」。
 * 从 scannedPdf.ts 拆出来单独成模块：scannedPdf 引 exploreAi（目录匹配），exploreAi 又引 atlas/mindGen，
 * 思维导图（mindGen）要复用页转图时若直接引 scannedPdf 会成环——本模块只引 pdf.js 与页码索引，无环。
 * 页转图走 chat() 已有的图片消息（ContentPart）与 pdf.js 渲染，零新依赖。
 */

/** 取分支时最多发多少页书页图：只发与查询最相关的那一小段，控制 token 与传输体积 */
export const MAX_BRANCH_PAGES = 16;
/** 取分支书页图的长边像素（目录读图实测够用） */
export const BRANCH_PAGE_LONG_EDGE = 1100;
export const BRANCH_PAGE_JPEG_QUALITY = 0.82;

type PdfLib = Awaited<ReturnType<typeof pdfjsLib>>;
export type PdfDoc = Awaited<ReturnType<PdfLib['getDocument']>['promise']>;

/* ---------- 打开文档（按文件缓存，整个页面生命周期只解析一次） ---------- */

const docCache = new Map<string, Promise<PdfDoc>>();

function openDocFromData(data: Uint8Array, cacheKey: string, label: string): Promise<PdfDoc> {
  let job = docCache.get(cacheKey);
  if (!job) {
    job = (async () => {
      try {
        const lib = await pdfjsLib();
        const task = lib.getDocument({ data });
        return await task.promise;
      } catch {
        throw new ModelError(`《${label}》打不开（可能加密或已损坏）。`);
      }
    })();
    docCache.set(cacheKey, job);
    job.catch(() => docCache.delete(cacheKey));
  }
  return job;
}

export async function openDoc(store: WorkspaceStore, path: string, key: string): Promise<PdfDoc> {
  const blob = await store.read(path);
  return openDocFromData(new Uint8Array(await blob.arrayBuffer()), `${path}:${key}`, path.split('/').pop() ?? path);
}

/** 打开用户放进来的 PDF 文件（整理面板的扫描件附件），按文件名 + 大小 + 修改时间缓存 */
export function openFileDoc(file: File): Promise<PdfDoc> {
  const cacheKey = `file:${file.name}:${file.size}:${file.lastModified}`;
  return file.arrayBuffer().then((buf) => openDocFromData(new Uint8Array(buf), cacheKey, file.name));
}

/* ---------- 页转图 ---------- */

async function renderOne(doc: PdfDoc, n: number, longEdge: number, quality = 0.82): Promise<ContentPart> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: longEdge / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  const url = canvas.toDataURL('image/jpeg', quality);
  return { type: 'image', mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}

export async function renderDocPages(doc: PdfDoc, from: number, to: number, longEdge: number, quality = 0.82): Promise<ContentPart[]> {
  const out: ContentPart[] = [];
  for (let n = Math.max(1, from); n <= Math.min(to, doc.numPages); n += 1) out.push(await renderOne(doc, n, longEdge, quality));
  return out;
}

/** 问答面板发书页图：长边压到 960、JPEG 质量 0.6——只求看懂不求精读，明显减小传输体积（数值可按模型可读性再调） */
export const ASK_PAGE_LONG_EDGE = 960;
export const ASK_PAGE_JPEG_QUALITY = 0.6;

/** 把 PDF 的 [from, to] 页渲染成模型可读的图片（JPEG，长边 longEdge 像素） */
export function renderPages(store: WorkspaceStore, path: string, key: string, from: number, to: number, longEdge = 1400, quality = 0.82): Promise<ContentPart[]> {
  return openDoc(store, path, key).then((doc) => renderDocPages(doc, from, to, longEdge, quality));
}

/** 同上，但源是用户放进来的 PDF 文件（整理面板） */
export function renderFilePages(file: File, from: number, to: number, longEdge = 1400, quality = 0.82): Promise<ContentPart[]> {
  return openFileDoc(file).then((doc) => renderDocPages(doc, from, to, longEdge, quality));
}

/** 只取 PDF 总页数（按文件缓存打开，不渲染任何页；整理面板整书直发前先知道要发几批） */
export function pdfFilePages(file: File): Promise<number> {
  return openFileDoc(file).then((doc) => doc.numPages);
}

/* ---------- 按页码索引取书页（关联探索 / 可视化实验室 / 思维导图共用） ---------- */

/** 查询命中后要渲染的页区间（封顶 MAX_BRANCH_PAGES 页）；没命中（或记录里没有页码）返回 null。纯函数，供测试。 */
export function branchRange(index: ScanIndex, book: { name: string; size: number }, query: string): { from: number; to: number } | null {
  const rec = index.books[bookKey(book.name, book.size)];
  const hit = findBookPages(rec, query);
  if (!hit) return null;
  return { from: hit.from, to: Math.min(hit.to, hit.from + MAX_BRANCH_PAGES - 1) };
}

/**
 * 按页码索引里记下的页区间渲染书页：学习工作台（整理）读过整书并记下页码后，别的板块按「书名:大小」
 * 查回页码、渲染书页图随请求发给模型。没命中（索引里没有这本书、或查询对不上任何一节）返回 null，调用方照旧走纯文字。
 */
export async function indexedBranchPages(
  store: WorkspaceStore,
  path: string,
  key: string,
  book: { name: string; size: number },
  query: string,
  longEdge = BRANCH_PAGE_LONG_EDGE,
  quality = BRANCH_PAGE_JPEG_QUALITY,
): Promise<{ name: string; from: number; to: number; pages: ContentPart[] } | null> {
  const index = await loadScanIndex();
  const range = branchRange(index, book, query);
  if (!range) return null;
  const pages = await renderPages(store, path, key, range.from, range.to, longEdge, quality);
  return { name: book.name, from: range.from, to: range.to, pages };
}
