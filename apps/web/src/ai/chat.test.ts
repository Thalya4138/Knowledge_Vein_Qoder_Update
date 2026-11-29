import { afterEach, describe, expect, it, vi } from 'vitest';
import { chat, extractJsonWithRepair, ModelError } from './chat';

const cfg = { provider: 'openai-compatible' as const, baseUrl: 'https://x.test/v1', model: 'm', apiKey: 'k' };
const reply = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

describe('chat 续写', () => {
  it('被输出上限截断时接着写，并把已写部分作为 assistant 消息带回去', async () => {
    const bodies: { messages: { role: string; content: unknown }[] }[] = [];
    const parts = [reply('前半段，', 'length'), reply('后半段。')];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return parts.shift()!;
    }));
    const text = await chat(cfg, [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }]);
    expect(text).toBe('前半段，后半段。');
    const second = bodies[1]!.messages;
    expect(second.at(-2)).toEqual({ role: 'assistant', content: '前半段，' });
    expect(second.at(-1)!.role).toBe('user');
  });

  it('续写次数有上限，写不完就如实报错', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('又一段', 'length')));
    await expect(chat(cfg, [{ role: 'user', content: 'q' }])).rejects.toBeInstanceOf(ModelError);
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(4);
  });

  it('Anthropic 被截断时也续写（追加的是 user 消息，不是预填）', async () => {
    const bodies: { max_tokens: number; messages: { role: string; content: unknown }[] }[] = [];
    const ant = (text: string, stop: string) =>
      new Response(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: stop }), { status: 200 });
    const parts = [ant('上半，', 'max_tokens'), ant('下半。', 'end_turn')];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return parts.shift()!;
    }));
    const a = { provider: 'anthropic' as const, baseUrl: 'https://a.test/v1', model: 'claude-x', apiKey: 'k' };
    expect(await chat(a, [{ role: 'user', content: 'q' }])).toBe('上半，下半。');
    expect(bodies[0]!.max_tokens).toBe(64000);
    expect(bodies[1]!.messages.at(-2)).toEqual({ role: 'assistant', content: '上半，' });
    expect(bodies[1]!.messages.at(-1)!.role).toBe('user');
  });
});

describe('chat 输出上限', () => {
  const ask = [{ role: 'user' as const, content: 'q' }];
  const sentOf = () => (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map((c) => JSON.parse(String(c[1].body)));

  it('不传 onDelta 也走流式，上限按 OUTPUT_CEILING 放高', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('好')));
    expect(await chat({ ...cfg, model: 'm-stream' }, ask, undefined, 4096)).toBe('好');
    expect(sentOf()[0]).toMatchObject({ stream: true, max_tokens: 32768 });
  });

  it('服务嫌上限太高（400）：按它报的数字重试，并记住，下次直接用', async () => {
    const tooHigh = () => new Response('{"error":{"message":"Invalid max_tokens value, the valid range of max_tokens is [1, 8192]"}}', { status: 400 });
    const parts = [tooHigh(), reply('一'), reply('二')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    const m = { ...cfg, model: 'm-8k' };
    expect(await chat(m, ask, undefined, 4096)).toBe('一');
    expect(await chat(m, ask, undefined, 4096)).toBe('二');
    expect(sentOf().map((b) => b.max_tokens)).toEqual([32768, 8192, 8192]);
  });

  it('报错里找不到数字：退回调用方给的值', async () => {
    const parts = [new Response('max_tokens is too large', { status: 400 }), reply('好')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    expect(await chat({ ...cfg, model: 'm-nonum' }, ask, undefined, 4096)).toBe('好');
    expect(sentOf().map((b) => b.max_tokens)).toEqual([32768, 4096]);
  });

  it('与上限无关的 400 不重试', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad temperature', { status: 400 })));
    await expect(chat({ ...cfg, model: 'm-400' }, ask)).rejects.toBeInstanceOf(ModelError);
    expect(sentOf()).toHaveLength(1);
  });

  it('思考用光上限、一个字没写：不续写，放大上限重来', async () => {
    const parts = [reply('', 'length'), reply('正文')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    expect(await chat({ ...cfg, model: 'm-think' }, ask)).toBe('正文');
    const [a, b] = sentOf();
    expect([a.max_tokens, b.max_tokens]).toEqual([32768, 65536]);
    expect(b.messages.at(-1)).toEqual({ role: 'user', content: 'q' });
  });

  it('已到这个模型的上限仍只够思考：如实报错，不空转', async () => {
    const tooHigh = () => new Response('max_tokens must be <= 8192', { status: 400 });
    const parts = [tooHigh(), reply('', 'length')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    await expect(chat({ ...cfg, model: 'm-think-8k' }, ask)).rejects.toThrow('思考');
    expect(sentOf()).toHaveLength(2);
  });
});

describe('chat 思考控制（DeepSeek）', () => {
  const ask = [{ role: 'user' as const, content: 'q' }];
  const bodyOf = () => (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map((c) => JSON.parse(String(c[1].body)));

  it('DeepSeek 传 thinking off：请求带 thinking:{type:disabled}，关掉思考', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('好')));
    await chat({ ...cfg, model: 'deepseek-flash' }, ask, undefined, 4096, undefined, 'workspace.ask', { thinking: 'off' });
    expect(bodyOf()[0]).toMatchObject({ thinking: { type: 'disabled' } });
  });

  it('DeepSeek 传 thinking low：请求带 reasoning_effort:low，不夹带 thinking 开关', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('好')));
    await chat({ ...cfg, model: 'deepseek-flash' }, ask, undefined, 4096, undefined, 'workspace.ask', { thinking: 'low' });
    expect(bodyOf()[0]).toMatchObject({ reasoning_effort: 'low' });
    expect(bodyOf()[0].thinking).toBeUndefined();
  });

  it('非 DeepSeek 模型：不猜、不发思考字段', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('好')));
    await chat(cfg, ask, undefined, 4096, undefined, 'workspace.ask', { thinking: 'off' });
    const b = bodyOf()[0];
    expect(b.thinking).toBeUndefined();
    expect(b.reasoning_effort).toBeUndefined();
  });
});

