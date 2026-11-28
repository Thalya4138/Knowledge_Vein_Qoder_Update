/**
 * pdfjs-dist 6.x 直接调用 Map.prototype.getOrInsertComputed 与 WeakMap.prototype.getOrInsertComputed
 * （TC39 upsert 提案，2025 年才进浏览器）。没有这两个方法的浏览器会当场抛
 * 「getOrInsertComputed is not a function」，这里按提案语义补上。
 * 主线程（pdf.ts）与 worker 入口（pdf.worker-entry.ts）都要先加载本文件。
 * 两个都要补：渲染路径 CanvasGraphics.#pathCaches、#operatorLists 是 WeakMap，worker 里 somCache 也是。
 */
if (!('getOrInsertComputed' in Map.prototype)) {
  Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
    value(this: Map<unknown, unknown>, key: unknown, compute: () => unknown) {
      if (this.has(key)) return this.get(key);
      const value = compute();
      this.set(key, value);
      return value;
    },
    writable: true,
    configurable: true,
  });
}
if (!('getOrInsertComputed' in WeakMap.prototype)) {
  Object.defineProperty(WeakMap.prototype, 'getOrInsertComputed', {
    value(this: WeakMap<object, unknown>, key: object, compute: () => unknown) {
      if (this.has(key)) return this.get(key);
      const value = compute();
      this.set(key, value);
      return value;
    },
    writable: true,
    configurable: true,
  });
}

export {};
