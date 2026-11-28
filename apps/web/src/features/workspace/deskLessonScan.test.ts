import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  chat: vi.fn(),
  promptFor: vi.fn(),
  openStore: vi.fn(),
  readJson: vi.fn(),
  loadScanIndex: vi.fn(),
  pdfFilePages: vi.fn(),
  renderFilePages: vi.fn(),
}));

vi.mock('../../ai/chat', () => ({
  chat: (...a: unknown[]) => mocks.chat(...a),
  extractJson: (s: string) => JSON.parse(s),
  extractJsonWithRepair: async (_m: unknown, s: string) => JSON.parse(s),
  ModelError: class ModelError extends Error {},
}));
vi.mock('../../ai/prompts', () => ({ promptFor: (...a: unknown[]) => mocks.promptFor(...a) }));
vi.mock('../../store/open', () => ({
  openStore: (...a: unknown[]) => mocks.openStore(...a),
  readJson: (...a: unknown[]) => mocks.readJson(...a),
}));
vi.mock('./scanIndex', () => ({
  loadScanIndex: (...a: unknown[]) => Promise.resolve(mocks.loadScanIndex(...a)),
  bookKey: (name: string, size: number) => `${name}:${size}`,
}));
vi.mock('../../ai/search', () => ({ searchBocha: vi.fn() }));
vi.mock('../connection/exploreAi', () => ({ readUrl: vi.fn() }));
vi.mock('../connection/pdf', () => ({ watermarkHint: () => '' }));
vi.mock('../connection/scannedPdf', () => ({
  pdfFilePages: (...a: unknown[]) => mocks.pdfFilePages(...a),
  renderFilePages: (...a: unknown[]) => mocks.renderFilePages(...a),
}));

import { generateLesson, parseNotes } from './deskLesson';
import { SCAN_PAGE_LONG_EDGE, type OrganizeLesson, type ScanRef } from './deskOrganize';
import type { ContentPart } from '../../ai/chat';
import type { Attachment } from '../connection/exploreAi';
import type { Workspace } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';

const model = { provider: 'openai-compatible', baseUrl: 'http://fake', model: 'v', apiKey: 'k' } as ModelConfig;
const ws = { id: 'w1', name: '工作区', origin: 'browser' } as Workspace;
const file = { name: '电磁学.pdf', size: 123, lastModified: 1 } as File;
const scan: ScanRef = { name: '电磁学.pdf', file, numPages: 180 };
const lesson: OrganizeLesson = {
  file: 'notes/静电.md',
  title: '静电场与磁介质',
  sections: ['静电平衡', '电容'],
  pages: [
    { from: 51, to: 57 },
    { from: 58, to: 80 },
  ],
};
const img = (d: string): ContentPart => ({ type: 'image', mediaType: 'image/jpeg', data: d });
/** 栏目齐全的一节（四必需块都在），检查通过不触发重写 */
const okMd = (title: string) =>
  `## ${title}\n\n> [!problem] 问题探讨\n> 引子。\n\n> [!focus] 本节聚焦\n> - 怎么判断成立？\n\n正文。\n\n> [!training] 思维训练\n> 任务。\n\n> [!exercise] 练习与应用\n> 概念检测。`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openStore.mockResolvedValue({ status: 'ready', store: {} });
  mocks.readJson.mockResolvedValue(null);
  mocks.loadScanIndex.mockResolvedValue({ schemaVersion: 1, books: {} });
  mocks.promptFor.mockResolvedValue({ text: '提示词', overridden: false });
  mocks.renderFilePages.mockImplementation(async (_f: File, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => img(`p${from + i}`)),
  );
  mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: okMd('节'), unresolved: [] }));
});

const userContent = (call: unknown[]): string | ContentPart[] => (call[1] as { content: string | ContentPart[] }[])[1]!.content;
const textOf = (content: string | ContentPart[]): string =>
  typeof content === 'string'
    ? content
    : content.filter((p): p is { type: 'text'; text: string } => p.type === 'text').map((p) => p.text).join('\n\n');
const imagesOf = (content: string | ContentPart[]): ContentPart[] =>
  typeof content === 'string' ? [] : content.filter((p) => p.type === 'image');