describe('429 重试与日志', () => {
  afterEach(() => vi.restoreAllMocks());

  it('429 按 Retry-After 等一等重试，成功就正常返回', async () => {
    const busy = () => new Response('busy', { status: 429, headers: { 'retry-after': '0' } });
    const parts = [busy(), busy(), reply('好了')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    expect(await chat(cfg, [{ role: 'user', content: 'q' }])).toBe('好了');
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(3);
  });

  it('重试两次还 429：如实报错，不无限等', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 429, headers: { 'retry-after': '0' } })));
    await expect(chat(cfg, [{ role: 'user', content: 'q' }])).rejects.toThrow('429');
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(3);
  });

  it('日志记步骤、finish 与 usage，绝不出现 key 或 baseUrl', async () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const secret = { ...cfg, apiKey: 'sk-verysecret-key-123' };
    vi.stubGlobal('fetch', vi.fn(async () => reply('好')));
    await chat(secret, [{ role: 'user', content: 'q' }], undefined, 4096, undefined, 'workspace.ask');
    const lines = spy.mock.calls.map((c) => c.join(' ')).filter((l) => l.startsWith('[vein-ai]'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]).toContain('step=workspace.ask');
    expect(lines[0]).toContain('finish=stop');
    expect(lines[0]).toContain('model=openai-compatible|m');
    expect(lines.join()).not.toContain(secret.apiKey);
    expect(lines.join()).not.toContain(cfg.baseUrl);
  });
});

describe('extractJsonWithRepair · JSON 坏了自动修一次', () => {
  it('JSON 本来合法：直接返回，不发修复请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await extractJsonWithRepair(cfg, '{"a":1}')).toEqual({ a: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('JSON 坏了：带「只修语法」提示词把原文发给模型，修复成功用修复结果', async () => {
    const broken = '{"a": 1, "b": "换行\n未转义",}';
    const parts = [reply('{"a":1,"b":"修好的"}')];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.messages[0].content).toContain('只修复语法');
      expect(body.messages[1].content).toBe(broken);
      return parts.shift()!;
    }));
    expect(await extractJsonWithRepair(cfg, broken)).toEqual({ a: 1, b: '修好的' });
  });

  it('修复结果还是坏的：报更清楚的错', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('还是坏的')));
    await expect(extractJsonWithRepair(cfg, '{"a": 1,}')).rejects.toThrow('自动修复一次也没修好');
  });

  it('原文没有花括号：不修，直接抛原错', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(extractJsonWithRepair(cfg, '我不会输出 JSON')).rejects.toThrow('模型没有按要求返回 JSON');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('chat 不拼接（noContinue，JSON 步用）', () => {
  const ask = [{ role: 'user' as const, content: 'q' }];

  it('被截断：不续写、只发一次请求、报「不拼接续写」', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('写到一半的 JSON', 'length')));
    await expect(chat(cfg, ask, undefined, 8192, undefined, 'workspace.organize', { noContinue: true })).rejects.toThrow('不拼接续写');
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(1);
  });

  it('思考把额度吃光（一字未写）不算截断：放大上限重试', async () => {
    const parts = [reply('', 'length'), reply('', 'stop')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    await expect(chat(cfg, ask, undefined, 8192, undefined, 'workspace.organize', { noContinue: true })).rejects.toThrow('模型返回了空回答');
    expect((fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map((c) => JSON.parse(String(c[1].body)).max_tokens)).toEqual([32768, 65536]);
  });

  it('不传 noContinue：截断仍续写（既有行为不变）', async () => {
    const parts = [reply('前半，', 'length'), reply('后半。')];
    vi.stubGlobal('fetch', vi.fn(async () => parts.shift()!));
    expect(await chat(cfg, ask, undefined, 8192)).toBe('前半，后半。');
  });
});
