// 扫描 PDF 问答与整理（2026-11-28 用户指令轮）：问答支路不变，仍走目录定位；
// 整理面板改「全书直发」：整本书页图全发（≤40 页单条消息直发；超出按 40 页一批，每条只回片段 JSON，最后一条纯文字按片段合并），
//   不再读目录、不再按点名章节选页；续轮整本书页图照发，此前对话与方案 JSON 随本轮重发。
// 讲义面板改 B 方案：模型在整理方案里直接报每节的教材页区间（lessons[].pages，PDF 页码），程序只验不越界、照区间渲染书页。
// 水印：每页文本层只有水印串仍判扫描件；页图原样发出（不抹），系统提示词让模型忽略水印（像素断言）。
// 跑法：node scripts/e2e-scan-ask.mjs。截图进 docs/evidence/。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

// 水印款 PDF 嵌入真字体程序（Liberation Sans，随 pdfjs-dist 自带）：不带字体程序的标准字体
// 在无字体数据的渲染路径上会拖垮浏览器，嵌进去就完全走本地字形，不依赖任何外部字体资源。
const SANS_TTF = readFileSync(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chromium browser found');
const PORT = 4193;
const CDP_PORT = 9350;
const EVIDENCE = resolve('docs/evidence');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const closeBrowserOn = async (port) => {
  try {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const sock = new WebSocket(webSocketDebuggerUrl);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    sock.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(800);
    return true;
  } catch {
    return false;
  }
};
if (await closeBrowserOn(CDP_PORT)) console.log('关掉了上一次留下的测试浏览器');

const server = await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
await server.listen();

/* ---------- 合成「扫描版」PDF：整页一张纯色图（没有文字层），可选书签目录 ---------- */

function pdfTitle(s) {
  let hex = 'FEFF';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    hex += ((c >> 8) & 0xff).toString(16).padStart(2, '0') + (c & 0xff).toString(16).padStart(2, '0');
  }
  return `<${hex}>`;
}

