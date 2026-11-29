import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chat, extractJson } from '../../ai/chat';
import { memoryStore } from '../../store/memoryStore';
import type { ModelConfig } from '../../ui/prefs';
import { checkOutput, collectInput, diffDocs, diffSize, generateMind, NOTE_BUDGET, SPAN_CAP, splitNote, UPDATE_BUDGET, updateMind, type MindInput } from './mindGen';

const mocks = vi.hoisted(() => ({ indexedBranchPages: vi.fn() }));
vi.mock('../connection/pdfPages', () => ({
  indexedBranchPages: (...a: unknown[]) => mocks.indexedBranchPages(...a),
}));

const NOTE = `# 应力

开头一段。

## 柯西应力

$$\\sigma_{ij} = \\sigma_{ji}$$

\`\`\`
# 这不是标题
\`\`\`
`;

const input = (over: Partial<MindInput> = {}): MindInput => ({
  kb: { title: '力学' },
  nodes: [{ id: 'n.stress', title: '应力', kind: 'concept', aliases: [] }],
  relations: [],
  notes: splitNote('notes/应力.md', NOTE),
  existingMap: null,
  userRequest: '生成一张思维导图',
  scanBooks: [],
  ...over,
});

beforeEach(() => {
  mocks.indexedBranchPages.mockReset();
});

describe('笔记切片', () => {
  it('按标题切段并记下锚点，代码块里的 # 不算标题', () => {
    const spans = splitNote('notes/应力.md', NOTE);
    expect(spans.map((s) => s.anchor)).toEqual(['notes/应力.md#应力', 'notes/应力.md#柯西应力']);
    expect(spans[1]!.text).toContain('# 这不是标题');
  });

  it('只收工作区里的笔记，不收 maps/ 与 .vein/', async () => {
    const { store } = memoryStore({
      'notes/应力.md': NOTE,
      'maps/mind.json': '{}',
      '.vein/prompts/atlas.mindmap.md': '# 我的提示词',
      'kb.json': JSON.stringify({ title: '弹性力学', subtitle: '一条线' }),
    });
    const { input: got, stats } = await collectInput(store, '力学', null);
    expect(got.notes.map((n) => n.anchor)).toEqual(['notes/应力.md#应力', 'notes/应力.md#柯西应力']);
    expect(stats).toMatchObject({ files: 1, dropped: 0, truncated: 0 });
    expect(got.kb).toEqual({ title: '弹性力学', subtitle: '一条线' });
  });

  it('把工作区里的 PDF 教材记进 scanBooks（不读内容），跳过 maps/ 与 .vein/', async () => {
    const { store } = memoryStore({
      '书/电磁学.pdf': 'PDF 占位',
      'maps/旧图.pdf': 'x',
      '.vein/内部.pdf': 'x',
    });
    const { input: got } = await collectInput(store, '力学', null);
    const size = 'PDF 占位'.length;
    expect(got.scanBooks).toEqual([{ path: '书/电磁学.pdf', name: '电磁学.pdf', size, key: `书/电磁学.pdf:${size}` }]);
  });

  it('超出预算的段落计数丢弃，总字数不超上限', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 40; i += 1) files[`notes/${String(i).padStart(2, '0')}.md`] = `# 节${i}\n${'x'.repeat(999)}`;
    const { store } = memoryStore(files);
    const { input: got, stats } = await collectInput(store, '力学', null);
    expect(stats.dropped).toBeGreaterThan(0);
    expect(stats.chars).toBeLessThanOrEqual(NOTE_BUDGET);
    expect(got.notes.length + stats.dropped).toBe(40);
  });

  it('单段过长只取前 SPAN_CAP 字并计数', async () => {
    const { store } = memoryStore({ 'notes/长.md': `# 长\n${'y'.repeat(5000)}` });
    const { input: got, stats } = await collectInput(store, '力学', null);
    expect(got.notes[0]!.text.length).toBe(SPAN_CAP + 1);
    expect(got.notes[0]!.text.endsWith('…')).toBe(true);
    expect(stats.truncated).toBe(1);
  });

  it('预算不够时先给与图谱相关的小节，送出顺序仍按文件原序', async () => {
    const { store } = memoryStore({
      'notes/a-无关.md': `# 无关\n${'z'.repeat(900)}`,
      'notes/b-相关.md': '# 柯西应力\n应力张量是对称的。',
    });
    const graph = { nodes: [{ id: 'n.stress', title: '柯西应力', kind: 'concept', aliases: [] }], relations: [] };
    const { input: got } = await collectInput(store, '力学', graph, { budget: 500 });
    expect(got.notes.map((n) => n.anchor)).toEqual(['notes/b-相关.md#柯西应力']);
    const both = await collectInput(store, '力学', graph);
    expect(both.input.notes.map((n) => n.anchor)).toEqual(['notes/a-无关.md#无关', 'notes/b-相关.md#柯西应力']);
  });

  it('更新路径按请求挑相关段落；ranked:false 时按原序收满预算', async () => {
    const { store } = memoryStore({
      'notes/a.md': '# 甲\n unrelated filler '.repeat(60),
      'notes/b.md': '# 乙\n法方程与解的唯一性。',
    });
    const { input: got } = await collectInput(store, '力学', null, { query: '法方程 唯一性', budget: UPDATE_BUDGET });
    expect(got.notes.map((n) => n.anchor)).toContain('notes/b.md#乙');
    const plain = await collectInput(store, '力学', null, { ranked: false });
    expect(plain.input.notes.map((n) => n.anchor)).toEqual(['notes/a.md#甲', 'notes/b.md#乙']);
  });
});

