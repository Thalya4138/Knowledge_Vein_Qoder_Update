import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  chat: vi.fn(),
  promptFor: vi.fn(),
  openStore: vi.fn(),
  pdfFilePages: vi.fn(),
  renderFilePages: vi.fn(),
  recordScanBook: vi.fn(),
  loadScanIndex: vi.fn(),
}));

vi.mock('../../ai/chat', () => ({
  chat: (...a: unknown[]) => mocks.chat(...a),
  extractJson: (s: string) => JSON.parse(s),
  extractJsonWithRepair: async (_m: unknown, s: string) => JSON.parse(s),
  ModelError: class ModelError extends Error {},
}));
vi.mock('../../ai/prompts', () => ({ promptFor: (...a: unknown[]) => mocks.promptFor(...a) }));
vi.mock('../../store/open', () => ({ openStore: (...a: unknown[]) => mocks.openStore(...a) }));
vi.mock('../connection/exploreAi', () => ({ readUrl: vi.fn() }));
vi.mock('../connection/pdf', () => ({ watermarkHint: () => '' }));
vi.mock('../connection/scannedPdf', () => ({
  pdfFilePages: (...a: unknown[]) => mocks.pdfFilePages(...a),
  renderFilePages: (...a: unknown[]) => mocks.renderFilePages(...a),
}));
vi.mock('./scanIndex', () => ({
  recordScanBook: (...a: unknown[]) => {
    mocks.recordScanBook(...a);
    return Promise.resolve();
  },
  loadScanIndex: (...a: unknown[]) => Promise.resolve(mocks.loadScanIndex(...a)),
  bookKey: (name: string, size: number) => `${name}:${size}`,
}));

import { attachLessonPages, deskOrganize, organizeContent, parsePlan, scanRanges, SCAN_PAGE_LONG_EDGE } from './deskOrganize';
import type { ContentPart } from '../../ai/chat';
import type { Attachment } from '../connection/exploreAi';
import type { Workspace } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';

const model = { provider: 'openai-compatible', baseUrl: 'http://fake', model: 'v', apiKey: 'k' } as ModelConfig;
const ws = { id: 'w1', name: '工作区', origin: 'browser' } as Workspace;
const store = { list: vi.fn(async () => [{ path: '书/电磁学.pdf', size: 123 }]) };
const file = { name: '电磁学.pdf', size: 123, lastModified: 1 } as File;
const scanAtt: Attachment = { kind: 'pdfscan', name: '电磁学.pdf', file };
const shot: Attachment = { kind: 'image', name: '截图.png', mediaType: 'image/png', data: 'shot', url: 'blob:shot' };
const img = (d: string): { type: 'image'; mediaType: string; data: string } => ({ type: 'image', mediaType: 'image/jpeg', data: d });
const pages = (from: number, to: number, tag: string) => Array.from({ length: to - from + 1 }, (_, i) => img(`${tag}${from + i}`));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openStore.mockResolvedValue({ status: 'ready', store });
  mocks.promptFor.mockResolvedValue({ text: '提示词', overridden: false });
  mocks.pdfFilePages.mockResolvedValue(84);
  mocks.renderFilePages.mockImplementation(async (_f: File, from: number, to: number) => pages(from, to, 'p'));
  mocks.loadScanIndex.mockResolvedValue({ schemaVersion: 1, books: {} });
});

const userContent = (call: unknown[]): ContentPart[] => ((call[1] as { content: ContentPart[] }[])[1]!).content;
const textOf = (content: ContentPart[]): string =>
  content.filter((p): p is { type: 'text'; text: string } => p.type === 'text').map((p) => p.text).join('\n\n');
const imagesOf = (content: ContentPart[]): { type: 'image'; mediaType: string; data: string }[] =>
  content.filter((p): p is { type: 'image'; mediaType: string; data: string } => p.type === 'image');

