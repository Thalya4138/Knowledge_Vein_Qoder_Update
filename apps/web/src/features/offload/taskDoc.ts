import { ALLOWED_ORIGINS, CAPS } from '../lab/toolCaps';

/**
 * 任务包里的 TASK.md：外挂 agent 读到的唯一说明。纯函数，便于测试与逐字审阅。
 * 写法要点：agent 不认识知脉，所以要讲清「你在哪、能动什么、交什么、怎么报进度、怎么断点续做」；
 * 质量规范不在这里重写，指向同目录 prompt.md（站内生成同类内容用的同一份）。
 */

export type JobKind = 'lesson' | 'viz' | 'free';

export interface OutlineNote {
  title: string;
  file: string;
  sections: string[];
}

export interface LessonSpec {
  kind: 'lesson';
  course: string;
  /** 空 = 让 agent 自己拟目录 */
  notes: OutlineNote[];
  materials: string[];
  instruction: string;
}

export interface VizSpec {
  kind: 'viz';
  question: string;
  /** 指定的浏览器工具；null = 让 agent 自选 */
  tool: string | null;
  materials: string[];
  instruction: string;
}

export interface FreeSpec {
  kind: 'free';
  goal: string;
  materials: string[];
}

export type JobSpec = LessonSpec | VizSpec | FreeSpec;

/** 外挂可视化只收浏览器工具：页面要在实验室的沙箱里跑，嵌入（PhET）与本地工具不走这条路 */
export const BROWSER_TOOLS = CAPS.filter((c) => c.tier === 'browser');

export function jobTitle(spec: JobSpec): string {
  if (spec.kind === 'lesson') return spec.notes.length === 1 ? spec.notes[0]!.title : `${spec.course} 讲义${spec.notes.length ? `（${spec.notes.length} 讲）` : ''}`;
  if (spec.kind === 'viz') return spec.question.slice(0, 40);
  return spec.goal.split('\n')[0]!.slice(0, 40);
}

/** 文件名里不能有的字符换成「-」；保留中文 */
export function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|#\n\r\t]+/g, '-').replace(/^\.+/, '').trim().slice(0, 60) || '未命名';
}

/**
 * 「讲义题名：小节1，小节2」一行一讲 → 目录。冒号后为空 = 这一讲只有一节（同题名）。
 * 空行跳过；全空返回 []（交给 agent 自己拟）。
 */
export function parseOutline(text: string): OutlineNote[] {
  const out: OutlineNote[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(.+?)[:：](.*)$/.exec(line);
    const title = (m ? m[1]! : line).trim();
    if (!title) continue;
    const sections = m ? m[2]!.split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean) : [];
    out.push({ title, file: `notes/${safeName(title)}.md`, sections: sections.length ? sections : [title] });
  }
  return out;
}

export function outlineText(notes: { title: string; sections: string[] }[]): string {
  return notes.map((n) => `${n.title}：${n.sections.join('，')}`).join('\n');
}

const list = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');

function materialsBlock(materials: string[]): string {
  return materials.length
    ? `用户指定的资料（路径相对文件夹根目录）：\n${list(materials.map((m) => `\`${m}\``))}\n\n需要时也可以读文件夹里的其他文件。PDF、图片你能读就读；读不了的如实写进 REPORT.md，不要猜内容。`
    : '用户没有指定资料：先在文件夹里自己找相关的讲义、笔记、PDF，把用到了哪些写进 REPORT.md。';
}

function commonRules(id: string): string {
  const dir = `.vein/jobs/${id}`;
  return `## 规则（每条都要遵守）

