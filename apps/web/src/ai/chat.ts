import type { ModelConfig } from '../ui/prefs';
import { networkHint } from './providers';

/**
 * 模型调用适配层（R3 的最小切片，SYNC_AND_API.md §4）：浏览器直连用户自己的模型服务，
 * key 不写日志、不进 URL、不进工作区；它存在哪里由设置决定（ui/prefs.tsx，AGENTS.md §1 第 7 条）。
 * 一个 OpenAI 兼容实现覆盖 DeepSeek / 通义千问兼容模式 / Kimi / OpenAI；Anthropic 单独一支。
 */

/** 用户消息可以夹带图片（截图），给支持看图的模型；纯文本消息仍然只是字符串 */
export type ContentPart = { type: 'text'; text: string } | { type: 'image'; mediaType: string; data: string };

export interface ChatMessage {
  role: 'system' | 'user';
  content: string | ContentPart[];
}

const asText = (c: ChatMessage['content']) => (typeof c === 'string' ? c : c.map((p) => (p.type === 'text' ? p.text : '')).join('\n'));

/** 两家接口对图片的写法不同：OpenAI 兼容用 data URL，Anthropic 用 base64 source */
function wire(c: ChatMessage['content'], anthropic: boolean): unknown {
  if (typeof c === 'string') return c;
  return c.map((p) =>
    p.type === 'text'
      ? { type: 'text', text: p.text }
      : anthropic
        ? { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }
        : { type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } },
  );
}

export class ModelError extends Error {}

function explain(status: number, body: string, model = ''): string {
  // 模型名不对时各家回 400 或 404，正文里都会提到 model：直接说「换模型名」，不让人去查 key 和地址
  if ((status === 400 || status === 404) && /model/i.test(body) && /not[\s_-]*(exist|found|support)|does not exist|invalid|不存在|不支持/i.test(body))
    return `这家服务没有「${model}」这个模型（HTTP ${status}）。请在设置里点「测试连接」，从列出的模型里选一个。`;
  if (status === 401 || status === 403) return `模型服务拒绝了这个 key（HTTP ${status}）。请在设置里检查 key。`;
  if (status === 404) return `地址或模型名不对（HTTP 404）。请在设置里核对 Base URL 与模型名。`;
  if (status === 429) return `模型服务说太忙或额度用完了（HTTP 429），稍后再试。`;
  if (status === 400 && /image|vision|multimodal|图片|图像/i.test(body)) return '这个模型看不了图片（HTTP 400）。请去掉截图，或在设置里换一个支持看图的模型。';
  if (status === 400) return `模型服务不接受这次请求（HTTP 400）${body ? `：${body.slice(0, 160)}` : ''}`;
  return `模型服务出错（HTTP ${status}）${body ? `：${body.slice(0, 160)}` : ''}`;
}

/** 流式进度：到目前为止写出的正文（含续写前的部分），以及模型「思考」了多少字（思考型模型先想后写） */
export interface StreamProgress {
  text: string;
  thinking: number;
}

/** DeepSeek 的思考开关与强度（thinking + reasoning_effort）；各家参数名不同，别的供应商不猜、不发 */
const isDeepSeek = (m: ModelConfig) =>
  m.provider === 'openai-compatible' && (/deepseek/i.test(m.model) || /api\.deepseek\.com/i.test(m.baseUrl));

/** 快答场景压掉过度思考：off 关掉思考，low 把强度降到最低。只对 DeepSeek 生效。 */
function thinkingParams(m: ModelConfig, t?: 'off' | 'low'): Record<string, unknown> {
  if (!t || !isDeepSeek(m)) return {};
  return t === 'off' ? { thinking: { type: 'disabled' } } : { reasoning_effort: 'low' };
}

