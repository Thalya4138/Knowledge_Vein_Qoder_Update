import { beforeEach, describe, expect, it, vi } from 'vitest';

const idb = vi.hoisted(() => {
  const state = { getAll: [] as unknown[] };
  return {
    state,
    idbGetAll: vi.fn(),
    idbPut: vi.fn(),
    idbDelete: vi.fn(),
  };
});

vi.mock('../store/idb', () => ({
  idbGetAll: (...a: unknown[]) => {
    idb.idbGetAll(...a);
    return Promise.resolve(idb.state.getAll);
  },
  idbPut: (...a: unknown[]) => {
    idb.idbPut(...a);
    return Promise.resolve();
  },
  idbDelete: (...a: unknown[]) => {
    idb.idbDelete(...a);
    return Promise.resolve();
  },
}));

import { beginTask, clearTask, setTaskResult, stopTask } from './taskStore';

const doneRecord = {
  id: 'p1',
  board: 'atlas' as const,
  label: '导图',
  status: 'done' as const,
  error: null,
  result: { nodes: [] },
  startedAt: 100,
  finishedAt: Date.now() - 1000,
};

beforeEach(() => {
  vi.clearAllMocks();
  idb.state.getAll = [];
});

describe('后台任务 · 断点续看（成品落盘 IndexedDB）', () => {
  it('done 落盘：只存成品，result 里的 File/Blob 置 null', () => {
    const h = beginTask('a', 'workspace', '整理');
    h.done({ plan: 'p', scans: [{ name: '书.pdf', file: new Blob(['x']) as File, numPages: 10 }] });

    expect(idb.idbPut).toHaveBeenCalledTimes(1);
    expect(idb.idbPut).toHaveBeenCalledWith(
      'tasks',
      expect.objectContaining({
        id: 'a',
        board: 'workspace',
        label: '整理',
        status: 'done',
        error: null,
        result: { plan: 'p', scans: [{ name: '书.pdf', file: null, numPages: 10 }] },
      }),
    );
  });

  it('fail 落盘：status=error、error 照存、result 置 null', () => {
    const h = beginTask('a', 'workspace', '整理');
    h.fail('模型超时');

    expect(idb.idbPut).toHaveBeenCalledWith(
      'tasks',
      expect.objectContaining({ id: 'a', status: 'error', error: '模型超时', result: null }),
    );
  });

  it('beginTask 同名重开先删旧记录；stop/clear 也删', () => {
    beginTask('a', 'workspace', '新一问');
    expect(idb.idbDelete).toHaveBeenCalledWith('tasks', 'a');

    vi.clearAllMocks();
    stopTask('a');
    expect(idb.idbDelete).toHaveBeenCalledWith('tasks', 'a');

    vi.clearAllMocks();
    clearTask('a');
    expect(idb.idbDelete).toHaveBeenCalledWith('tasks', 'a');
  });

  it('setTaskResult 盖结果后重新落盘', () => {
    const h = beginTask('a', 'lab', '生成');
    h.done('v1');
    vi.clearAllMocks();
    setTaskResult('a', 'v2');

    expect(idb.idbPut).toHaveBeenCalledWith('tasks', expect.objectContaining({ id: 'a', status: 'done', result: 'v2' }));
  });

  it('running 途中不落盘（只存成品不存半成品）', () => {
    const h = beginTask('a', 'workspace', '整理');
    h.progress({ label: '', chars: 12 });

    expect(idb.idbPut).not.toHaveBeenCalled();
  });

  it('恢复：模块加载时读回未过期的成品进仓库', async () => {
    idb.state.getAll = [doneRecord];
    vi.resetModules();
    const ts = await import('./taskStore');

    expect(ts.taskSnapshot().p1).toMatchObject({ id: 'p1', board: 'atlas', status: 'done', result: { nodes: [] } });
    expect(ts.taskSnapshot().p1?.progress).toBeNull();
    expect(ts.taskSnapshot().p1?.backgrounded).toBe(false);
  });

  it('恢复：过期记录（>24h）跳过并删除', async () => {
    idb.state.getAll = [{ ...doneRecord, id: 'old', finishedAt: Date.now() - 25 * 60 * 60 * 1000 }];
    vi.resetModules();
    const ts = await import('./taskStore');

    expect(ts.taskSnapshot().old).toBeUndefined();
    expect(idb.idbDelete).toHaveBeenCalledWith('tasks', 'old');
  });
});