describe('整理 · 扫描版 PDF 全书直发（2026-11-28 简化指令）', () => {
  it('全书 84 页 > 40：按 40 页切批逐条读片段，最后一条纯文字合并出方案', async () => {
    const planJson = {
      status: 'ok',
      summary: '按全书写出静电学讲义',
      folders: ['notes'],
      moves: [],
      lessons: [{ file: 'notes/静电场.md', title: '静电场', sections: ['静电场'], pages: [{ from: 15, to: 34 }] }],
      stillMissing: [],
    };
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ fragments: [{ range: 'PDF 第 1–40 页', notes: ['n1'], lessons: [{ title: '静电场', sections: ['电荷'] }], missing: [] }] }))
      .mockResolvedValueOnce(JSON.stringify({ fragments: [{ range: 'PDF 第 41–80 页', notes: ['n2'], lessons: [], missing: ['60–70 页模糊'] }] }))
      .mockResolvedValueOnce(JSON.stringify({ fragments: [{ range: 'PDF 第 81–84 页', notes: ['n3'], lessons: [], missing: [] }] }))
      .mockResolvedValueOnce(JSON.stringify(planJson));

    const { plan, sample, scans } = await deskOrganize(model, ws, [scanAtt], '整理成讲义', undefined, undefined);

    expect(sample).toBe(false);
    expect(scans).toEqual([{ name: '电磁学.pdf', file, numPages: 84 }]);
    expect(mocks.renderFilePages.mock.calls).toEqual([
      [file, 1, 40, SCAN_PAGE_LONG_EDGE],
      [file, 41, 80, SCAN_PAGE_LONG_EDGE],
      [file, 81, 84, SCAN_PAGE_LONG_EDGE],
    ]);
    expect(mocks.chat).toHaveBeenCalledTimes(4);
    expect(mocks.chat.mock.calls.map((c) => c[5])).toEqual(['workspace.organize.batch.1/3', 'workspace.organize.batch.2/3', 'workspace.organize.batch.3/3', 'workspace.organize']);
    const c1 = userContent(mocks.chat.mock.calls[0]!);
    expect(imagesOf(c1)).toHaveLength(40);
    expect(textOf(c1)).toContain('全书共 84 页');
    expect(textOf(c1)).toContain('分批发送');
    expect(textOf(c1)).toContain('第 [1]–[40] 张依次是 PDF 第 1–40 页的书页图。');
    expect(textOf(c1)).toContain('片段 JSON（fragments）');
    const c2 = userContent(mocks.chat.mock.calls[1]!);
    expect(imagesOf(c2)).toHaveLength(40);
    expect(textOf(c2)).toContain('第 [1]–[40] 张依次是 PDF 第 41–80 页的书页图。');
    const c3 = userContent(mocks.chat.mock.calls[2]!);
    expect(imagesOf(c3)).toHaveLength(4);
    expect(textOf(c3)).toContain('第 [1]–[4] 张依次是 PDF 第 81–84 页的书页图。');
    const merge = userContent(mocks.chat.mock.calls[3]!);
    expect(imagesOf(merge)).toHaveLength(0);
    const mt = textOf(merge);
    expect(mt).toContain('此前各条消息读出的书页片段');
    expect(mt).toContain('"range":"PDF 第 41–80 页"');
    expect(mt).toContain('全书共 84 页');
    expect(plan.lessons[0]!.pages).toEqual([{ from: 15, to: 34 }]);
  });

  it('全书 ≤40 页一条消息直发：截图在前编号顺延，直接输出整理方案', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(30);
    mocks.chat.mockResolvedValue(
      JSON.stringify({ status: 'ok', summary: 's', folders: [], moves: [], lessons: [{ file: 'notes/静电场.md', title: '静电场', sections: ['库仑定律'] }], stillMissing: [] }),
    );
    const onStatus = vi.fn();

    const { plan } = await deskOrganize(model, ws, [scanAtt, shot], '按这本书整理', undefined, undefined, onStatus);

    expect(mocks.chat).toHaveBeenCalledTimes(1);
    expect(mocks.chat.mock.calls[0]![5]).toBe('workspace.organize');
    expect(mocks.renderFilePages.mock.calls).toEqual([[file, 1, 30, SCAN_PAGE_LONG_EDGE]]);
    expect(onStatus).toHaveBeenCalledWith('正在发《电磁学.pdf》整本书页图（第 1–30 页）…');
    const content = userContent(mocks.chat.mock.calls[0]!);
    expect(imagesOf(content)).toHaveLength(1 + 30);
    expect(imagesOf(content)[0]).toEqual({ type: 'image', mediaType: 'image/png', data: 'shot' });
    const t = textOf(content);
    expect(t).toContain('这一次全部随消息发出');
    expect(t).toContain('第 [2]–[31] 张依次是 PDF 第 1–30 页的书页图。');
    expect(t).toContain('PDF 页码 = 整本书从第 1 页连续数的页码，不是书页上印的印刷页码。');
    expect(t).toContain('只输出整理方案 JSON，不要别的话。');
    expect(t).not.toContain('fragments');
    expect(plan.lessons[0]!.pages).toBeUndefined();
  });

  it('续轮：不再重发整本书页图，只发此前方案 JSON 与新要求，页码照方案里记的保留', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.chat.mockResolvedValue(
      JSON.stringify({ status: 'ok', summary: 's2', folders: [], moves: [], lessons: [{ file: 'notes/静电场.md', title: '静电场', sections: ['库仑定律'], pages: [{ from: 3, to: 9 }] }], stillMissing: [] }),
    );
    const prior = [{ instruction: '请把第 7 章也加进讲义目录', plan: '{"status":"ok","summary":"上一轮"}' }];

    const { plan } = await deskOrganize(model, ws, [scanAtt], '按刚才的方案继续，其他不变', undefined, undefined, undefined, prior);

    expect(mocks.renderFilePages).not.toHaveBeenCalled();
    expect(mocks.chat).toHaveBeenCalledTimes(1);
    const content = userContent(mocks.chat.mock.calls[0]!);
    expect(imagesOf(content)).toHaveLength(0);
    const t = textOf(content);
    expect(t).toContain('## 此前的对话（续轮：读者又补充了指令或资料；整本书页图不再重发');
    expect(t).toContain('页码以方案 JSON 里 lessons[].pages 记的为准');
    expect(t).toContain('读者：请把第 7 章也加进讲义目录');
    expect(t).toContain('你给的方案 JSON：\n{"status":"ok","summary":"上一轮"}');
    expect(plan.status).toBe('ok');
    expect(plan.lessons[0]!.pages).toEqual([{ from: 3, to: 9 }]);
  });

  it('续轮：页码索引里有这本书时，把记下的各节页码返还给模型', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.loadScanIndex.mockResolvedValueOnce({
      schemaVersion: 1,
      books: {
        '电磁学.pdf:123': {
          name: '电磁学.pdf',
          numPages: 20,
          at: 1,
          lessons: [
            {
              title: '静电场',
              file: 'notes/静电场.md',
              sections: ['库仑定律', '高斯定理'],
              pages: [{ from: 3, to: 9 }, null],
            },
          ],
        },
      },
    });
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', summary: 's2', folders: [], moves: [], lessons: [], stillMissing: [] }));
    const prior = [{ instruction: '请把各节页码标上', plan: '{"status":"ok","summary":"上一轮","lessons":[]}' }];

    await deskOrganize(model, ws, [scanAtt], '上一轮没标页码，请按记录标上', undefined, undefined, undefined, prior);

    expect(mocks.renderFilePages).not.toHaveBeenCalled();
    expect(mocks.recordScanBook).not.toHaveBeenCalled();
    const content = userContent(mocks.chat.mock.calls[0]!);
    const t = textOf(content);
    expect(t).toContain('## 页码记录（本机索引）');
    expect(t).toContain('《电磁学.pdf》（全书共 20 页');
    expect(t).toContain('「库仑定律」PDF 第 3–9 页');
    expect(t).toContain('「高斯定理」未记页码');
  });

  it('续轮：页码索引里没有这本书（改名/换文件）时，退回「页码以方案 JSON 为准」的提示', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.loadScanIndex.mockResolvedValueOnce({ schemaVersion: 1, books: {} });
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', summary: 's2', folders: [], moves: [], lessons: [], stillMissing: [] }));
    const prior = [{ instruction: '继续', plan: '{"status":"ok","summary":"上一轮"}' }];

    await deskOrganize(model, ws, [scanAtt], '继续', undefined, undefined, undefined, prior);

    const t = textOf(userContent(mocks.chat.mock.calls[0]!));
    expect(t).not.toContain('## 页码记录');
    expect(t).toContain('页码以方案 JSON 里 lessons[].pages 记的为准');
  });

  it('重载后（无续轮 history）但索引里记过这本书：免重发整书，返还记下的方案与页码', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.loadScanIndex.mockResolvedValueOnce({
      schemaVersion: 1,
      books: {
        '电磁学.pdf:123': {
          name: '电磁学.pdf',
          numPages: 20,
          at: 1,
          lessons: [{ title: '静电场', file: 'notes/静电场.md', sections: ['库仑定律'], pages: [{ from: 3, to: 9 }] }],
        },
      },
    });
    mocks.chat.mockResolvedValue(
      JSON.stringify({ status: 'ok', summary: 's2', folders: [], moves: [], lessons: [{ file: 'notes/静电场.md', title: '静电场', sections: ['库仑定律'], pages: [{ from: 3, to: 9 }] }], stillMissing: [] }),
    );

    const { plan } = await deskOrganize(model, ws, [scanAtt], '继续整理这本书', undefined, undefined);

    expect(mocks.renderFilePages).not.toHaveBeenCalled();
    expect(mocks.chat).toHaveBeenCalledTimes(1);
    const content = userContent(mocks.chat.mock.calls[0]!);
    expect(imagesOf(content)).toHaveLength(0);
    const t = textOf(content);
    expect(t).toContain('## 页码记录');
    expect(t).toContain('「库仑定律」PDF 第 3–9 页');
    expect(t).toContain('此前读整本书整理过一次');
    expect(plan.lessons[0]!.pages).toEqual([{ from: 3, to: 9 }]);
  });

  it('重载后索引里没这本书（改名/换文件）：照旧整书直发', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.loadScanIndex.mockResolvedValueOnce({ schemaVersion: 1, books: {} });
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', summary: 's', folders: [], moves: [], lessons: [], stillMissing: [] }));

    await deskOrganize(model, ws, [scanAtt], '整理这本书', undefined, undefined);

    expect(mocks.renderFilePages).toHaveBeenCalledTimes(1);
    expect(mocks.chat.mock.calls[0]![5]).toBe('workspace.organize');
  });

  it('重载后索引里有这本书但记录损坏（lessons 不是数组）：不崩溃，照旧整书直发', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(20);
    mocks.loadScanIndex.mockResolvedValueOnce({
      schemaVersion: 1,
      books: { '电磁学.pdf:123': { name: '电磁学.pdf', numPages: 20, at: 1, lessons: 'not-an-array' } },
    });
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', summary: 's', folders: [], moves: [], lessons: [], stillMissing: [] }));

    await deskOrganize(model, ws, [scanAtt], '整理这本书', undefined, undefined);

    expect(mocks.renderFilePages).toHaveBeenCalledTimes(1);
    expect(mocks.chat.mock.calls[0]![5]).toBe('workspace.organize');
  });

  it('第一次读整书后把页码记进索引（recordScanBook）', async () => {
    mocks.pdfFilePages.mockResolvedValueOnce(30);
    mocks.chat.mockResolvedValue(
      JSON.stringify({ status: 'ok', summary: 's', folders: [], moves: [], lessons: [{ file: 'notes/静电场.md', title: '静电场', sections: ['库仑定律'], pages: [{ from: 2, to: 5 }] }], stillMissing: [] }),
    );

    await deskOrganize(model, ws, [scanAtt], '按这本书整理', undefined, undefined);

    expect(mocks.recordScanBook).toHaveBeenCalledTimes(1);
    const [book, lessons] = mocks.recordScanBook.mock.calls[0]!;
    expect(book).toEqual({ name: '电磁学.pdf', size: 123, numPages: 30 });
    expect(lessons[0]!.pages).toEqual([{ from: 2, to: 5 }]);
  });

  it('没有扫描件附件时照旧：消息走合并正文（清单 + 资料 + 要求），不调扫描模块', async () => {
    const textAtt: Attachment = { kind: 'text', name: 'a.md', text: '正文', cut: false };
    const out = await deskOrganize(model, ws, [textAtt], '', undefined, undefined);

    expect(mocks.pdfFilePages).not.toHaveBeenCalled();
    expect(mocks.renderFilePages).not.toHaveBeenCalled();
    const user = userContent(mocks.chat.mock.calls[0]!);
    const base = organizeContent(['书/电磁学.pdf'], [textAtt], '');
    const text = ((base.find((p) => p.type === 'text') as { type: 'text'; text: string }).text).replace(/\n*## 这一次要输出的[\s\S]*$/, '').trimEnd();
    expect(user).toEqual([{ type: 'text', text: `${text}\n\n## 这一次要输出的\n按提示词合并，只输出整理方案 JSON，不要别的话。` }]);
    expect(out.plan.status).toBe('ok');
    expect(out.sample).toBe(false);
    expect(out.scans).toEqual([]);
  });
});