/**
 * 一律流式请求（服务不理会 stream 参数、照样回 JSON 时也能用）：输出上限可以放得很高而不怕请求超时，
 * 传了 onDelta 还能把进度显示给人看（长输出要几分钟）。
 *
 * maxTokens 是调用方对「这一步大概要写多长」的估计，只作下限：实际请求的上限取 OUTPUT_CEILING 与它的较大者，
 * 因为思考型模型（DeepSeek、通义的思考模式、Claude 新模型）的思考也计入 max_tokens，按正文长度给上限，
 * 正文常常还没写就被思考挤掉。上限只是天花板，没写出来的 token 不计费。
 * 某家服务嫌上限太高（HTTP 400）时，按它报的数字或调用方原值重试，并记住这个模型的上限。
 */
export async function chat(
  m: ModelConfig,
  messages: ChatMessage[],
  signal?: AbortSignal,
  maxTokens = 8192,
  onDelta?: (p: StreamProgress) => void,
  /** 这一步在业务里的名字（如 workspace.lesson.§2.1），只用于日志，方便定位是哪一步撞了上限或额度 */
  step?: string,
  /** JSON 步骤传 { noContinue: true }：输出被截断就报错，不拼接续写（模型续写常把 JSON 重写一遍，拼出两个 JSON 块） */
  opts?: { noContinue?: boolean; /** 快答场景压掉过度思考：off 关掉思考、low 降到最低强度；只对 DeepSeek 生效，别的供应商不猜不发 */ thinking?: 'off' | 'low' },
): Promise<string> {
  // 回答被输出上限截断时接着写：把已写的部分作为 assistant 消息带回去，再追加一条 user 消息让模型从断点续上。
  // 最后一条是 user 消息，不是「预填」，所以 Anthropic 新模型（不接受预填）也能这样续写。
  let text = '';
  let want = maxTokens;
  for (let round = 0; round <= MAX_CONTINUE; round += 1) {
    const before = text;
    const part = await once(m, messages, text, signal, want, maxTokens, opts?.thinking, (p) => onDelta?.({ text: before + p.text, thinking: p.thinking }));
    text += part.text;
    logCall(step, m, round, part, text);
    if (!part.cut) {
      if (!text.trim()) throw new ModelError('模型返回了空回答。');
      return text;
    }
    if (!part.text.trim()) {
      // 一个字正文都没写就到了上限：额度全被思考用掉了。续写没有意义（没有断点），只能把上限再放大重来。
      if (part.sent >= capOf(m)) {
        throw new ModelError(
          `模型把整个输出上限（${part.sent} token）都用在了思考上，没写出正文。可以在服务那边关掉或调低思考，换一个输出上限更高的模型，或把问题拆小一些再试。`,
        );
      }
      want = part.sent * 2;
      continue;
    }
    if (opts?.noContinue) {
      throw new ModelError(
        '模型输出到达单次上限被截断（finish_reason=length），这一步要的是完整 JSON，程序不拼接续写。请缩小这一轮的资料或要求后重试，或换输出上限更高的模型。',
      );
    }
  }
  throw new ModelError('模型的回答太长，续写几次后仍未写完。可以换一个输出上限更高的模型，或把问题拆小一些再试。');
}

/** 单次请求的统计：日志用，绝不含 key / baseUrl / 消息内容 */
interface PartStat {
  finish: string;
  usage?: { input?: number; output?: number };
  thinking: number;
  sent: number;
}

/** 每步一行日志：模型名、finish_reason、usage、思考字数。BYOK 场景定位「额度被思考吃光 / 撞上限 / 429」全靠它 */
function logCall(step: string | undefined, m: ModelConfig, round: number, part: PartStat, text: string): void {
  const u = part.usage ? ` in=${part.usage.input ?? '-'} out=${part.usage.output ?? '-'}` : ' usage=-';
  console.info(`[vein-ai] step=${step ?? '-'} model=${m.provider}|${m.model} round=${round} finish=${part.finish || '-'} max_tokens=${part.sent}${u} thinking=${part.thinking} chars=${text.length}`);
}