describe('核对模型输出（保真）', () => {
  it('删掉原文里没有的公式、编造的出处、图谱里不存在的 ref，并告诉用户', () => {
    const raw = {
      title: '力学',
      root: {
        id: 'whatever',
        text: '力学',
        kids: [
          {
            id: 'a',
            text: '应力',
            ref: 'n.stress',
            src: 'notes/应力.md#柯西应力',
            f: ['\\sigma_{ij}=\\sigma_{ji}', 'E=mc^2'],
            kids: [{ id: 'b', text: '编的', ref: 'n.fake', src: '教材第 99 页', kids: [] }],
          },
          { id: 'a', text: '重复 id', kids: [] },
          { id: 'c', text: '', kids: [] },
        ],
      },
      links: [{ from: 'a', to: 'b' }],
    };
    const r = checkOutput(raw, input());
    const [a, dup] = r.doc.root.kids;
    expect(r.doc.root.id).toBe('root');
    expect(a).toMatchObject({ ref: 'n.stress', src: '应力 § 柯西应力', f: ['\\sigma_{ij}=\\sigma_{ji}'], band: 0, side: 1 });
    expect(a!.kids[0]).not.toHaveProperty('ref');
    expect(a!.kids[0]).not.toHaveProperty('src');
    expect(dup!.id).not.toBe('a');
    expect(r.doc.root.kids).toHaveLength(2); // 空主题丢弃
    expect(r.doc.links).toEqual([]); // 模型不得画「我的连线」
    expect(r.fixes.join('；')).toMatch(/1 条公式.*1 处出处.*1 处指向.*1 个重复/);
    expect(r.warnings.some((w) => w.includes('主题'))).toBe(true);
  });

  it('没有 root 的回答直接判失败', () => {
    expect(() => checkOutput({ title: 'x' }, input())).toThrow('缺少 root');
  });

  it('容忍 ```json 围栏和前后的话', () => {
    expect(extractJson('好的：\n```json\n{"a":1}\n```\n以上')).toEqual({ a: 1 });
    expect(() => extractJson('我不会')).toThrow('JSON');
  });
});