1. **只在 \`${dir}/\` 里写文件。** 产物一律写进 \`${dir}/out/\`，路径见下文「产物」。文件夹里的其他文件只读：不改、不删、不移动。用户在知脉里点「全部接受」后，知脉会把 \`out/\` 里的文件搬进工作区。
2. **先读规范。** 写作与质量规范在同目录的 \`prompt.md\`，是知脉站内生成同类内容用的同一份，先通读再动手。其中「返回 JSON」「只写一节」「输出一个代码块」这类输出格式，是站内逐次调用模型用的，对你不适用；交付格式以本文件「产物」一节为准，其余规范全部照做。
3. **报进度。** 进度写进 \`${dir}/status.json\`，每完成一步就整个覆盖写一次，格式：
   \`\`\`json
   {"state": "running", "steps": [{"title": "拟目录", "done": true}, {"title": "写第 1 讲", "done": false}], "note": "一句话说明现在在做什么", "updatedAt": "2026-01-01T12:00:00+08:00"}
   \`\`\`
   \`state\` 只取 \`running\` / \`done\` / \`failed\`。\`updatedAt\` 用当前系统时间（在终端里取），取不到就写空字符串，不要估计。开工第一件事：把要做的步骤列进 \`steps\`，写入 \`state: "running"\`。知脉的界面每隔几秒读一次这个文件。
4. **断点续做。** 开工前先读 \`status.json\` 和 \`out/\`：已经标 \`done\` 的步骤、已经写好的文件不重做，从第一个没做完的步骤接着做。本文件末尾若有「返工」一节，按它修改已有产物。
5. **不编造。** 没有出处的断言按 \`prompt.md\` 的规定标注；不编页码、不编链接、不编实验数据。
6. **收尾。** 全部做完后，在 \`${dir}/out/REPORT.md\` 写交付说明：做了什么、用了哪些资料、哪里没把握、还缺什么。然后把 \`status.json\` 写成 \`state: "done"\`。做不下去时写 \`state: "failed"\`，在 \`note\` 里说清原因。
7. 不启动开发服务器，不装全局依赖。临时脚本放 \`${dir}/tmp/\`（不会被搬进工作区）。`;
}

function lessonBody(spec: LessonSpec, spanIds: string[]): string {
  const outline = spec.notes.length
    ? `讲义目录（每讲一个文件，节按顺序写）：\n\n${spec.notes.map((n, i) => `${i + 1}. **${n.title}** → \`out/${n.file}\`\n${n.sections.map((s) => `   - ${s}`).join('\n')}`).join('\n')}`
    : '用户没有给目录。先根据资料拟定目录：每讲一个题名加小节列表，写进 `out/PLAN.md`，然后直接按它写，不用等确认。每讲一个文件，放 `out/notes/<讲义题名>.md`。';
  const res = spanIds.length
    ? `资源卡 \`> [!res]\` 后面紧跟 span id，只能用 \`resources/manifest.json\` 里已有的：${spanIds.slice(0, 40).map((x) => `\`${x}\``).join('、')}${spanIds.length > 40 ? ' 等（完整列表见该文件）' : ''}。不要新增 span，不要改 manifest。`
    : '工作区里还没有可引用的资源片段（`resources/manifest.json` 不存在或没有 spans）：不写资源卡 `> [!res]`，引用资料时在正文里写明书名与页码，无来源的断言按 prompt.md 标注。';
  return `## 任务：写教材体讲义

课程：${spec.course}

${outline}

${materialsBlock(spec.materials)}
${spec.instruction.trim() ? `\n用户的补充要求：\n\n> ${spec.instruction.trim().split('\n').join('\n> ')}\n` : ''}
## 产物

- 每讲一个 Markdown 文件。文件以「# 讲义题名」开头，每节以「## 节标题」开头，正文里不再出现别的一级标题，不写 frontmatter。
- 每节必须有四个栏目：\`> [!problem]\` 问题探讨、\`> [!focus]\` 本节聚焦、\`> [!training]\` 思维训练、\`> [!exercise]\` 练习与应用（写法、位置、答案折叠见 prompt.md）。
- ${res}
- 工作区里如果已经有同路径的讲义，把它当旧稿修订：目录没覆盖到的旧节原样保留，旧稿里对的内容不要无故改写。
- **写完一节就落盘一次、更新一次 status.json。** 长讲义不要攒到最后一次写，中途断了才能接着做。

## 交付前自检

- 逐节核对：四个栏目齐全；资源卡的 id 都在清单里；全文件只有开头一个一级标题；没有 frontmatter。知脉收货时会用程序再查一遍这几条。
- 拿 prompt.md 里列出的机器口吻清单把语言过一遍：讲义是连续的教学叙述，不是提纲。`;
}

