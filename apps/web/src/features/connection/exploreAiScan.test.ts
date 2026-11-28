import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pdfText: vi.fn() }));

// 只换掉 pdfText（读 PDF 的 IO），isScan / stripWatermarkPrefix 用真实实现：这里测的就是「判定统一」本身
vi.mock('./pdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('./pdf')>();
  return { ...real, pdfText: (...a: unknown[]) => mocks.pdfText(...a) };
});

import { memoryStore } from '../../store/memoryStore';
import { gatherContext, readAttachment, readScanAttachment } from './exploreAi';
import { isScan, stripWatermarkPrefix, watermarkHint } from './pdf';

const pdf = (pages: string[], total = pages.length) => {
  mocks.pdfText.mockResolvedValue({ pages, total });
  return new File(['x'], '电磁学.pdf', { type: 'application/pdf' });
};
const fill = (n: number, i: number) => new Array<string>(n).fill('').map((_, k) => (k < i ? '电'.repeat(60) : ''));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('扫描件判定统一：一页 ≥50 字才算有正文（isScan）', () => {
  it('没有任何文字层：探索读附件如实说读不出，整理面板走页转图', async () => {
    const f = pdf(fill(40, 0));
    const read = await readAttachment(f);
    const scan = await readScanAttachment(f);
    expect(read.kind).toBe('binary');
    if (read.kind !== 'binary') throw new Error('unreachable');
    expect(read.note).toContain('没有文字层');
    expect(scan.kind).toBe('pdfscan');
    if (scan.kind !== 'pdfscan') throw new Error('unreachable');
    expect(scan.file).toBe(f);
  });

  it('每页只有水印短文本（每页 11 个字）：同样按扫描件处理，不再把水印当正文', async () => {
    const f = pdf(new Array<string>(40).fill('仅供个人科研教学使用！'));
    expect((await readAttachment(f)).kind).toBe('binary');
    expect((await readScanAttachment(f)).kind).toBe('pdfscan');
  });

  it('40 页里有 2 页满 60 字：达到 5% 阈值，仍按有文字层处理', async () => {
    const f = pdf(fill(40, 2));
    const read = await readAttachment(f);
    const scan = await readScanAttachment(f);
    expect(read.kind).toBe('pdf');
    expect(scan.kind).toBe('pdf');
    if (read.kind !== 'pdf') throw new Error('unreachable');
    expect(read.pages).toHaveLength(40);
    expect(mocks.pdfText).toHaveBeenCalledTimes(2);
  });

  it('带文字层的普通 PDF（每页满 60 字）：两条路都按 PDF 正文处理', async () => {
    const f = pdf(fill(10, 10));
    expect((await readAttachment(f)).kind).toBe('pdf');
    expect((await readScanAttachment(f)).kind).toBe('pdf');
  });
});

describe('水印行剔除（stripWatermarkPrefix，宁漏勿杀）', () => {
  it('整行就是水印（带标点、首尾空白）：整行删空', () => {
    expect(stripWatermarkPrefix('仅供个人科研教学使用')).toBe('');
    expect(stripWatermarkPrefix('仅供个人科研教学使用！')).toBe('');
    expect(stripWatermarkPrefix('  内部资料，请勿外传  ')).toBe('');
  });

  it('水印在行首但后面还有正文：只删水印与标点，正文保留', () => {
    expect(stripWatermarkPrefix('仅供个人科研教学使用！ 第 3 章 静电场')).toBe('第 3 章 静电场');
  });

  it('短语后面紧跟文字（可能是真词）：整行不动', () => {
    expect(stripWatermarkPrefix('仅供个人科研教学使用说明')).toBe('仅供个人科研教学使用说明');
    expect(stripWatermarkPrefix('内部资料室使用说明')).toBe('内部资料室使用说明');
  });

  it('水印不在行首、或不在清单里：不动', () => {
    expect(stripWatermarkPrefix('本书仅供个人科研教学使用，请注意')).toBe('本书仅供个人科研教学使用，请注意');
    expect(stripWatermarkPrefix('SAMPLE-WATERMARK')).toBe('SAMPLE-WATERMARK');
  });
});

describe('判定字数：先剔水印再数 ≥50 字（isScan）', () => {
  it('每页只有水印短文本：剔完 0 字，仍判扫描件', () => {
    const pages = new Array<string>(40).fill('仅供个人科研教学使用！');
    expect(isScan(pages)).toBe(true);
  });

  it('水印 + 稀疏正文（不足 50 字）：剔完仍不足 50，判扫描件', () => {
    const pages = new Array<string>(40).fill('仅供个人科研教学使用！\n' + '电'.repeat(40));
    expect(isScan(pages)).toBe(true);
  });

  it('水印 + 满 50 字正文：剔完满 50，是有文字层的书', () => {
    const pages = new Array<string>(40).fill('仅供个人科研教学使用！\n' + '电'.repeat(60));
    expect(isScan(pages)).toBe(false);
  });
});

describe('水印忽略规则（watermarkHint，与判定过滤同一份清单）', () => {
  it('提示词里告诉模型水印不是正文，并给出常见字样', () => {
    const hint = watermarkHint();
    expect(hint).toContain('水印不是正文');
    expect(hint).toContain('忽略');
    expect(hint).toContain('仅供个人科研教学使用');
  });
});

describe('gatherContext：扫描版 PDF 记进 scanned + scanBooks（供三板块按页码索引查回）', () => {
  it('没有文字层的 PDF：两个字段都记，scanBooks 带「书名:大小」匹配键', async () => {
    mocks.pdfText.mockResolvedValue({ pages: ['仅供个人科研教学使用！'], total: 1 });
    const { store } = memoryStore({ '书/电磁学.pdf': 'x' });
    const ctx = await gatherContext(store, null, '静电场');
    expect(ctx.scanned).toEqual(['书/电磁学.pdf']);
    expect(ctx.scanBooks).toEqual([{ path: '书/电磁学.pdf', name: '电磁学.pdf', size: 1, key: '书/电磁学.pdf:1' }]);
  });

  it('有文字层的 PDF：不记 scanBooks（不是扫描版，没有页码索引）', async () => {
    mocks.pdfText.mockResolvedValue({ pages: ['电'.repeat(60)], total: 1 });
    const { store } = memoryStore({ '书/电磁学.pdf': 'x' });
    const ctx = await gatherContext(store, null, '静电场');
    expect(ctx.scanned).toEqual([]);
    expect(ctx.scanBooks).toEqual([]);
  });
});