describe('模型调用（浏览器直连）', () => {
  const cfg: ModelConfig = { provider: 'openai-compatible', baseUrl: 'https://api.example.com/v1/', model: 'm', apiKey: 'sk-test' };
  afterEach(() => vi.unstubAllGlobals());

  it('OpenAI 兼容：POST /chat/completions，key 只在请求头里', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }] })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await chat(cfg, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])).toBe('hi');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-test');
    expect(JSON.parse(init.body as string).messages[0]).toEqual({ role: 'system', content: 's' });
  });

  it('Anthropic：POST /messages，带浏览器直连头，system 单独放', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await chat({ ...cfg, provider: 'anthropic' }, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }])).toBe('ok');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/v1/messages');
    expect((init.headers as Record<string, string>)['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(JSON.parse(init.body as string)).toMatchObject({ system: 's', messages: [{ role: 'user', content: 'u' }] });
  });

  it('401、截断、跨域失败都给人话', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 401 })));
    await expect(chat(cfg, [])).rejects.toThrow('拒绝了这个 key');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{' }, finish_reason: 'length' }] }))));
    await expect(chat(cfg, [])).rejects.toThrow('续写几次后仍未写完');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(chat(cfg, [])).rejects.toThrow('跨域');
  });

  it('端到端：先大纲再逐枝；工作区覆盖的提示词会被用上，输出经过核对、修复一轮', async () => {
    const outline = { title: '力学', rootText: '力学', branches: [{ id: 'a', text: '应力', band: 1, focus: '应力张量' }] };
    const branch = { id: 'a', branch: { text: '应力', f: ['E=mc^2'], kids: [] } };
    const repair = { fixes: [] }; // 模型没修掉：靠 checkOutput 删除兜底
    const parts = [outline, branch, repair];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(parts.shift()) + '\n```' }, finish_reason: 'stop' }] })));
    vi.stubGlobal('fetch', fetchMock);
    const { store } = memoryStore({ '.vein/prompts/atlas.mindmap.md': '# 我自己的导图规则' });
    const r = await generateMind(cfg, store, input());
    const sent = JSON.parse(fetchMock.mock.calls[0]![1].body as string).messages[0].content as string;
    expect(sent).toContain('# 我自己的导图规则');
    expect(sent).toContain('质量底线'); // 共用底线不能被工作区覆盖掉
    expect(fetchMock.mock.calls).toHaveLength(3); // 大纲 → 枝 → 修复轮
    expect(r.doc.root.kids[0]).toMatchObject({ id: 'a', text: '应力' });
    expect(r.doc.root.kids[0]).not.toHaveProperty('f');
    expect(r.fixes[0]).toContain('公式');
  });

  it('两步生成：大纲为空判失败；枝没给内容给人话', async () => {
    const reply = (body: string) => new Response(JSON.stringify({ choices: [{ message: { content: body }, finish_reason: 'stop' }] }));
    vi.stubGlobal('fetch', vi.fn(async () => reply('{"title":"力学","branches":[]}')));
    const { store } = memoryStore();
    await expect(generateMind(cfg, store, input())).rejects.toThrow('大纲');
    const parts = [reply('{"title":"力学","rootText":"力学","branches":[{"id":"a","text":"应力"}]}'), reply('{"id":"a","branch":{"text":"","kids":[]}}')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    const { store: s2 } = memoryStore();
    await expect(generateMind(cfg, s2, input())).rejects.toThrow('没有返回内容');
  });

  it('逐枝生成按页码索引查回页码、附书页图（随请求发出，不换算/编造页码）', async () => {
    mocks.indexedBranchPages.mockResolvedValue({
      name: '电磁学.pdf',
      from: 3,
      to: 9,
      pages: [{ type: 'image', mediaType: 'image/jpeg', data: 'AAA' }],
    });
    const outline = { title: '电磁学', rootText: '电磁学', branches: [{ id: 'a', text: '静电场', band: 1, focus: '高斯定理' }] };
    const branch = { id: 'a', branch: { text: '静电场', kids: [] } };
    const parts = [outline, branch];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(parts.shift()) + '\n```' }, finish_reason: 'stop' }] })));
    vi.stubGlobal('fetch', fetchMock);
    const { store } = memoryStore({});
    const r = await generateMind(cfg, store, input({ scanBooks: [{ path: '书/电磁学.pdf', name: '电磁学.pdf', size: 123, key: '书/电磁学.pdf:123' }] }));

    expect(mocks.indexedBranchPages).toHaveBeenCalledTimes(1);
    expect(mocks.indexedBranchPages.mock.calls[0]![3]).toEqual({ name: '电磁学.pdf', size: 123 });
    expect(mocks.indexedBranchPages.mock.calls[0]![4]).toBe('静电场 高斯定理');

    const sent = JSON.parse(fetchMock.mock.calls[1]![1].body as string).messages[1].content;
    expect(Array.isArray(sent)).toBe(true);
    expect(sent[0]).toEqual({ type: 'text', text: expect.stringContaining('教材书页') });
    expect(sent[0].text).toContain('《电磁学.pdf》第 3–9 页');
    expect(sent[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } });
    // 大纲那一步不附图、不带 scanBooks（程序内部字段不进提示词）
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string).messages[0].content).not.toContain('scanBooks');
    expect(r.doc.root.kids[0]).toMatchObject({ id: 'a', text: '静电场' });
  });

  it('页码索引没命中 / 渲染失败：照旧走纯文字，不中断生成', async () => {
    mocks.indexedBranchPages.mockRejectedValue(new Error('渲染失败'));
    const outline = { title: '力学', rootText: '力学', branches: [{ id: 'a', text: '应力', band: 1, focus: '应力张量' }] };
    const branch = { id: 'a', branch: { text: '应力', kids: [] } };
    const parts = [outline, branch];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(parts.shift()) + '\n```' }, finish_reason: 'stop' }] })));
    vi.stubGlobal('fetch', fetchMock);
    const { store } = memoryStore({});
    const r = await generateMind(cfg, store, input({ scanBooks: [{ path: '书/电磁学.pdf', name: '电磁学.pdf', size: 123, key: 'k' }] }));
    const sent = JSON.parse(fetchMock.mock.calls[1]![1].body as string).messages[1].content;
    expect(typeof sent).toBe('string');
    expect(r.doc.root.kids[0]).toMatchObject({ id: 'a', text: '应力' });
  });
});

