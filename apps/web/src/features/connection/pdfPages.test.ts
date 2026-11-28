import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findBookPages: vi.fn() }));

vi.mock('../workspace/scanIndex', () => ({
  bookKey: (name: string, size: number) => `${name}:${size}`,
  findBookPages: (...a: unknown[]) => mocks.findBookPages(...a),
  loadScanIndex: () => Promise.resolve({ schemaVersion: 1, books: {} }),
}));
vi.mock('./pdf', () => ({ pdfjsLib: () => Promise.reject(new Error('未用')) }));

import { branchRange, MAX_BRANCH_PAGES } from './pdfPages';
import type { ScanIndex } from '../workspace/scanIndex';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('branchRange：按页码索引取分支页区间（三板块共用）', () => {
  const index: ScanIndex = { schemaVersion: 1, books: {} };

  it('查询命中：返回该节页区间，页数封顶 MAX_BRANCH_PAGES', () => {
    mocks.findBookPages.mockReturnValue({ lesson: '静电场', section: '高斯定理', from: 3, to: 100 });
    expect(branchRange(index, { name: '电磁学.pdf', size: 123 }, '高斯定理')).toEqual({ from: 3, to: 3 + MAX_BRANCH_PAGES - 1 });
  });

  it('查询命中且节本就短：不扩页，原样返回', () => {
    mocks.findBookPages.mockReturnValue({ lesson: '静电场', section: '库仑定律', from: 2, to: 5 });
    expect(branchRange(index, { name: '电磁学.pdf', size: 123 }, '库仑定律')).toEqual({ from: 2, to: 5 });
  });

  it('查询对不上（页码索引里没有这本书 / 没有可用的节）返回 null', () => {
    mocks.findBookPages.mockReturnValue(null);
    expect(branchRange(index, { name: '书.pdf', size: 1 }, '什么')).toBeNull();
  });
});