function vizBody(spec: VizSpec): string {
  const tools = BROWSER_TOOLS.filter((c) => !spec.tool || c.name === spec.tool);
  const toolLines = tools
    .map((c) => `- **${c.name}**${c.libs?.length ? `：${c.libs.map((l) => `\`${l}\``).join('、')}` : '：不加载任何库'}${c.hint ? `\n  用法：${c.hint}` : ''}`)
    .join('\n');
  return `## 任务：做一张可交互的可视化页面

读者想看懂的：**${spec.question}**

${spec.tool ? `工具：用户指定 **${spec.tool}**。` : '工具：你来选，只能从下面这些能在浏览器里直接运行的工具里选一个。'}

${toolLines}

${materialsBlock(spec.materials)}
${spec.instruction.trim() ? `\n用户的补充要求：\n\n> ${spec.instruction.trim().split('\n').join('\n> ')}\n` : ''}
## 产物

1. \`out/viz/page.html\`：一张完整的单文件 HTML 页面（含 \`<!doctype html>\`、\`<head>\`、\`<body>\`），讲解文字与公式写在页面里。
2. \`out/viz/plan.json\`：这张页面的说明，字段如下（知脉在实验室的讲解栏里显示它）：
   \`\`\`json
   {"title": "不超过 20 字的标题", "tool": "所用工具名，与上面列表里的写法一致", "whyTool": "为什么用它",
    "see": "读者会看见什么（必填）",
    "controls": [{"name": "控件名", "effect": "拖动它会看到什么变化"}],
    "steps": [{"title": "第一步看什么", "what": "说明"}],
    "facts": [{"claim": "页面里用到的事实或数据", "source": "出处；没有就写「无来源，待核对」"}],
    "caveat": "这张图的简化与局限", "explain": ["讲解段落 1", "讲解段落 2"]}
   \`\`\`

## 页面契约（知脉在沙箱里运行这张页面，违反任何一条都跑不起来）

- **你交付的是完整页面。** prompt.md 第 3 节开头「壳已经负责……」与第 4 节「核心代码契约」描述的是站内流程（程序组装页面、模型只写画图核心），对你不适用：没有外壳，也没有 \`vein.*\` 全局对象。布局、明暗配色、控件、讲解栏、标题都由你写。prompt.md 第 2 节、第 3 节的 1–8 条原则、第 6 节自检照做。
- 脚本、样式、字体只能从这些来源加载：${ALLOWED_ORIGINS.map((o) => `\`${o}\``).join('、')}。所选工具的库按上面列出的地址原样加载。数据写在页面里，不向任何地方发请求。
- 不用 \`localStorage\`、\`sessionStorage\`、\`document.cookie\`，不用 \`alert\` / \`confirm\` / \`prompt\`。
- 画完后调用 \`window.veinReady()\`。沙箱会提供这个函数；本地自测时在脚本开头加一行兜底：\`window.veinReady = window.veinReady || function () {};\`
- 页面不超过 160 KB。控件最多 4 个，拖动时要实时更新画面。

## 交付前自检

- 用浏览器打开 \`page.html\`（有无头浏览器就用它跑一遍）：控制台没有报错，画面上有图，控件能用。
- 讲解文字里的每个事实都在 \`plan.json\` 的 \`facts\` 里有对应条目。`;
}

function freeBody(spec: FreeSpec): string {
  return `## 任务

${spec.goal.trim()}

${materialsBlock(spec.materials)}

## 产物

产物写进 \`out/\`，路径就是它将来在工作区里的位置：例如 \`out/notes/某讲.md\` 接受后会变成 \`notes/某讲.md\`。讲义类 Markdown 按 prompt.md 的写法写。`;
}

export function taskDoc(id: string, spec: JobSpec, ctx: { workspace: string; spanIds: string[]; createdAt: string }): string {
  const body = spec.kind === 'lesson' ? lessonBody(spec, ctx.spanIds) : spec.kind === 'viz' ? vizBody(spec) : freeBody(spec);
  return `# 知脉外挂任务 ${id}

这份文件是「知脉」学习工作台发出的任务说明。你在用户的学习资料文件夹「${ctx.workspace}」里工作，当前目录就是这个文件夹的根目录。用户在知脉的界面上等你交付；你写的东西会先经知脉的程序检查，再由用户决定是否接受。

发出时间：${ctx.createdAt}

本任务的目录是 \`.vein/jobs/${id}/\`：下文所有 \`out/…\`、\`tmp/…\` 路径都在这个目录之下，不是文件夹根目录。

${body}

${commonRules(id)}
`;
}

/** 返工：追加到 TASK.md 末尾，agent 按规则 4 读到 */
export function reworkSection(round: number, note: string, issues: string[]): string {
  return `
## 返工（第 ${round} 轮）

用户看过上一轮的产物，要求修改。在已有产物上改，不要从头重写；改完照常更新 status.json 和 REPORT.md。

${note.trim() ? `用户的意见：\n\n> ${note.trim().split('\n').join('\n> ')}\n` : ''}${issues.length ? `\n知脉程序检查发现的问题：\n\n${list(issues)}\n` : ''}`;
}
