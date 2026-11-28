/**
 * PDF 正文抽取（pdf.js，用户 2026-11-24 批准引入 pdfjs-dist）。按需加载，不进首屏包。
 * 每页一段文字，出处锚点写成 `路径#page=N`，模型引用时能指到页。
 * 扫描版 PDF 没有文字层，抽出来是空的——如实返回空，由调用方告诉用户。
 */

import './upsert-polyfill';

let loader: Promise<typeof import('pdfjs-dist')> | null = null;

export function pdfjsLib() {
  if (!loader) {
    loader = (async () => {
      const [lib, { default: PdfWorker }] = await Promise.all([
        import('pdfjs-dist'),
        import('./pdf.worker-entry?worker'),
      ]);
      lib.GlobalWorkerOptions.workerPort = new PdfWorker();
      return lib;
    })();
  }
  return loader;
}

export interface PdfText {
  pages: string[];
  total: number;
}

/* ---------- 水印：判定时不计入字数，提示词里让模型忽略 ---------- */

/**
 * 常见水印短语（保守清单，宁漏勿杀）：只放完整水印句，逐字符精确匹配，长短语在前。
 * 只认「行首 / 整行」出现：短语后面紧跟文字（如「内部资料室」）就当它是真词的一部分，整行不动。
 * 发给模型的忽略规则（watermarkHint）由同一份清单生成，两份口径不漂移。
 */
export const WATERMARK_PHRASES: string[] = [
  '仅供个人科研教学使用',
  '仅供个人学习使用',
  '仅供学习交流使用',
  '内部资料，请勿外传',
  '内部资料 请勿外传',
  '版权所有，翻印必究',
  '版权所有 翻印必究',
  '内部资料',
  '请勿传播',
  '请勿外传',
];

const WM_TAIL = /^[\s\u3000！!。．.，,；;：:？?、·]*/;
const WM_WORD = /^[\u4e00-\u9fffA-Za-z0-9]/;

/** 删掉行首水印短语本身（连紧跟的标点）；只删这些字符，前后文字一律不动 */
export function stripWatermarkPrefix(line: string): string {
  const t = line.trim();
  for (const wm of WATERMARK_PHRASES) {
    if (!t.startsWith(wm)) continue;
    const rest = t.slice(wm.length);
    if (rest && WM_WORD.test(rest)) return t;
    return rest.replace(WM_TAIL, '').trim();
  }
  return t;
}

/** 发书页图给模型时附上：水印不是正文，忽略它 */
export function watermarkHint(): string {
  return `工作区文档的页面上可能有水印字样（例如：${WATERMARK_PHRASES.join('、')}）。水印不是正文：识别到这类字样时忽略它，不要引用，不要写进回答或讲义。`;
}

/** 扫描版判定：几乎没有文字层的页（一页 ≥50 字，水印行不计）占比低于 5%，按「没有可用文字层」对待。 */
export function isScan(pages: string[]): boolean {
  if (!pages.length) return false;
  const withText = pages.filter((p) => p.split('\n').map(stripWatermarkPrefix).join('\n').trim().length >= 50).length;
  const threshold = Math.max(1, Math.ceil(pages.length * 0.05));
  return withText < threshold;
}

const cache = new Map<string, Promise<PdfText>>();

export function pdfText(data: ArrayBuffer | Blob, key?: string, maxPages = 120): Promise<PdfText> {
  if (key && cache.has(key)) return cache.get(key)!;
  const job = (async () => {
    const lib = await pdfjsLib();
    const buf = data instanceof Blob ? await data.arrayBuffer() : data;
    const task = lib.getDocument({ data: new Uint8Array(buf) });
    const doc = await task.promise;
    const total = doc.numPages;
    const n = Math.min(total, maxPages);
    const pages: string[] = [];
    for (let i = 1; i <= n; i += 1) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let s = '';
      for (const it of tc.items) {
        if ('str' in it) s += it.str + (it.hasEOL ? '\n' : '');
      }
      pages.push(s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    }
    await task.destroy();
    return { pages, total };
  })();
  if (key) {
    cache.set(key, job);
    job.catch(() => cache.delete(key));
  }
  return job;
}
