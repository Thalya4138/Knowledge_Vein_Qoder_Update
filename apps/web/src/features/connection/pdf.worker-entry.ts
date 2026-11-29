/* pdf.js 的 worker 入口：先补 Map/WeakMap 的 getOrInsertComputed，再加载官方 worker 代码。
   官方 build 的 static 块在 worker 环境里自动 initializeFromPort，本文件不需要别的代码。 */
import './upsert-polyfill';
import 'pdfjs-dist/build/pdf.worker.min.mjs';