describe('生成讲义 · 扫描件书页（页区间由整理方案 pages[i] 直接报，2026-11-28 用户指令）', () => {
  it('每节按方案报的页区间发书页图（≤40 张随消息发送），sources 里登记扫描件来源', async () => {
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: okMd('静电平衡'), unresolved: [] }))
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: okMd('电容'), unresolved: [] }));
    const out = await generateLesson(model, ws, lesson, [], null, undefined, undefined, [scan]);

    expect(mocks.renderFilePages.mock.calls).toEqual([
      [file, 51, 57, SCAN_PAGE_LONG_EDGE],
      [file, 58, 80, SCAN_PAGE_LONG_EDGE],
    ]);
    const calls = mocks.chat.mock.calls;
    expect(calls.map((c) => c[5])).toEqual(['workspace.lesson.1/2', 'workspace.lesson.2/2']);
    const c1 = calls[0]!;
    expect(imagesOf(userContent(c1))).toHaveLength(7);
    const t1 = textOf(userContent(c1));
    expect(t1).toContain('《电磁学.pdf》第 51–57 页（本批用于「静电平衡」这一节）');
    expect(t1).toContain('第 [1]–[7] 张依次是 PDF 第 51–57 页');
    expect(t1).toContain('"title": "电磁学.pdf 第 51–57 页"');
    expect(t1).toContain('"license": "读者自有教材（不公开）"');
    expect(t1).toContain('"refine_instruction": null');
    expect(out.sample).toBe(false);
    expect(out.status).toBe('ok');
    expect(out.markdown).toContain('## 静电平衡');
    expect(out.markdown).toContain('## 电容');
  });

  it('方案 pages 缺省时退回页码索引：同一本书、同一讲记下的页区间照样发书页图', async () => {
    mocks.loadScanIndex.mockResolvedValueOnce({
      schemaVersion: 1,
      books: {
        '电磁学.pdf:123': {
          name: '电磁学.pdf',
          numPages: 180,
          at: 1,
          lessons: [{ title: '静电场与磁介质', file: 'notes/静电.md', sections: ['静电平衡', '电容'], pages: [{ from: 51, to: 57 }, { from: 58, to: 80 }] }],
        },
      },
    });
    const noPages: OrganizeLesson = { file: 'notes/静电.md', title: '静电场与磁介质', sections: ['静电平衡', '电容'] };
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: okMd('静电平衡'), unresolved: [] }));

    const out = await generateLesson(model, ws, noPages, [], null, undefined, undefined, [scan]);

    expect(mocks.renderFilePages.mock.calls).toEqual([
      [file, 51, 57, SCAN_PAGE_LONG_EDGE],
      [file, 58, 80, SCAN_PAGE_LONG_EDGE],
    ]);
    expect(out.status).toBe('ok');
  });

  it('一节书页超过 40 张：先分批读书页要点，写正文的消息不重发图', async () => {
    const big: OrganizeLesson = { ...lesson, sections: ['第二章整体'], pages: [{ from: 49, to: 180 }] };
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ notes: ['要点A', '要点B'], missing: [] }))
      .mockResolvedValueOnce(JSON.stringify({ notes: ['要点C'], missing: [] }))
      .mockResolvedValueOnce(JSON.stringify({ notes: ['要点D'], missing: ['第 130 页图脏'] }))
      .mockResolvedValueOnce(JSON.stringify({ notes: [], missing: [] }))
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: okMd('第二章整体'), unresolved: [] }));

    const out = await generateLesson(model, ws, big, [], null, undefined, undefined, [scan]);

    const calls = mocks.chat.mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls.map((c) => c[5])).toEqual([
      'workspace.lesson.1/1.read.1/4',
      'workspace.lesson.1/1.read.2/4',
      'workspace.lesson.1/1.read.3/4',
      'workspace.lesson.1/1.read.4/4',
      'workspace.lesson.1/1',
    ]);
    // 4 组读书页消息：40 + 40 + 40 + 12 张
    expect(imagesOf(userContent(calls[0]!))).toHaveLength(40);
    expect(textOf(userContent(calls[0]!))).toContain('第 [1]–[40] 张依次是 PDF 第 49–88 页');
    expect(textOf(userContent(calls[0]!))).toContain('本批用于「第二章整体」这一节');
    expect(imagesOf(userContent(calls[3]!))).toHaveLength(12);
    // 写正文的消息：没有图，只带要点与页码
    const write = userContent(calls[4]!);
    expect(typeof write).toBe('string');
    const wt = textOf(write);
    expect(wt).toContain('书页图太多，程序已分批读过，图片不重发');
    expect(wt).toContain('《电磁学.pdf》第 49–180 页（本批用于「第二章整体」这一节）');
    expect(wt).toContain('- 要点A');
    expect(wt).toContain('- 要点D');
    expect(wt).toContain('第 130 页图脏');
    expect(out.status).toBe('ok');
  });

  it('pages[i] 为 null（模型说这节没有书页支撑）：不发图，sources 里没有扫描件条目', async () => {
    const off: OrganizeLesson = { ...lesson, pages: [null, null] };
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'insufficient', unresolved: ['缺材料'] }));

    const out = await generateLesson(model, ws, off, [], null, undefined, undefined, [scan]);

    expect(mocks.renderFilePages).not.toHaveBeenCalled();
    const c = mocks.chat.mock.calls[0]!;
    const t = textOf(userContent(c));
    expect(t).not.toContain('本节的教材书页');
    expect(t).toContain('"sources": []');
    expect(out.status).toBe('insufficient');
  });

  it('续轮：补充指令进每节请求，已有讲义按节修订，书页图照带', async () => {
    const existing = '# 讲义\n\n## 静电平衡\n旧文一段。\n';
    await generateLesson(model, ws, lesson, [], existing, undefined, undefined, [scan], '把例题换成教材原题');

    const t = textOf(userContent(mocks.chat.mock.calls[0]!));
    expect(t).toContain('"task": "revise"');
    expect(t).toContain('"existing_note": "旧文一段。"');
    expect(t).toContain('"refine_instruction": "把例题换成教材原题"');
    expect(imagesOf(userContent(mocks.chat.mock.calls[0]!))).toHaveLength(7);
  });

  it('没有扫描件：无图片、无书页说明，走纯文本消息', async () => {
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: okMd('静电平衡'), unresolved: [] }));
    const out = await generateLesson(model, ws, lesson, [], null, undefined, undefined);

    const c = mocks.chat.mock.calls[0]!;
    expect(typeof userContent(c)).toBe('string');
    expect(textOf(userContent(c))).not.toContain('教材书页');
    expect(out.status).toBe('ok');
  });

  const one: OrganizeLesson = { ...lesson, sections: ['静电平衡'], pages: [{ from: 51, to: 57 }] };

  it('检查未过的节单独重写一次：问题清单随该节原文交回，书页图不重发，重写合格就采用', async () => {
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: '## 静电平衡\n正文没有栏目。', unresolved: [] }))
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: okMd('静电平衡'), unresolved: [] }));

    const out = await generateLesson(model, ws, one, [], null, undefined, undefined, [scan]);

    const calls = mocks.chat.mock.calls;
    expect(calls.map((c) => c[5])).toEqual(['workspace.lesson.1/1', 'workspace.lesson.1/1.rewrite']);
    const fixMsgs = calls[1]![1] as { role: string; content: string | ContentPart[] }[];
    expect(fixMsgs.map((x) => x.role)).toEqual(['system', 'user', 'user']);
    // 重写消息不带书页图（图在对话上文里）；问题清单＋该节原文都随消息交回
    expect(imagesOf(fixMsgs[2]!.content)).toHaveLength(0);
    const fixText = textOf(fixMsgs[2]!.content);
    expect(fixText).toContain('上一版这一节');
    expect(fixText).toContain('正文没有栏目。');
    expect(fixText).toContain('程序检查没通过的问题');
    expect(fixText).toContain('问题探讨');
    expect(out.status).toBe('ok');
    expect(out.markdown).toContain('[!problem]');
    expect(out.unresolved).toHaveLength(0);
  });

  it('重写仍不合格：保留原节、问题写进 unresolved（保真不丢内容）', async () => {
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: '## 静电平衡\n正文没有栏目。', unresolved: [] }));

    const out = await generateLesson(model, ws, one, [], null, undefined, undefined, [scan]);

    expect(out.status).toBe('ok');
    expect(out.markdown).toContain('正文没有栏目。');
    expect(out.unresolved.join('')).toContain('重写后仍有问题');
    expect(mocks.chat.mock.calls.map((c) => c[5])).toEqual(['workspace.lesson.1/1', 'workspace.lesson.1/1.rewrite']);
  });

  it('重写失败（模型报错）：保留原节，如实写 unresolved', async () => {
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: '## 静电平衡\n正文没有栏目。', unresolved: [] }))
      .mockRejectedValueOnce(new Error('连不上'));

    const out = await generateLesson(model, ws, one, [], null, undefined, undefined, [scan]);

    expect(out.status).toBe('ok');
    expect(out.markdown).toContain('正文没有栏目。');
    expect(out.unresolved.join('')).toContain('重写失败');
  });

  it('资源卡 span id 必须在清单里：不在清单触发重写，重写引用现有 span 通过；清单为空时任何资源卡不合格', async () => {
    mocks.readJson.mockResolvedValue({ schemaVersion: '1.1', kbId: 'kb.x', resources: [], spans: [{ id: 's.1' }] });
    mocks.chat
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: `${okMd('静电平衡')}\n\n> [!res] s.zzz`, unresolved: [] }))
      .mockResolvedValueOnce(JSON.stringify({ status: 'ok', markdown: `${okMd('静电平衡')}\n\n> [!res] s.1`, unresolved: [] }));

    const out = await generateLesson(model, ws, one, [], null, undefined, undefined, [scan]);

    expect(mocks.chat.mock.calls.map((c) => c[5])).toEqual(['workspace.lesson.1/1', 'workspace.lesson.1/1.rewrite']);
    const fixMsgs = mocks.chat.mock.calls[1]![1] as { role: string; content: string | ContentPart[] }[];
    expect(textOf(fixMsgs[2]!.content)).toContain('s.1');
    expect(out.markdown).toContain('> [!res] s.1');
    expect(out.unresolved).toHaveLength(0);
  });

  it('清单里没有任何片段时：资源卡不合格，重写提示改用 > [!unsourced]', async () => {
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: `${okMd('静电平衡')}\n\n> [!res] s.1`, unresolved: [] }));

    const out = await generateLesson(model, ws, one, [], null, undefined, undefined, [scan]);

    expect(out.unresolved.join('')).toContain('清单里没有任何片段');
    const fixMsgs = mocks.chat.mock.calls[1]![1] as { role: string; content: string | ContentPart[] }[];
    expect(textOf(fixMsgs[2]!.content)).toContain('[!unsourced]');
  });
});

