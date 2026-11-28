import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ idbGet: vi.fn(), idbPut: vi.fn() }));
vi.mock('../../store/idb', () => ({
  idbGet: (...a: unknown[]) => mocks.idbGet(...a),
  idbPut: (...a: unknown[]) => mocks.idbPut(...a),
}));

import { bookKey, findBookPages, loadScanIndex, recordScanBook } from './scanIndex';
import type { OrganizeLesson } from './deskOrganize';

const lesson: OrganizeLesson = { file: 'notes/a.md', title: 'a', sections: ['一'], pages: [{ from: 2, to: 5 }] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.idbPut.mockResolvedValue(undefined);
});

describe('页码索引（scanIndex）', () => {
  it('loadScanIndex：记录不存在、损坏或结构不对都返回空索引，不抛错', async () => {
    mocks.idbGet.mockRejectedValueOnce(new Error('打不开'));
    expect(await loadScanIndex()).toEqual({ schemaVersion: 1, books: {} });
    mocks.idbGet.mockResolvedValueOnce(undefined);
    expect(await loadScanIndex()).toEqual({ schemaVersion: 1, books: {} });
    mocks.idbGet.mockResolvedValueOnce({ id: 'scan-index', schemaVersion: 1 });
    expect(await loadScanIndex()).toEqual({ schemaVersion: 1, books: {} });
    mocks.idbGet.mockResolvedValueOnce({ id: 'scan-index', schemaVersion: 1, books: null });
    expect(await loadScanIndex()).toEqual({ schemaVersion: 1, books: {} });
    mocks.idbGet.mockResolvedValueOnce({ id: 'scan-index', schemaVersion: 1, books: [] });
    expect(await loadScanIndex()).toEqual({ schemaVersion: 1, books: {} });
  });

  it('recordScanBook：把书名/页数/各节页码写进索引，键 = 书名:大小', async () => {
    mocks.idbGet.mockResolvedValueOnce(undefined);
    await recordScanBook({ name: '书.pdf', size: 123, numPages: 30 }, [lesson]);

    expect(mocks.idbPut).toHaveBeenCalledTimes(1);
    const [storeName, value] = mocks.idbPut.mock.calls[0]!;
    expect(storeName).toBe('scanIndex');
    expect(value).toMatchObject({
      id: 'scan-index',
      schemaVersion: 1,
      books: {
        [bookKey('书.pdf', 123)]: {
          name: '书.pdf',
          numPages: 30,
          lessons: [{ title: 'a', sections: ['一'], pages: [{ from: 2, to: 5 }] }],
        },
      },
    });
  });

  it('recordScanBook：同键覆盖刷新，别的书保留', async () => {
    mocks.idbGet.mockResolvedValueOnce({
      id: 'scan-index',
      schemaVersion: 1,
      books: { [bookKey('旧书.pdf', 7)]: { name: '旧书.pdf', numPages: 7, at: 1 } },
    });
    await recordScanBook({ name: '书.pdf', size: 123, numPages: 30 }, [lesson]);

    const value = mocks.idbPut.mock.calls[0]![1] as { books: Record<string, unknown> };
    expect(Object.keys(value.books).sort()).toEqual([bookKey('书.pdf', 123), bookKey('旧书.pdf', 7)].sort());
    expect((value.books[bookKey('书.pdf', 123)] as { numPages: number }).numPages).toBe(30);
  });
});

describe('findBookPages：按查询从一本书的页码记录里定位一节页区间', () => {
  const rec = {
    name: '电磁学.pdf',
    numPages: 40,
    at: 1,
    lessons: [
      {
        title: '静电场基础',
        file: 'notes/静电场基础.md',
        sections: ['库仑定律', '高斯定理'],
        pages: [{ from: 2, to: 5 }, { from: 6, to: 10 }],
      },
      {
        title: '磁场',
        file: 'notes/磁场.md',
        sections: ['安培定律'],
        pages: [{ from: 11, to: 15 }],
      },
    ],
  };

  it('查询命中某一节：返回该节页码', () => {
    expect(findBookPages(rec, '高斯定理的内容')).toEqual({ lesson: '静电场基础', section: '高斯定理', from: 6, to: 10 });
  });

  it('查询命中讲名但没命中具体节：返回整讲（各节并集）页码跨度', () => {
    expect(findBookPages(rec, '静电场基础讲了什么')).toEqual({ lesson: '静电场基础', section: '静电场基础', from: 2, to: 10 });
  });

  it('查询对不上任何节/讲：返回 null', () => {
    expect(findBookPages(rec, '量子纠缠')).toBeNull();
  });

  it('记录里没有页码（或某节 pages 为 null）时不给答案', () => {
    const noPages = {
      ...rec,
      lessons: [{ title: '静电场基础', file: 'x.md', sections: ['库仑定律'], pages: [null] }],
    };
    expect(findBookPages(noPages, '库仑定律')).toBeNull();
    expect(findBookPages(null, '库仑定律')).toBeNull();
    expect(findBookPages({ ...rec, lessons: [] }, '库仑定律')).toBeNull();
  });
});

