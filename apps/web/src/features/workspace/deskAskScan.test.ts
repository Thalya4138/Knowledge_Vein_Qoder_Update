import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  chat: vi.fn(),
  promptFor: vi.fn(),
  openStore: vi.fn(),
  gatherContext: vi.fn(),
  scanToc: vi.fn(),
  matchSection: vi.fn(),
  renderPages: vi.fn(),
}));

vi.mock('../../ai/chat', () => ({
  chat: (...a: unknown[]) => mocks.chat(...a),
  ModelError: class ModelError extends Error {},
}));
vi.mock('../../ai/prompts', () => ({ promptFor: (...a: unknown[]) => mocks.promptFor(...a) }));
vi.mock('../../store/open', () => ({ openStore: (...a: unknown[]) => mocks.openStore(...a) }));
vi.mock('../connection/exploreAi', () => ({ gatherContext: (...a: unknown[]) => mocks.gatherContext(...a) }));
vi.mock('../connection/scannedPdf', () => ({
  scanToc: (...a: unknown[]) => mocks.scanToc(...a),
  matchSection: (...a: unknown[]) => mocks.matchSection(...a),
  renderPages: (...a: unknown[]) => mocks.renderPages(...a),
  ASK_PAGE_LONG_EDGE: 960,
  ASK_PAGE_JPEG_QUALITY: 0.6,
}));

import { deskAsk } from './deskAsk';
import type { Workspace, WsFile } from '../../store/types';
import type { ModelConfig } from '../../ui/prefs';

const model = { provider: 'openai-compatible', baseUrl: 'http://fake', model: 'v', apiKey: 'k' } as ModelConfig;
const ws = { id: 'w1', name: '工作区', origin: 'browser' } as Workspace;
const files: WsFile[] = [{ id: 'f1', name: '电磁学.pdf', kind: 'pdf', url: '', path: '书/电磁学.pdf' }];
const store = { list: vi.fn(async () => [{ path: '书/电磁学.pdf', size: 123 }]) };
const pages = [1, 2, 3].map((i) => ({ type: 'image' as const, mediaType: 'image/jpeg', data: `p${i}` }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openStore.mockResolvedValue({ status: 'ready', store });
  mocks.promptFor.mockResolvedValue({ text: '提示词', overridden: false });
});

describe('工作台问答 · 扫描版 PDF 分支', () => {
  it('没有命中讲义段落时：读目录定位章节，把命中章节的书页图发给模型，出处按图号映射回页码', async () => {
    mocks.gatherContext.mockResolvedValue({ nodes: [], relations: [], spans: [], files: 3, pdfs: 1, scanned: ['书/电磁学.pdf'] });
    mocks.scanToc.mockResolvedValue({ entries: [{ title: '1.4　高斯定理', page: 25 }], via: 'vision', scanned: 14, numPages: 40, tocPages: pages });
    mocks.matchSection.mockReturnValue({ entry: { title: '1.4　高斯定理', page: 25 }, from: 25, to: 27 });
    mocks.renderPages.mockResolvedValue(pages);
    mocks.chat.mockResolvedValue('由高斯定理得……见 [1][3]。');

    const out = await deskAsk(model, ws, files, '高斯定理怎么用？', [], undefined, undefined);

    expect(mocks.scanToc).toHaveBeenCalledWith(model, store, '书/电磁学.pdf', '书/电磁学.pdf:123', undefined);
    expect(mocks.matchSection).toHaveBeenCalledWith('高斯定理怎么用？', [{ title: '1.4　高斯定理', page: 25 }], 40);
    expect(mocks.renderPages).toHaveBeenCalledWith(store, '书/电磁学.pdf', '书/电磁学.pdf:123', 25, 27, 960, 0.6);
    const call = mocks.chat.mock.calls[0]!;
    expect(call[5]).toBe('workspace.ask.scan');
    expect(call[1][0]).toEqual({ role: 'system', content: expect.stringContaining('提示词') });
    expect(call[1][0].content).toContain('水印不是正文');
    const user = call[1][1].content;
    expect(user[0]).toMatchObject({ type: 'text' });
    expect(user[0].text).toContain('高斯定理怎么用？');
    expect(user[0].text).toContain('「1.4　高斯定理」');
    expect(user[0].text).toContain('从 PDF 第 25 页到第 27 页');
    expect(user.slice(1)).toEqual(pages);
    expect(out.sources).toEqual([
      { n: 1, anchor: '书/电磁学.pdf#page=25', fileId: undefined, heading: '第 25 页', label: '电磁学.pdf / 第 25 页' },
      { n: 3, anchor: '书/电磁学.pdf#page=27', fileId: undefined, heading: '第 27 页', label: '电磁学.pdf / 第 27 页' },
    ]);
  });

  it('问题对不上目录里的任何一节：不发书页图，列目录让模型指路并照常回答', async () => {
    mocks.gatherContext.mockResolvedValue({ nodes: [], relations: [], spans: [], files: 3, pdfs: 1, scanned: ['书/电磁学.pdf'] });
    mocks.scanToc.mockResolvedValue({
      entries: [{ title: '第 1 章　静电场', page: 15 }, { title: '1.4　高斯定理', page: 25 }],
      via: 'outline',
      numPages: 40,
    });
    mocks.matchSection.mockReturnValue(null);
    mocks.chat.mockResolvedValue('问题没有对上目录里的某一节。');

    const out = await deskAsk(model, ws, files, '电磁感应是什么？', [], undefined, undefined);

    expect(mocks.renderPages).not.toHaveBeenCalled();
    const call = mocks.chat.mock.calls[0]!;
    expect(call[5]).toBe('workspace.ask.scan-miss');
    const user = call[1][1].content;
    expect(typeof user).toBe('string');
    expect(user).toContain('- 第 15 页起：第 1 章　静电场');
    expect(user).toContain('- 第 25 页起：1.4　高斯定理');
    expect(user).toContain('电磁感应是什么？');
    expect(out.sources).toEqual([]);
  });

  it('命中讲义段落（或工作区里没有扫描版）时照旧走段落检索，不碰扫描分支', async () => {
    mocks.gatherContext.mockResolvedValue({
      nodes: [], relations: [],
      spans: [{ anchor: '笔记/a.md#x', text: '正文' }],
      files: 3, pdfs: 1, scanned: ['书/电磁学.pdf'],
    });
    mocks.chat.mockResolvedValue('讲义里讲了……[1]');

    const out = await deskAsk(model, ws, files, '这个问题', [], undefined, undefined);

    expect(mocks.scanToc).not.toHaveBeenCalled();
    expect(mocks.chat.mock.calls[0]![5]).toBe('workspace.ask');
    expect(out.sources[0]).toMatchObject({ anchor: '笔记/a.md#x' });
  });

  it('渲染不出书页：如实报错', async () => {
    mocks.gatherContext.mockResolvedValue({ nodes: [], relations: [], spans: [], files: 3, pdfs: 1, scanned: ['书/电磁学.pdf'] });
    mocks.scanToc.mockResolvedValue({ entries: [{ title: '1.4　高斯定理', page: 25 }], via: 'vision', scanned: 14, numPages: 40, tocPages: pages });
    mocks.matchSection.mockReturnValue({ entry: { title: '1.4　高斯定理', page: 25 }, from: 25, to: 27 });
    mocks.renderPages.mockResolvedValue([]);

    await expect(deskAsk(model, ws, files, '高斯定理', [], undefined, undefined)).rejects.toThrow('渲染不出来');
  });
});