describe('生成讲义 · parseNotes', () => {
  it('宽松解析要点 JSON：丢空串、限数量', () => {
    expect(parseNotes({ notes: ['a', '  ', 3], missing: ['b'] })).toEqual({ notes: ['a'], missing: ['b'] });
    expect(parseNotes(null)).toEqual({ notes: [], missing: [] });
  });
});

describe('生成讲义 · 用户放进讲义面板的资料', () => {
  it('资料作为 user-import 来源登记，正文随每节请求附上，截图作为图片附带', async () => {
    mocks.chat.mockResolvedValue(JSON.stringify({ status: 'ok', markdown: okMd('静电平衡'), unresolved: [] }));
    const att: Attachment[] = [
      { kind: 'text', name: '笔记.md', text: '高斯定理：∮E·dS = Q/ε₀', cut: false },
      { kind: 'image', name: '推导演草.png', mediaType: 'image/png', data: 'imgdata', url: 'blob:x' },
    ];

    const out = await generateLesson(model, ws, lesson, [], null, undefined, undefined, undefined, undefined, att);

    const c = mocks.chat.mock.calls[0]!;
    const content = userContent(c);
    const t = textOf(content);
    expect(t).toContain('你放进讲义面板的资料');
    expect(t).toContain('笔记.md');
    expect(t).toContain('高斯定理：∮E·dS = Q/ε₀');
    expect(t).toContain('推导演草.png（见随附图片）');
    expect(t).toContain('"origin": "user-import"');
    expect(t).toContain('"title": "笔记.md"');
    expect(t).toContain('"license": "读者自有资料（不公开）"');
    const imgs = imagesOf(content);
    expect(imgs).toHaveLength(1);
    expect((imgs[0] as { type: 'image'; mediaType: string; data: string }).data).toBe('imgdata');
    expect(out.status).toBe('ok');
  });
});
