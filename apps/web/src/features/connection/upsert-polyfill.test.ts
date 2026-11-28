import { describe, expect, it, vi } from 'vitest';

type UpsertMap<K, V> = Map<K, V> & { getOrInsertComputed(key: K, compute: () => V): V };
type UpsertWeakMap<K extends object, V> = WeakMap<K, V> & { getOrInsertComputed(key: K, compute: () => V): V };

describe('getOrInsertComputed 补丁（pdf.js 6.x 依赖的 2025 年新内置方法）', () => {
  it('浏览器没有 Map 版时补上，语义按提案：已有值直接返回，函数只算一次', async () => {
    vi.resetModules();
    delete (Map.prototype as unknown as { getOrInsertComputed?: unknown }).getOrInsertComputed;
    expect('getOrInsertComputed' in Map.prototype).toBe(false);
    await import('./upsert-polyfill');
    const m = new Map<string, number>() as UpsertMap<string, number>;
    let calls = 0;
    expect(m.getOrInsertComputed('a', () => ++calls)).toBe(1);
    expect(m.getOrInsertComputed('a', () => ++calls)).toBe(1);
    expect(m.getOrInsertComputed('b', () => ++calls)).toBe(2);
    expect(calls).toBe(2);
  });

  it('浏览器没有 WeakMap 版时也补上（渲染路径 CanvasGraphics.#pathCaches 是 WeakMap）', async () => {
    vi.resetModules();
    delete (WeakMap.prototype as unknown as { getOrInsertComputed?: unknown }).getOrInsertComputed;
    expect('getOrInsertComputed' in WeakMap.prototype).toBe(false);
    await import('./upsert-polyfill');
    const key = { k: 1 };
    const m = new WeakMap<object, number>() as UpsertWeakMap<object, number>;
    let calls = 0;
    expect(m.getOrInsertComputed(key, () => ++calls)).toBe(1);
    expect(m.getOrInsertComputed(key, () => ++calls)).toBe(1);
    expect(calls).toBe(1);
  });
});