const MAX_CONTINUE = 3;
const CONTINUE = '继续。从上一条回答停下的地方接着写，第一个字紧接断点，不重复已经写过的内容，不加任何说明。';

/**
 * 默认请求的输出上限。Claude 现行模型单次最多 64K–128K；OpenAI 兼容的各家差别大（DeepSeek 非思考 8K、思考 64K，
 * 通义、Kimi 各有不同），取 32K，超了由服务报 400、再按它给的数字回退（见 learnedCap）。
 */
const OUTPUT_CEILING = { anthropic: 64000, 'openai-compatible': 32768 } as const;

/** 服务报过「上限太高」的模型，记住它真正接受的上限，本页面后续请求不再试错。 */
const learnedCap = new Map<string, number>();
const capKey = (m: ModelConfig) => `${m.provider}|${m.baseUrl.replace(/\/+$/, '')}|${m.model}`;
const capOf = (m: ModelConfig) => learnedCap.get(capKey(m)) ?? Number.POSITIVE_INFINITY;

/** 400 的正文在说输出上限（max_tokens）不对，而不是别的参数 */
const TOKEN_LIMIT = /max[_\s-]*(completion[_\s-]*|output[_\s-]*)?tokens|maximum[^.\n]{0,40}tokens|tokens?[^.\n]{0,20}(limit|range)|输出长度|最大.{0,6}token/i;

/** 从报错正文里找服务接受的上限：小于这次请求值的最大整数；找不到返回 null */
function limitFrom(body: string, sent: number): number | null {
  const nums = (body.match(/\d{3,7}/g) ?? []).map(Number).filter((n) => n >= 256 && n < sent);
  return nums.length ? Math.max(...nums) : null;
}

async function once(
  m: ModelConfig,
  messages: ChatMessage[],
  soFar: string,
  signal: AbortSignal | undefined,
  want: number,
  fallback: number,
  thinking: 'off' | 'low' | undefined,
  onPart: (p: StreamProgress) => void,
): Promise<PartStat & { text: string; cut: boolean; sent: number }> {
  const base = m.baseUrl.replace(/\/+$/, '');
  const anthropic = m.provider === 'anthropic';
  const system = messages.filter((x) => x.role === 'system').map((x) => asText(x.content)).join('\n\n');
  const user: { role: 'user' | 'assistant'; content: unknown }[] = messages
    .filter((x) => x.role === 'user')
    .map((x) => ({ role: 'user' as const, content: wire(x.content, anthropic) }));
  if (soFar) user.push({ role: 'assistant', content: soFar }, { role: 'user', content: CONTINUE });
  const url = anthropic ? `${base}/messages` : `${base}/chat/completions`;
  const headers: Record<string, string> = anthropic
    ? {
        'content-type': 'application/json',
        'x-api-key': m.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      }
    : { 'content-type': 'application/json', authorization: `Bearer ${m.apiKey}` };
  const payload = (maxTokens: number) =>
    JSON.stringify({
      ...(anthropic
        ? { model: m.model, max_tokens: maxTokens, system, messages: user }
        : { model: m.model, temperature: 0.2, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, ...user] }),
      ...(anthropic ? {} : thinkingParams(m, thinking)),
      stream: true,
    });

  // 先试较高的上限；服务说太高，就试它报的数字，再不行退回调用方原来给的值
  let sent = Math.min(Math.max(want, OUTPUT_CEILING[m.provider]), capOf(m));
  let res: Response;
  let retries429 = 0;
  for (;;) {
    try {
      res = await fetch(url, { method: 'POST', headers, body: payload(sent), signal });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ModelError('浏览器连不上这个模型服务。' + networkHint(m.baseUrl));
    }
    // 429 多半是限流或额度：按服务给的 Retry-After 等几秒再试，试满两次还不行就如实报错
    if (res.status === 429 && retries429 < MAX_429) {
      retries429 += 1;
      const wait = retryAfter(res);
      console.info(`[vein-ai] model=${m.provider}|${m.model} 429 第 ${retries429} 次重试，等 ${wait}s（Retry-After=${res.headers.get('retry-after') ?? '-'}）`);
      await sleep(wait * 1000, signal);
      continue;
    }
    if (res.ok) break;
    const body = await res.text().catch(() => '');
    const next = res.status === 400 && TOKEN_LIMIT.test(body) && sent > fallback ? Math.max(limitFrom(body, sent) ?? fallback, fallback) : null;
    if (next == null || next >= sent) throw new ModelError(explain(res.status, body, m.model));
    learnedCap.set(capKey(m), next);
    console.info(`[vein-ai] model=${m.provider}|${m.model} 上限 ${sent} 被拒，记下 ${next} 重试`);
    sent = next;
  }
  // 有的服务不理会 stream 参数、照样一次返回 JSON：按响应类型分流，而不是按请求时的意图
  if (res.body && (res.headers.get('content-type') ?? '').includes('event-stream')) {
    const part = await readStream(res.body, anthropic, onPart);
    return { ...part, sent };
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string }; finish_reason?: string }[];
    content?: { type: string; text?: string }[];
    stop_reason?: string;
    usage?: { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number };
  };
  const text = anthropic
    ? (data.content ?? []).map((c) => c.text ?? '').join('')
    : data.choices?.[0]?.message?.content ?? '';
  if (anthropic && data.stop_reason === 'refusal') throw new ModelError('模型出于安全策略拒绝回答这次请求。换个问法，或换一个模型再试。');
  const cut = anthropic ? data.stop_reason === 'max_tokens' : data.choices?.[0]?.finish_reason === 'length';
  const finish = anthropic ? data.stop_reason ?? '' : data.choices?.[0]?.finish_reason ?? '';
  const usage = data.usage
    ? { input: data.usage.prompt_tokens ?? data.usage.input_tokens, output: data.usage.completion_tokens ?? data.usage.output_tokens }
    : undefined;
  return { text, cut, finish, usage, thinking: 0, sent };
}