function buildPdf(pageCount, outlines = null, watermark = false) {
  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let pos = chunks[0].length;
  const add = (body) => {
    offsets.push(pos);
    const buf = Buffer.concat([
      Buffer.from(`${offsets.length} 0 obj\n`, 'latin1'),
      Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'),
      Buffer.from('\nendobj\n', 'latin1'),
    ]);
    chunks.push(buf);
    pos += buf.length;
    return offsets.length;
  };
  const k = outlines ? outlines.length : 0;
  add(`<< /Type /Catalog /Pages 2 0 R${k ? ' /Outlines 3 0 R' : ''} >>`);
  // 对象编号：1 目录 2 页树（3 书签根 4..3+k 书签项）字体流/描述符/字体，之后每页 图/内容/页 三个对象
  const fontStreamNum = k ? 4 + k : 3;
  const fontDescNum = k ? 5 + k : 4;
  const fontNum = k ? 6 + k : 5;
  const pageNum = (i) => (k ? 9 + k : 8) + 3 * i;
  add(`<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, i) => `${pageNum(i)} 0 R`).join(' ')}] /Count ${pageCount} >>`);
  if (k) {
    add(`<< /Type /Outlines /First 4 0 R /Last ${3 + k} 0 R /Count ${k} >>`);
    outlines.forEach((o, i) => {
      add(
        `<< /Title ${pdfTitle(o.title)} /Parent ${i ? 4 + i : 3} 0 R${i ? ` /Prev ${3 + i} 0 R` : ''}${i + 1 < k ? ` /Next ${5 + i} 0 R` : ''} /Dest [${pageNum(o.page - 1)} 0 R /XYZ null null null] >>`,
      );
    });
  }
  add(
    Buffer.concat([
      Buffer.from(`<< /Length ${SANS_TTF.length} /Length1 ${SANS_TTF.length} >>\nstream\n`, 'latin1'),
      SANS_TTF,
      Buffer.from('\nendstream', 'latin1'),
    ]),
  );
  add(`<< /Type /FontDescriptor /FontName /LiberationSans /Flags 32 /FontBBox [-543 -303 1277 981] /ItalicAngle 0 /Ascent 905 /Descent -211 /CapHeight 729 /StemV 80 /FontFile2 ${fontStreamNum} 0 R >>`);
  add(`<< /Type /Font /Subtype /TrueType /BaseFont /LiberationSans /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 126 /FontDescriptor ${fontDescNum} 0 R >>`);
  const img = (i) => {
    const [r, g, b] = [64 + i * 7, 128 + i * 3, 192 - i * 5];
    const row = Buffer.alloc(300 * 3);
    for (let x = 0; x < 300; x += 1) {
      row[x * 3] = r;
      row[x * 3 + 1] = g;
      row[x * 3 + 2] = b;
    }
    return deflateSync(Buffer.concat(Array.from({ length: 400 }, () => row)));
  };
  for (let i = 0; i < pageCount; i += 1) {
    const data = img(i);
    const xid = add(
      Buffer.concat([
        Buffer.from(`<< /Type /XObject /Subtype /Image /Width 300 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'),
        data,
        Buffer.from('\nendstream', 'latin1'),
      ]),
    );
    const content = Buffer.concat([
      Buffer.from('q 300 0 0 400 0 0 cm /Im0 Do Q\n', 'latin1'),
      watermark ? Buffer.from('BT /F1 18 Tf 1 0 0 1 60 210 Tm 0 0 0 rg (SAMPLE-WATERMARK) Tj ET\n', 'latin1') : Buffer.alloc(0),
    ]);
    const cid = add(
      Buffer.concat([
        Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'),
        content,
        Buffer.from('\nendstream', 'latin1'),
      ]),
    );
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /XObject << /Im0 ${xid} 0 R >> /Font << /F1 ${fontNum} 0 R >> >> /Contents ${cid} 0 R >>`);
  }
  const xrefPos = pos;
  chunks.push(Buffer.from(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`));
  return Buffer.concat(chunks);
}

const outlinePdf = buildPdf(4, [
  { title: '第 1 章　静电场', page: 1 },
  { title: '1.4　高斯定理', page: 2 },
  { title: '第 2 章　静电场中的导体', page: 3 },
]);
const visionPdf = buildPdf(40, null, true);
const bigPdf = buildPdf(84, null, true); // 84 页大本：整本书按 40 页一批切成 40/40/4

/* ---------- 页内假模型：拦截 /v1/chat/completions ---------- */

const fakeModel = `(() => {
  window.__veinCalls = [];
  window.__veinNotes = [];
  const planJson = JSON.stringify({
    status: 'ok',
    summary: '按第 1、2 章的书页整理：静电场与导体两章，可拟一份电磁学讲义。',
    folders: ['notes'],
    moves: [],
    lessons: [{ file: 'notes/电磁学讲义.md', title: '电磁学讲义', sections: ['静电场', '高斯定理'], pages: [{ from: 15, to: 34 }, { from: 25, to: 34 }] }],
    stillMissing: [],
    ask: ['第 3 章以后的书页还没读，需要的话请补充附件。'],
  });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const u = String(url);
    if (!u.includes('/v1/chat/completions') || !opts || !opts.body) return realFetch(url, opts);
    const body = JSON.parse(opts.body);
    const user = body.messages.find((m) => m.role === 'user') || { content: '' };
    const parts = Array.isArray(user.content) ? user.content : [];
    const images = parts.filter((p) => p.type === 'image_url' || p.type === 'image');
    const text = Array.isArray(user.content) ? parts.filter((p) => p.type === 'text').map((p) => p.text).join('\\n') : String(user.content);
    const system = body.messages.find((m) => m.role === 'system') || { content: '' };
    const lastUser = body.messages.filter((m) => m.role === 'user').pop() || { content: '' };
    const lastText = Array.isArray(lastUser.content) ? lastUser.content.filter((p) => p.type === 'text').map((p) => p.text).join('\\n') : String(lastUser.content);
    const isRewrite = lastText.includes('程序检查没通过的问题');
    window.__veinCalls.push({ images: images.length, text, rewrite: isRewrite, sys: String(system.content).slice(-300) });
    let content;
    if (text.includes('## NoteRequest')) {
      let req = { chapter: {}, user_context: {}, sources: [] };
      try {
        req = JSON.parse(text.slice(text.indexOf('{', text.indexOf('## NoteRequest')), text.indexOf('\\n\\n## 这一次要输出的')));
      } catch {}
      // 首写故意漏掉四个必需栏目：程序检查拦下、单独重写；重写版栏目齐全。逐节生成也把「检查＋修复」走一遍。
      const okMd = '## ' + ((req.chapter && req.chapter.title) || '本节') + '\\n\\n> [!problem] 问题探讨\\n> 按教材书页整理的正文，出处标 [1]。\\n\\n> [!focus] 本节聚焦\\n> - 怎么判断成立？\\n\\n正文段落。\\n\\n> [!training] 思维训练\\n> 情境任务。\\n\\n> [!exercise] 练习与应用\\n> 概念检测。';
      const badMd = '## ' + ((req.chapter && req.chapter.title) || '本节') + '\\n\\n正文没有栏目，出处标 [1]。';
      if (!isRewrite) {
        window.__veinNotes.push({
          task: req.task,
          section: req.chapter && req.chapter.title,
          refine: req.user_context && req.user_context.refine_instruction,
          images: images.length,
          scanText: text.includes('本节的教材书页'),
          scanSource: (req.sources || []).some((s) => String(s.id).startsWith('scan.')),
        });
      }
      content = JSON.stringify({ status: 'ok', markdown: isRewrite ? okMd : badMd, unresolved: [] });
    } else if (text.includes('整个回答只给 JSON')) {
      content = JSON.stringify({
        entries: [
          { title: '第 1 章　静电场', printed: 1 },
          { title: '1.4　高斯定理', printed: 11 },
          { title: '第 2 章　静电场中的导体', printed: 21 },
        ],
        bodyStart: { printed: 1, image: 15 },
      });
    } else if (text.includes('片段 JSON（fragments）')) {
      content = JSON.stringify({ fragments: [{ range: 'PDF 第 1–40 页', notes: ['按书页读出的要点'], lessons: [{ title: '电磁学讲义', sections: ['静电场', '高斯定理'] }], missing: [] }], tocNotes: [] });
    } else if (text.includes('按提示词合并')) {
      content = planJson;
    } else if (text.includes('只输出整理方案')) {
      content = planJson;
    } else if (text.includes('书页图')) {
      content = '高斯定理把电场通量与包围电荷联系起来……这就是 [1]' + (images.length > 1 ? '；再对照 [8]。' : '。');
    } else if (text.includes('SLOWTEST')) {
      content = '这是后台任务：切到别的板块再切回来，回答照常完成，没有被路由切换打断。';
    } else {
      content = '问题没有对上目录里的某一节。';
    }
    // 后台任务保活测试：这条请求晚 2.5 秒才回，给测试留出「切路由再切回」的窗口
    if (text.includes('SLOWTEST')) await new Promise((r) => setTimeout(r, 2500));
    return { ok: true, json: async () => ({ choices: [{ message: { content }, finish_reason: 'stop' }] }) };
  };
  return true;
})()`;

/* ---------- 浏览器 ---------- */

const profile = mkdtempSync(join(tmpdir(), 'vein-scan-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--no-proxy-server',
  '--window-size=1366,800',
  'about:blank',
], { stdio: 'ignore' });

const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

let ws;
try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      target = list.find((item) => item.type === 'page');
    } catch {}
  }
  if (!target) throw new Error('Chrome did not expose a CDP target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    ws.addEventListener('open', done, { once: true });
    ws.addEventListener('error', fail, { once: true });
  });
  let seq = 0;
  const pending = new Map();
  const browserErrors = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Page.javascriptDialogOpening') {
      void send('Page.handleJavaScriptDialog', { accept: true });
    }
    if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      browserErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
    if (!message.id || !pending.has(message.id)) return;
    const { resolve: done, reject: fail } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? fail(new Error(JSON.stringify(message.error))) : done(message.result);
  });
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++seq;
    pending.set(id, { resolve: done, reject: fail });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    let result;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        break;
      } catch (e) {
        if (attempt < 25 && /navigated or closed|Cannot find context|context was destroyed/.test(String(e.message))) {
          await sleep(200);
          continue;
        }
        throw e;
      }
    }
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const navigate = async (path) => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}${path}` });
    await waitFor(`location.pathname + location.search === ${JSON.stringify(path)} && document.readyState === 'complete'`);
  };
  const viewport = async (width, height, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await sleep(200);
  };
  const screenshot = async (name) => {
    const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(join(EVIDENCE, name), Buffer.from(result.data, 'base64'));
    return join(EVIDENCE, name);
  };
  const setInput = (sel, value) =>
    evaluate(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) return false; const proto = i instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype; const set = Object.getOwnPropertyDescriptor(proto, 'value').set; set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('DOM.enable');
  await viewport(1366, 800, false);

  // 假模型在每次新文档加载前装好（导航后仍在）；模型设置先写进当前标签页
  await send('Page.addScriptToEvaluateOnNewDocument', { source: fakeModel });
  // 模拟没有 Map/WeakMap.prototype.getOrInsertComputed 的老浏览器（用户报错的真实环境）：在任何页面脚本前删掉原生方法，
  // 之后整条 PDF 链路（主线程渲染 + worker）都必须靠 app 里的补丁走通
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Map.prototype.getOrInsertComputed; delete WeakMap.prototype.getOrInsertComputed; window.__veinUpsertDeleted = true;' });
  await navigate('/workspace');
  await evaluate(`sessionStorage.setItem('vein.model', JSON.stringify({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:${PORT}/v1', model: 'fake-vision', apiKey: 'test-key' })), true`);
  check(
    '老浏览器模拟：原生 getOrInsertComputed（Map 与 WeakMap）已在页面脚本前删掉',
    await evaluate(`window.__veinUpsertDeleted === true && !('getOrInsertComputed' in Map.prototype) && !('getOrInsertComputed' in WeakMap.prototype)`),
    String(await evaluate(`JSON.stringify({ deleted: window.__veinUpsertDeleted, mapHas: 'getOrInsertComputed' in Map.prototype, weakmapHas: 'getOrInsertComputed' in WeakMap.prototype })`)),
  );

  const setupWorkspace = async (wsName, pdf, path) => {
    const b64 = pdf.toString('base64');
    const id = await evaluate(`(async () => {
      const b = await import('/src/store/browser.ts');
      const w = await b.createBrowserWorkspace(${JSON.stringify(wsName)});
      const bin = atob(${JSON.stringify(b64)});
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await b.writeBrowserFile(w, ${JSON.stringify(path)}, new Blob([bytes], { type: 'application/pdf' }));
      return w.id;
    })()`);
    await navigate(`/workspace?ws=${encodeURIComponent(id)}`);
    await waitFor(`document.getElementById('dock-input')`);
    await sleep(300);
  };
  const probePdf = async (pdf) =>
    evaluate(`(async () => {
      const { pdfText, isScan } = await import('/src/features/connection/pdf.ts');
      const bin = atob(${JSON.stringify(pdf.toString('base64'))});
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      try {
        const t = await pdfText(bytes.buffer, 'probe-' + ${JSON.stringify(pdf.toString('base64')).length}, 80);
        return { pages: t.total, chars: t.pages.map((p) => p.length), scan: isScan(t.pages) };
      } catch (e) {
        return { error: String(e) };
      }
    })()`);
  const ask = async (q) => {
    await setInput('#dock-input', q);
    await evaluate(`document.querySelector('.dock-bar').requestSubmit(), true`);
    // 等回答落定：出现出处列表，或出现错误提示
    for (let i = 0; i < 200; i++) {
      if (await evaluate(`Boolean([...document.querySelectorAll('.answer-hits, [role=alert]')].length)`)) return;
      await sleep(100);
    }
    const dump = await evaluate(`({
      dock: document.querySelector('.dock')?.innerHTML.slice(0, 500) ?? null,
      calls: window.__veinCalls?.map((c) => ({ images: c.images, text: c.text.slice(0, 200) })) ?? [],
      model: sessionStorage.getItem('vein.model'),
      answer: document.querySelector('.dock-answer .answer-body')?.textContent?.slice(0, 120) ?? null,
    })`);
    throw new Error(`回答没落定：${JSON.stringify(dump)}`);
  };
  const hitsText = () => evaluate(`[...document.querySelectorAll('.answer-hits button')].map((b) => b.textContent.trim())`);

  // ---------- 路线一：PDF 自带书签 → 程序读目录定位，只发命中章节的书页图 ----------
  await setupWorkspace('扫描书签版', outlinePdf, '书/电磁学.pdf');
  console.log('书签版 PDF 探测：', JSON.stringify(await probePdf(outlinePdf)));
  check(
    '补丁已接上：删掉原生方法后 app 自己补回（Map 与 WeakMap），后面的 PDF 链路全靠它走通',
    await evaluate(`typeof Map.prototype.getOrInsertComputed === 'function' && typeof WeakMap.prototype.getOrInsertComputed === 'function'`),
    String(await evaluate(`JSON.stringify({ map: typeof Map.prototype.getOrInsertComputed, weakmap: typeof WeakMap.prototype.getOrInsertComputed })`)),
  );
  await ask('高斯定理是什么？');
  const outlineHits = await hitsText();
  check('书签路线：出处指到「第 2 页」（1.4 节对应的 PDF 页）', outlineHits.some((t) => t.includes('第 2 页')), JSON.stringify(outlineHits));
  const outlineCalls = await evaluate(`window.__veinCalls.map((c) => c.images)`);
  check('书签路线：只发 1 张书页图，且没有再调目录（无 14 页大调用）', JSON.stringify(outlineCalls) === '[1]', JSON.stringify(outlineCalls));
  const outlineText = await evaluate(`document.querySelector('.answer-body')?.textContent ?? ''`);
  check('书签路线：回答正文带 [1] 出处编号', outlineText.includes('[1]'), outlineText.slice(0, 80));
  await screenshot('scan-ask-outline-1366.png');

  // ---------- 路线二：无书签 → 看图模型读前 14 页目录，换算页码后只发命中章节 ----------
  await setupWorkspace('扫描无书签版', visionPdf, '书/电磁学.pdf');
  console.log('无书签版 PDF 探测：', JSON.stringify(await probePdf(visionPdf)));
  await ask('1.4 节讲什么？');
  const visionHits = await hitsText();
  check('无书签路线：出处按「图号 → PDF 页码」映射（第 25 页起）', visionHits.some((t) => t.includes('第 25 页')) && visionHits.some((t) => t.includes('第 32 页')), JSON.stringify(visionHits));
  const visionCalls = await evaluate(`window.__veinCalls.map((c) => c.images)`);
  check('无书签路线：先 14 页目录调用，再 10 页回答调用（整节 25–34 页全发，不再封顶 8 页）', visionCalls.length >= 2 && visionCalls[0] === 14 && visionCalls[1] === 10, JSON.stringify(visionCalls));
  const visionTocText = await evaluate(`window.__veinCalls[0].text`);
  check('无书签路线：目录调用明说是读目录、只给 JSON', visionTocText.includes('读出目录') && visionTocText.includes('只给 JSON'), visionTocText.slice(0, 80));
  const visionSys = await evaluate(`window.__veinCalls.map((c) => c.sys)`);
  check('无书签路线：读目录与回答的系统提示词都附水印忽略规则', visionSys.length >= 2 && visionSys.every((s) => String(s).includes('水印不是正文')), JSON.stringify(visionSys.map((s) => String(s).slice(-80))));
  await screenshot('scan-ask-vision-1366.png');

  // ---------- 水印款：每页文本层只有水印串 → 判定仍是扫描件；页图原样发出（不抹），模型按提示词忽略 ----------
  const probeWm = await probePdf(visionPdf);
  check('水印款：每页只有水印短文本（>0 且 <50 字）仍判为扫描件', probeWm.scan === true && probeWm.chars.length === 40 && probeWm.chars.every((c) => c > 0 && c < 50), JSON.stringify(probeWm));
  const wmKind = await evaluate(`(async () => {
    const { readScanAttachment } = await import('/src/features/connection/exploreAi.ts');
    const bin = atob(${JSON.stringify(visionPdf.toString('base64'))});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([new Blob([bytes], { type: 'application/pdf' })], '水印版.pdf', { type: 'application/pdf' });
    return (await readScanAttachment(file)).kind;
  })()`);
  check('水印款：统一判定（≥50 字）下整理面板走扫描件支路 pdfscan', wmKind === 'pdfscan', String(wmKind));
  const wmPixels = await Promise.race([
    evaluate(`(async () => {
      const step = (name, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('hang at ' + name)), 15_000))]);
      try {
        const [{ renderFilePages }] = await step('import', Promise.all([import('/src/features/connection/scannedPdf.ts')]));
        const bin = atob(${JSON.stringify(visionPdf.toString('base64'))});
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([new Blob([bytes], { type: 'application/pdf' })], '水印版.pdf', { type: 'application/pdf' });
        const parts = await step('renderFilePages', renderFilePages(file, 1, 1, 400));
        const img = new Image();
        await step('decode', new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'data:image/jpeg;base64,' + parts[0].data; }));
        const cvs = document.createElement('canvas');
        cvs.width = img.width; cvs.height = img.height;
        const ctx = cvs.getContext('2d');
        ctx.drawImage(img, 0, 0);
        let dark = 0;
        for (let y = 0; y < cvs.height; y += 5)
          for (let x = 0; x < cvs.width; x += 5) {
            const p = ctx.getImageData(x, y, 1, 1).data;
            if (p[0] < 90 && p[1] < 90 && p[2] < 100) dark += 1;
          }
        return { dark, w: cvs.width, h: cvs.height };
      } catch (e) {
        return { error: String(e) };
      }
    })()`),
    new Promise((_, reject) => setTimeout(() => reject(new Error('水印像素断言 90 秒超时')), 90_000)),
  ]);
  check('水印不抹：页图原样发出，水印字还在图里（交给模型按提示词忽略）', !wmPixels.error && wmPixels.dark > 20, JSON.stringify(wmPixels));

  // ---------- 整理支路：扫描件附件 → 整本书页图直发（2026-11-28 简化指令：不读目录、不按点名章节选页） ----------
  const scanFile = join(profile, '电磁学.pdf');
  writeFileSync(scanFile, visionPdf);
  await evaluate(`[...document.querySelectorAll('.dock-tabs button')].find((b) => b.textContent.includes('整理'))?.click(), true`);
  await waitFor(`Boolean(document.querySelector('.desk-panel'))`);
  const attachScan = async (path) => {
    const { root: r } = await send('DOM.getDocument');
    const q = await send('DOM.querySelector', { nodeId: r.nodeId, selector: '.desk-attach input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [path] });
    await waitFor(`Boolean(document.querySelector('.desk-chip'))`);
    return evaluate(`[...document.querySelectorAll('.desk-chip')].map((c) => c.textContent).join(' | ')`);
  };
  const chipsA = await attachScan(scanFile);
  check('整理：扫描件附件上标记「扫描版」', chipsA.includes('电磁学.pdf') && chipsA.includes('扫描版'), chipsA.trim());

  const orgStart = await evaluate(`window.__veinCalls.length`);
  const organize = async (instruction, polls = 300) => {
    await setInput('.desk-panel textarea', instruction);
    await evaluate(`document.querySelector('.desk-panel .btn.primary').click(), true`);
    for (let i = 0; i < polls; i++) {
      if (i === 0) await sleep(250);
      const ready = await evaluate(`(() => { const o = document.querySelector('.desk-outline'); const b = document.querySelector('.desk-panel .btn.primary'); return Boolean(o) && b && !b.disabled; })()`);
      if (ready) return;
      await sleep(100);
    }
    throw new Error(`整理方案没落定：${instruction}`);
  };
  const orgCalls = () => evaluate(`window.__veinCalls.slice(${orgStart})`);

  // 第一轮：40 页整本书一条消息直发（无目录调用），模型直接给方案（含逐节页区间 pages）
  await organize('根据第 1、2 章生成讲义');
  const rA = await orgCalls();
  check('整理直发：40 页整本书一条消息发全（40 张图，无目录调用）', rA.length === 1 && rA[0].images === 40, JSON.stringify(rA.map((c) => c.images)));
  check(
    '整理直发：消息说明整本书随消息全发、PDF 页码从第 1 页连续数（非印刷页码）',
    rA[0].text.includes('全书共 40 页') && rA[0].text.includes('这一次全部随消息发出') && rA[0].text.includes('第 [1]–[40] 张依次是 PDF 第 1–40 页的书页图。') && rA[0].text.includes('不是书页上印的印刷页码'),
    rA[0].text.match(/### 扫描版 PDF[\s\S]{0,120}/)?.[0] ?? '',
  );
  const orgPanelA = await evaluate(`document.querySelector('.desk-panel')?.textContent ?? ''`);
  check('整理直发：讲义目录显示电磁学讲义/静电场', orgPanelA.includes('电磁学讲义') && orgPanelA.includes('静电场'), '');
  check('整理直发：方案带「模型在等你补充」的续轮窗口（ask 反馈给读者）', orgPanelA.includes('模型在等你补充') && orgPanelA.includes('第 3 章'), '');
  check('整理：系统提示词附水印忽略规则', rA[0].sys.includes('水印不是正文'), String(rA[0].sys).slice(-80));
  await screenshot('scan-organize-whole-1366.png');

  // 第二轮（续轮）：整本书页图照发，消息带此前对话与方案 JSON
  check('整理续轮：按钮变为「补充并出方案」', (await evaluate(`document.querySelector('.desk-panel .btn.primary').textContent`)).includes('补充并出方案'), '');
  await organize('第 2 章再核对一遍，重点是静电场中的导体');
  const rB = await orgCalls();
  check(
    '整理续轮：整本书页图重发（40 张），带此前对话（读者指令 + 方案 JSON）与重发说明',
    rB.length === 2 && rB[1].images === 40 && rB[1].text.includes('整本书页图这一轮照发') && rB[1].text.includes('读者：根据第 1、2 章生成讲义') && rB[1].text.includes('你给的方案 JSON：'),
    JSON.stringify(rB.map((c) => c.images)),
  );

  // ---------- 大本分批：84 页 PDF → 40/40/4 三条页图消息 + 一条纯文字按片段合并 ----------
  const bigFile = join(profile, 'bigbook', '电磁学.pdf');
  mkdirSync(join(profile, 'bigbook'));
  writeFileSync(bigFile, bigPdf);
  await setupWorkspace('扫描大本版', bigPdf, '书/电磁学.pdf');
  // 新页面 dock 默认收起（问询栏常驻，面板隐藏）：走一遍真实提问流程把对话打开
  await setInput('#dock-input', '打开对话');
  await evaluate(`document.querySelector('.dock-bar').requestSubmit(), true`);
  await waitFor(`Boolean(document.querySelector('.dock-tabs'))`);
  await waitFor(`Boolean(document.querySelector('.answer-body, [role=alert]'))`);
  await evaluate(`[...document.querySelectorAll('.dock-tabs button')].find((b) => b.textContent.includes('整理'))?.click(), true`);
  await waitFor(`Boolean(document.querySelector('.desk-panel'))`);
  await attachScan(bigFile);
  const orgStart2 = await evaluate(`window.__veinCalls.length`);
  await organize('根据第 1、2 章生成讲义', 900);
  const rC = await evaluate(`window.__veinCalls.slice(${orgStart2})`);
  check(
    '整理分批：84 页书页分三条消息发（40/40/4），每条只回片段 JSON，最后一条纯文字消息按片段合并',
    rC.map((c) => c.images).join(',') === '40,40,4,0' && rC.slice(0, 3).every((c) => c.text.includes('片段 JSON（fragments）')),
    JSON.stringify(rC.map((c) => c.images)),
  );
  check(
    '整理分批：三批页图说明按 PDF 页码连续（1–40 / 41–80 / 81–84，各带「分批发送」）',
    rC[0].text.includes('第 [1]–[40] 张依次是 PDF 第 1–40 页的书页图。') && rC[1].text.includes('第 [1]–[40] 张依次是 PDF 第 41–80 页的书页图。') && rC[2].text.includes('第 [1]–[4] 张依次是 PDF 第 81–84 页的书页图。') && rC.slice(0, 3).every((c) => c.text.includes('分批发送')),
    '',
  );
  check(
    '整理分批：合并调用纯文字（0 张图），附上此前读出的片段 JSON 与「按提示词合并」指示',
    rC[3].images === 0 && rC[3].text.includes('按提示词合并') && rC[3].text.includes('此前各条消息读出的书页片段') && rC[3].text.includes('"fragments"'),
    rC[3].text.slice(-200),
  );
  const orgPanelC = await evaluate(`document.querySelector('.desk-panel')?.textContent ?? ''`);
  check('整理分批：合并后的方案照常显示（电磁学讲义 + 等你补充窗口）', orgPanelC.includes('电磁学讲义') && orgPanelC.includes('模型在等你补充'), '');
  await screenshot('scan-organize-batch-1366.png');
  await viewport(420, 800, true);
  await sleep(300);
  await screenshot('scan-organize-420.png');
  await viewport(1366, 800, false);
  await sleep(200);

  // ---------- 讲义支路：整理带出的扫描件 → 每节按方案报的页区间附书页图（B 方案）；补充指令重写仍带图 ----------
  await evaluate(`[...document.querySelectorAll('.dock-tabs button')].find((b) => b.textContent.includes('生成讲义'))?.click(), true`);
  await waitFor(`(document.querySelector('.desk-panel')?.textContent ?? '').includes('已带扫描件教材')`);
  check('讲义接线：生成前面板提示「已带扫描件教材」（从整理步骤自动带出，无需再放附件）', true, '');
  const notesStart = await evaluate(`window.__veinNotes.length`);
  const callsStart = await evaluate(`window.__veinCalls.length`);
  await evaluate(`document.querySelector('.desk-panel .btn.primary').click(), true`);
  for (let i = 0; i < 400; i++) {
    if (await evaluate(`window.__veinNotes.length >= ${notesStart} + 2`)) break;
    await sleep(100);
  }
  const lessonNotes = await evaluate(`window.__veinNotes.slice(${notesStart})`);
  check(
    '讲义接线（B 方案）：两节按方案里模型报的页区间发书页（静电场 15–34 页 = 20 张、高斯定理 25–34 页 = 10 张），正文请求都带 NoteRequest',
    lessonNotes.length === 2 && lessonNotes[0].section === '静电场' && lessonNotes[0].images === 20 && lessonNotes[0].scanText === true && lessonNotes[1].section === '高斯定理' && lessonNotes[1].images === 10 && lessonNotes[1].scanText === true,
    JSON.stringify(lessonNotes),
  );
  check('讲义接线：扫描件登记进 sources（避免「无来源」拒绝写正文）', lessonNotes.every((n) => n.scanSource === true), '');
  await waitFor(`Boolean(document.querySelector('.chg-overlay'))`);
  const previewText = await evaluate(`document.querySelector('.chg-overlay')?.textContent ?? ''`);
  check('讲义接线：正文预览弹出（含两节标题）', previewText.includes('静电场') && previewText.includes('高斯定理'), previewText.slice(0, 100));
  const lessonCalls = await evaluate(`window.__veinCalls.slice(${callsStart})`);
  check(
    '讲义检查＋重写：栏目不全的首写被程序拦下，两节各重写一次（重写请求带问题清单）',
    lessonCalls.length === 4 && lessonCalls.filter((c) => c.rewrite).length === 2 && lessonCalls.every((c) => c.text.includes('## NoteRequest')),
    JSON.stringify(lessonCalls.map((c) => c.rewrite)),
  );
  check(
    '讲义检查＋重写：预览采用重写后带栏目的版本（问题探讨/思维训练/练习与应用都在）',
    previewText.includes('问题探讨') && previewText.includes('思维训练') && previewText.includes('练习与应用'),
    previewText.slice(0, 120),
  );
  await screenshot('scan-lesson-1366.png');

  // 讲义续轮：补充指令重写 → 请求带 refine_instruction、任务改 revise，书页图照旧附带
  await evaluate(`document.querySelector('.chg-overlay .btn.quiet').click(), true`);
  await waitFor(`!document.querySelector('.chg-overlay')`);
  await setInput('.desk-panel input[placeholder*="补充指令"]', '第 2 节的例题换成教材原题');
  check('讲义续轮：输入补充指令后按钮变为「按补充重写」', (await evaluate(`document.querySelector('.desk-panel .btn.primary').textContent`)).includes('按补充重写'), '');
  const notesStart2 = await evaluate(`window.__veinNotes.length`);
  await evaluate(`document.querySelector('.desk-panel .btn.primary').click(), true`);
  for (let i = 0; i < 400; i++) {
    if (await evaluate(`window.__veinNotes.length >= ${notesStart2} + 2`)) break;
    await sleep(100);
  }
  const refineNotes = await evaluate(`window.__veinNotes.slice(${notesStart2})`);
  check(
    '讲义续轮：两节都按 revise 重写，请求带补充指令，书页图照旧附带（20/10 张）',
    refineNotes.length === 2 && refineNotes.every((n) => n.task === 'revise' && n.refine === '第 2 节的例题换成教材原题' && n.scanText === true) && refineNotes[0].images === 20 && refineNotes[1].images === 10,
    JSON.stringify(refineNotes),
  );
  await evaluate(`document.querySelector('.chg-overlay .btn.quiet')?.click(), true`);
  await viewport(420, 800, true);
  await sleep(300);
  await screenshot('scan-lesson-420.png');
  await evaluate(`[...document.querySelectorAll('.dock-tabs button')].find((b) => b.textContent.includes('问答'))?.click(), true`);
  await sleep(300);
  await screenshot('scan-ask-vision-420.png');

  // ---------- 后台任务保活：长文本生成中途切到别的板块再切回，任务不中断、结果照常恢复 ----------
  await viewport(1366, 800, false);
  await sleep(200);
  // 建一个没有扫描件的普通工作区，问答走常规检索支路（单次模型调用），便于控制节奏
  const slowId = await evaluate(`(async () => {
    const b = await import('/src/store/browser.ts');
    const w = await b.createBrowserWorkspace('后台任务版');
    await b.writeBrowserFile(w, 'notes/README.md', new Blob(['# 测试\\n普通笔记，无扫描件。'], { type: 'text/markdown' }));
    return w.id;
  })()`);
  await navigate(`/workspace?ws=${encodeURIComponent(slowId)}`);
  await waitFor(`document.getElementById('dock-input')`);
  await sleep(300);
  // 问一个带 SLOWTEST 的问题：假模型收到后晚 2.5 秒才回，留出切路由的窗口
  await setInput('#dock-input', 'SLOWTEST 后台任务测试');
  await evaluate(`document.querySelector('.dock-bar').requestSubmit(), true`);
  await waitFor(`window.__veinCalls.some((c) => c.text.includes('SLOWTEST'))`);
  // 客户端切到图谱（组件卸载、不整页刷新），再切回工作台
  await evaluate(`[...document.querySelectorAll('.topbar-nav a')].find((a) => (a.getAttribute('href') || '').startsWith('/atlas')).click(), true`);
  await waitFor(`location.pathname === '/atlas'`);
  await evaluate(`[...document.querySelectorAll('.topbar-nav a')].find((a) => (a.getAttribute('href') || '').startsWith('/workspace')).click(), true`);
  await waitFor(`location.pathname === '/workspace'`);
  // 切回后 dock 默认收起：等面板重新挂载，点开输入框看答案
  await waitFor(`document.getElementById('dock-input')`);
  // 任务在后台照常跑完：从仓库直接读快照，证明「切路由没中断、结果还在仓库」
  const askKey = `ask:${slowId}`;
  const waitTaskDone = async () => {
    for (let i = 0; i < 200; i++) {
      const done = await evaluate(`(async () => { const { taskSnapshot } = await import('/src/app/taskStore.ts'); return taskSnapshot()[${JSON.stringify(askKey)}]?.status === 'done'; })()`);
      if (done) return;
      await sleep(100);
    }
    throw new Error('后台任务在切路由后没完成');
  };
  await waitTaskDone();
  const slowResult = await evaluate(`(async () => { const { taskSnapshot } = await import('/src/app/taskStore.ts'); return taskSnapshot()[${JSON.stringify(askKey)}]; })()`);
  check(
    '后台任务：切到图谱再切回，任务照常完成（未中断、结果还在仓库）',
    slowResult.status === 'done' && String(slowResult.result?.answer?.text ?? '').includes('后台任务') && String(slowResult.result?.answer?.text ?? '').includes('路由切换'),
    JSON.stringify({ status: slowResult.status, label: slowResult.label, text: String(slowResult.result?.answer?.text ?? '').slice(0, 60) }),
  );
  // 真鼠标点开输入框（focus 才展开对话），截下「恢复出的答案」作证据
  const dockBox = await evaluate(`(() => { const r = document.getElementById('dock-input').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dockBox.x, y: dockBox.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dockBox.x, y: dockBox.y, button: 'left', clickCount: 1 });
  await waitFor(`Boolean(document.querySelector('.answer-body'))`);
  const slowText = await evaluate(`document.querySelector('.answer-body')?.textContent ?? ''`);
  check('后台任务：切回后点开对话，恢复出的回答与仓库一致', slowText.includes('后台任务'), slowText.slice(0, 60));
  await screenshot('bg-task-survived-1366.png');
  await viewport(420, 800, true);
  await sleep(300);
  await screenshot('bg-task-survived-420.png');
  await viewport(1366, 800, false);
  await sleep(200);

  const appErrors = browserErrors.filter((e) => !/Failed to load resource|net::|ERR_/.test(e));
  check('控制台无应用级错误', appErrors.length === 0, appErrors.slice(0, 3).join(' / '));
} catch (e) {
  failures.push(`脚本异常：${e.message}`);
  console.log('FAIL 脚本异常 —', e.message);
} finally {
  try {
    const ver = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json();
    const bs = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((ok) => { bs.onopen = ok; });
    bs.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(800);
  } catch {}
  chrome.kill();
  await server.close();
}
console.log(failures.length ? `\n${failures.length} 项未过：${failures.join('；')}` : '\n全部通过');
process.exit(failures.length ? 1 : 0);