describe('更新已有导图（AI 对话 / 按资料更新）', () => {
  const prev = {
    version: 2 as const,
    title: '力学',
    root: {
      id: 'root',
      text: '力学',
      kids: [
        { id: 'a', text: '应力', f: ['E=mc^2'], src: '我的课本 p.3', band: 2, kids: [{ id: 'a1', text: '旧叶子', kids: [] }] },
        { id: 'b', text: '应变', kids: [] },
      ],
    },
    links: [
      { id: 'l1', from: 'a', to: 'b', label: '对照', reason: '', src: '' },
      { id: 'l2', from: 'a1', to: 'b', label: '我记的', reason: '', src: '' },
    ],
    view: { links: 'all' as const, fx: false, chips: true, layout: 'both' as const, level: 2 },
    seq: 50,
  };

  it('用户原有的公式与出处不算编造；我的连线与视图设置原样保留', () => {
    const raw = { title: '力学', root: { id: 'root', text: '力学', kids: [{ id: 'a', text: '应力', f: ['E = mc^2'], src: '我的课本 p.3', kids: [] }, { id: 'b', text: '应变', kids: [] }] } };
    const r = checkOutput(raw, input({ existingMap: prev }));
    expect(r.doc.root.kids[0]).toMatchObject({ f: ['E = mc^2'], src: '我的课本 p.3', band: 2 });
    expect(r.doc.links.map((l) => l.id)).toEqual(['l1']); // a1 被删，l2 跟着去掉
    expect(r.fixes.join()).toContain('1 条「我的连线」');
    expect(r.doc.view).toEqual(prev.view);
    expect(r.doc.seq).toBeGreaterThanOrEqual(50);
  });

  it('差异：只报新分支的根、删去的分支根、改了哪些字段、移动到哪', () => {
    const next = JSON.parse(JSON.stringify(prev));
    next.root.kids[0].text = '柯西应力';
    next.root.kids[0].kids = [];
    next.root.kids[1].kids.push({ id: 'c', text: '新分支', kids: [{ id: 'c1', text: '新叶子', kids: [] }] });
    next.root.kids.push({ id: 'a1', text: '旧叶子', kids: [] });
    const d = diffDocs(prev, next);
    expect(d.added.map((x) => x.node.id)).toEqual(['c']);
    expect(d.removed).toEqual([]);
    expect(d.changed).toEqual([expect.objectContaining({ fields: ['文字'] })]);
    expect(d.moved).toEqual([{ node: expect.objectContaining({ id: 'a1' }), from: '应力', to: '力学' }]);
    expect(diffSize(d)).toBe(3);
  });

  it('只是提问时只回答、不给修改', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"应力是单位面积上的内力。"}' }, finish_reason: 'stop' }] }))));
    const { store } = memoryStore();
    const r = await updateMind({ provider: 'openai-compatible', baseUrl: 'https://x/v1', model: 'm', apiKey: 'k' }, store, input({ existingMap: prev, userRequest: '应力是什么' }));
    expect(r).toEqual({ reply: '应力是单位面积上的内力。' });
    vi.unstubAllGlobals();
  });
});