describe('整理 · 全书切批与方案页区间（B 方案）', () => {
  it('scanRanges：每批最多 40 页，尾批收短', () => {
    expect(scanRanges(84)).toEqual([
      { from: 1, to: 40 },
      { from: 41, to: 80 },
      { from: 81, to: 84 },
    ]);
    expect(scanRanges(40)).toEqual([{ from: 1, to: 40 }]);
    expect(scanRanges(41)).toEqual([
      { from: 1, to: 40 },
      { from: 41, to: 41 },
    ]);
    expect(scanRanges(0)).toEqual([]);
  });

  it('parsePlan：pages 与 sections 按下标对齐，非法项置 null，缺失清空', () => {
    const p = parsePlan({
      status: 'ok',
      summary: 's',
      lessons: [
        {
          file: 'notes/a.md',
          title: 'a',
          sections: ['一', '二', '三'],
          pages: [{ from: 2, to: 5 }, { from: '3', to: '7' }, { from: 0, to: 5 }],
        },
      ],
    });
    expect(p.lessons[0]!.pages).toEqual([
      { from: 2, to: 5 },
      { from: 3, to: 7 },
      null,
    ]);
    const short = parsePlan({ status: 'ok', summary: 's', lessons: [{ file: 'notes/a.md', title: 'a', sections: ['一', '二'], pages: [{ from: 1, to: 2 }] }] });
    expect(short.lessons[0]!.pages).toEqual([{ from: 1, to: 2 }, null]);
    const none = parsePlan({ status: 'ok', summary: 's', lessons: [{ file: 'notes/a.md', title: 'a', sections: ['一'] }] });
    expect(none.lessons[0]!.pages).toBeUndefined();
    const bad = parsePlan({ status: 'ok', summary: 's', lessons: [{ file: 'notes/a.md', title: 'a', sections: ['一'], pages: [{ from: 9, to: 2 }] }] });
    expect(bad.lessons[0]!.pages).toEqual([null]);
  });

  it('attachLessonPages：越界置 null；没附扫描件就清空 pages', () => {
    const mk = (pages?: ({ from: number; to: number } | null)[]) => parsePlan({ status: 'ok', summary: 's', lessons: [{ file: 'notes/a.md', title: 'a', sections: ['一', '二'], pages }] });
    const block = { name: '书.pdf', file, numPages: 100 };
    expect(attachLessonPages(mk([{ from: 1, to: 5 }, { from: 95, to: 200 }]), [block]).lessons[0]!.pages).toEqual([{ from: 1, to: 5 }, null]);
    expect(attachLessonPages(mk([{ from: 1, to: 5 }]), []).lessons[0]!.pages).toBeUndefined();
  });
});