const MAX_429 = 2;

/** Retry-After 可能是秒数或 HTTP 日期；不认识就等 2s，最长等 30s（不让界面卡死） */
function retryAfter(res: Response, def = 2, cap = 30): number {
  const v = res.headers.get('retry-after')?.trim();
  if (!v) return def;
  if (/^\d+$/.test(v)) return Math.min(Math.max(Number(v), 0), cap);
  const t = Date.parse(v);
  if (!Number.isNaN(t)) return Math.min(Math.max((t - Date.now()) / 1000, 0), cap);
  return def;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    const abort = () => {
      clearTimeout(t);
      done();
    };
    function done() {
      signal?.removeEventListener('abort', abort);
      resolve();
    }
    signal?.addEventListener('abort', abort);
  });
}

/**
 * 读 SSE 流。两家格式：
 * - OpenAI 兼容：`data: {choices:[{delta:{content, reasoning_content}, finish_reason}]}`，以 `data: [DONE]` 结束；
 *   思考型模型（DeepSeek、通义的思考模式等）先在 reasoning_content 里想，再在 content 里写。
 *   usage 在最后一个 chunk（服务开了 usage 统计时才有）。
 * - Anthropic：`content_block_delta` 带 text_delta / thinking_delta；`message_delta` 带 stop_reason 与 usage。
 */
export async function readStream(
  stream: ReadableStream<Uint8Array>,
  anthropic: boolean,
  onPart: (p: StreamProgress) => void,
): Promise<{ text: string; cut: boolean; finish: string; usage?: { input?: number; output?: number }; thinking: number }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let text = '';
  let thinking = 0;
  let cut = false;
  let refusal = false;
  let finish = '';
  let usage: { input?: number; output?: number } | undefined;
  const take = (data: string) => {
    if (!data || data === '[DONE]') return;
    let j: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    if (j.error) throw new ModelError(`模型服务出错：${String(j.error.message ?? j.error).slice(0, 160)}`);
    if (anthropic) {
      if (j.type === 'content_block_delta') {
        if (j.delta?.type === 'text_delta') text += j.delta.text ?? '';
        else if (j.delta?.type === 'thinking_delta') thinking += String(j.delta.thinking ?? '').length;
      } else if (j.type === 'message_delta') {
        if (j.delta?.stop_reason === 'max_tokens') cut = true;
        if (j.delta?.stop_reason === 'refusal') refusal = true;
        if (typeof j.delta?.stop_reason === 'string') finish = j.delta.stop_reason;
        if (j.usage) usage = { input: j.usage.input_tokens, output: j.usage.output_tokens };
      }
    } else {
      const c = j.choices?.[0];
      if (typeof c?.delta?.content === 'string') text += c.delta.content;
      const r = c?.delta?.reasoning_content ?? c?.delta?.reasoning;
      if (typeof r === 'string') thinking += r.length;
      if (c?.finish_reason === 'length') cut = true;
      if (typeof c?.finish_reason === 'string') finish = c.finish_reason;
      if (j.usage) usage = { input: j.usage.prompt_tokens, output: j.usage.completion_tokens };
    }
    onPart({ text, thinking });
  };
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (e) {
      // 浏览器省电冻结/丢弃标签页会把已建立的连接在中途断掉：reader.read() 抛 TypeError。
      // 转成能看懂的话；fetch 阶段（请求根本没发出去）已在 once() 里转过，这里只覆盖「发出去、半途断」。
      if ((e as Error).name === 'AbortError') throw e;
      throw new ModelError('模型服务在回答中途断开了连接（切到别的标签页或系统省电时可能发生）。请回到页面重新问一次。');
    }
    if (chunk.done) break;
    buf += decoder.decode(chunk.value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) take(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith('data:')) take(buf.trim().slice(5).trim());
  if (refusal) throw new ModelError('模型出于安全策略拒绝回答这次请求。换个问法，或换一个模型再试。');
  return { text, cut, finish, usage, thinking };
}

/** 从模型回答里取出 JSON 对象：容忍 ```json 围栏与前后多余的话。 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ModelError('模型没有按要求返回 JSON。');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new ModelError('模型返回的 JSON 不完整或格式有误。');
  }
}

/** 修 JSON 的提示词：只修语法，不改字段值，不编内容（缺失留空） */
const REPAIR_JSON_PROMPT =
  '下面这段文本本该是合法 JSON，但解析失败。把它修复成合法 JSON：只修复语法问题（补全括号、修复转义、删掉 JSON 前后多余的说明文字），不要改动任何字段的值，也不要补充原文里没有的内容；确实缺失的字段留空数组 [] 或 null。只输出修复后的 JSON，不要任何别的话。';

/** extractJson 失败且原文含花括号时，让模型把原文修成合法 JSON 再试一次；修不好就报清楚。 */
export async function extractJsonWithRepair(
  m: ModelConfig,
  raw: string,
  signal?: AbortSignal,
  onDelta?: (p: StreamProgress) => void,
  step?: string,
): Promise<unknown> {
  try {
    return extractJson(raw);
  } catch (first) {
    // 一个字都没有或根本没有 { }：模型没输出 JSON，修不出来，不浪费一次调用
    if (!raw.includes('{') || !raw.includes('}')) throw first;
    const fixed = await chat(m, [{ role: 'system', content: REPAIR_JSON_PROMPT }, { role: 'user', content: raw }], signal, 8192, onDelta, `${step ?? 'json'}.repair`);
    try {
      return extractJson(fixed);
    } catch {
      throw new ModelError('模型返回的 JSON 不完整或格式有误，自动修复一次也没修好。请重试一次，或把资料与要求减少一些再试。');
    }
  }
}
