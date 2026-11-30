import { STAGE_CLOSING, STAGE_CLOSING_CROSS, STAGE_OUTLINE, STAGE_OUTLINE_META, STAGE_SINGLE } from '../connection/exploreAi';
import { MODES, type ModeId } from '../connection/explore';
import { CONTRACT as MIND_CONTRACT } from '../atlas/mindGen';
import { libsFor, PLAN_FORMAT } from '../lab/generate';
import { capOf, CAPS } from '../lab/toolCaps';

/**
 * 任务包里的 TASK.md：外挂 agent 读到的唯一说明。纯函数，便于测试与逐字审阅。
 * 写法要点：agent 不认识知脉，所以要讲清「你在哪、能动什么、交什么、怎么报进度、怎么断点续做」；
 * 质量规范不在这里重写，指向同目录 prompt.md（站内生成同类内容用的同一份）。
 * 交付格式尽量与站内一致：可视化只交画图核心 + 计划，由站内模板壳组装（外观统一）；
 * 关联探索交讲义体 Markdown + vein-graph 图块；导图交 { title, root }。
 */

export type JobKind = 'lesson' | 'free' | 'viz' | 'explore' | 'mind';
export type Board = 'workspace' | 'lab' | 'connection' | 'atlas';

/** 每个板块能发的任务：入口放在哪个板块，任务类型就由它决定 */
export const BOARD_KINDS: Record<Board, JobKind[]> = {
  workspace: ['lesson', 'free'],
  lab: ['viz'],
  connection: ['explore'],
  atlas: ['mind'],
};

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

export interface FreeSpec {
  kind: 'free';
  goal: string;
  materials: string[];
}

export interface VizSpec {
  kind: 'viz';
  question: string;
  /** 指定的浏览器工具；null = 让 agent 自选 */
  tool: string | null;
  materials: string[];
  instruction: string;
}

export interface ExploreSpec {
  kind: 'explore';
  mode: ModeId;
  ask: string;
  materials: string[];
  instruction: string;
}

export interface MindSpec {
  kind: 'mind';
  /** 用户对这张导图的要求；空 = 按工作区讲义生成整张导图 */
  request: string;
  materials: string[];
}

export type JobSpec = LessonSpec | FreeSpec | VizSpec | ExploreSpec | MindSpec;

/** 外挂可视化只收浏览器工具：画图核心要套站内模板壳，在实验室沙箱里跑 */
export const BROWSER_TOOLS = CAPS.filter((c) => c.tier === 'browser');

export const MIND_OUT = 'maps/mind.json';
export const EXPLORE_OUT = 'explore/answer.md';
export const VIZ_CORE = 'viz/core.js';
export const VIZ_PLAN = 'viz/plan.json';

export function modeLabel(mode: ModeId): string {
  return MODES.find((m) => m.id === mode)?.label ?? mode;
}

export function jobTitle(spec: JobSpec): string {
  switch (spec.kind) {
    case 'lesson':
      return spec.notes.length === 1 ? spec.notes[0]!.title : `${spec.course} 讲义${spec.notes.length ? `（${spec.notes.length} 讲）` : ''}`;
    case 'viz':
      return spec.question.slice(0, 40);
    case 'explore':
      return `${modeLabel(spec.mode)}：${spec.ask.slice(0, 32)}`;
    case 'mind':
      return spec.request.trim() ? `导图：${spec.request.trim().slice(0, 32)}` : '导图：按工作区讲义生成';
    default:
      return spec.goal.split('\n')[0]!.slice(0, 40);
  }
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
const quote = (s: string) => `> ${s.trim().split('\n').join('\n> ')}`;
const extra = (instruction: string) => (instruction.trim() ? `\n用户的补充要求：\n\n${quote(instruction)}\n` : '');

function materialsBlock(materials: string[]): string {
  return materials.length
    ? `用户指定的资料（路径相对文件夹根目录）：\n${list(materials.map((m) => `\`${m}\``))}\n\n需要时也可以读文件夹里的其他文件。PDF、图片你能读就读；读不了的如实写进 REPORT.md，不要猜内容。`
    : '用户没有指定资料：先在文件夹里自己找相关的讲义、笔记、PDF，把用到了哪些写进 REPORT.md。';
}

/** 关联探索与导图共用：出处与节点 id 怎么写，知脉会逐条核对 */
const ANCHORS = `出处（anchor）只能用这两种写法，知脉收货时逐条核对，对不上的会被删掉：
- 讲义里的一段：\`路径#标题\`，标题按 Markdown 里那一行原样照抄（不带 #），例如 \`notes/2.1-列空间中的最近点.md#法方程\`；文件开头、第一个标题之前的段落直接写路径。
- PDF 的一页：\`路径#page=页码\`（PDF 的物理页码），例如 \`books/教材.pdf#page=37\`。
- 公开出版物也可以写书名章节（《书名》第 N 章）或网址。`;

function commonRules(id: string): string {
  const dir = `.vein/jobs/${id}`;
  return `## 规则（每条都要遵守）

1. **只在 \`${dir}/\` 里写文件。** 产物一律写进 \`${dir}/out/\`，路径见上文「产物」。文件夹里的其他文件只读：不改、不删、不移动。用户在知脉里点「全部接受」后，知脉会把产物收进工作区。
2. **先读规范。** 写作与质量规范在同目录的 \`prompt.md\`，是知脉站内生成同类内容用的同一份，先通读再动手。其中「只输出 JSON」「只写一节」「只输出一个代码块」这类说法，是站内逐次调用模型时的输出格式，对你不适用：交付格式以本文件「产物」一节为准，其余规范全部照做。
3. **报进度。** 进度写进 \`${dir}/status.json\`，每完成一步就整个覆盖写一次，格式：
   \`\`\`json
   {"state": "running", "steps": [{"title": "读资料", "done": true}, {"title": "写第 1 讲", "done": false}], "note": "一句话说明现在在做什么", "updatedAt": "2026-01-01T12:00:00+08:00"}
   \`\`\`
   \`state\` 只取 \`running\` / \`done\` / \`failed\`。\`updatedAt\` 用当前系统时间（在终端里取），取不到就写空字符串，不要估计。开工第一件事：把要做的步骤列进 \`steps\`，写入 \`state: "running"\`。知脉的界面每隔几秒读一次这个文件。
4. **断点续做。** 开工前先读 \`status.json\` 和 \`out/\`：已经标 \`done\` 的步骤、已经写好的文件不重做，从第一个没做完的步骤接着做。本文件末尾若有「返工」一节，按它修改已有产物。
5. **不编造。** 没有出处的断言按 \`prompt.md\` 的规定标注；不编页码、不编链接、不编实验数据。
6. **收尾。** 全部做完后，在 \`${dir}/out/REPORT.md\` 写交付说明：做了什么、用了哪些资料、哪里没把握、还缺什么。然后把 \`status.json\` 写成 \`state: "done"\`。做不下去时写 \`state: "failed"\`，在 \`note\` 里说清原因。
7. 不启动开发服务器，不装全局依赖。临时脚本放 \`${dir}/tmp/\`（不会被收进工作区）。`;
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
${extra(spec.instruction)}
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

function freeBody(spec: FreeSpec): string {
  return `## 任务

${spec.goal.trim()}

${materialsBlock(spec.materials)}

## 产物

产物写进 \`out/\`，路径就是它将来在工作区里的位置：例如 \`out/notes/某讲.md\` 接受后会变成 \`notes/某讲.md\`。讲义类 Markdown 按 prompt.md 的写法写。`;
}

function vizBody(id: string, spec: VizSpec): string {
  const cap = spec.tool ? capOf(spec.tool) : null;
  const tools = cap
    ? `工具：用户指定 **${cap.name}**。\n\n${libsFor(cap)}`
    : `工具：你来选，只能从下面这些能在浏览器里直接运行的工具里选一个，plan.json 的 tool 原样照抄名字。\n\n${BROWSER_TOOLS.map((c) => `### ${c.name}\n${libsFor(c)}`).join('\n')}`;
  return `## 任务：做一张可交互的可视化

读者想看懂的：**${spec.question}**

${tools}

${materialsBlock(spec.materials)}
${extra(spec.instruction)}
## 产物（与站内生成的格式完全一致）

页面由知脉的模板壳组装：布局、明暗主题、滑块、步骤按钮、阐释栏、标题、公式库都由壳负责，外观与站内生成的可视化统一。你只交两个文件：

1. \`out/${VIZ_PLAN}\`：计划。格式就是站内计划这一步的格式——

${PLAN_FORMAT.replace(/^## [^\n]*\n/, '').replace('只输出一个 JSON 对象，不要别的文字：', '一个 JSON 对象：')}

2. \`out/${VIZ_CORE}\`：画图核心，一段 JavaScript（不写 HTML、不写 CSS、不自建控件）。契约就是 prompt.md 第 4 节：调 \`vein.onDraw((params, step) => { … })\` 注册重画函数，往 \`vein.stage\` 里画；\`params\` 的键就是 plan.json 里控件的 \`key\`。prompt.md 第 2、3、6 节照做。

## 自测

知脉的界面开着时，每当 \`out/${VIZ_PLAN}\` 和 \`out/${VIZ_CORE}\` 都在，几秒内会把壳和你的代码组装成 \`.vein/jobs/${id}/preview.html\`。用浏览器打开它（有无头浏览器就用它跑一遍）：控制台没有报错、画面上有图、拖滑块画面跟着变。没有 preview.html 时说明界面没开，照常交付即可，知脉收货时会在沙箱里实跑。`;
}

function exploreBody(spec: ExploreSpec): string {
  const stages =
    spec.mode === 'fragments'
      ? STAGE_SINGLE
      : `站内把这种模式分三步调用模型：先写开头与目录，再逐节写，最后收尾。你一次做完，结构照这三步来：每一节都要真写透，不是提纲。\n\n${spec.mode === 'meta' ? STAGE_OUTLINE_META : STAGE_OUTLINE}\n\n${spec.mode === 'meta' ? STAGE_CLOSING : STAGE_CLOSING_CROSS}`;
  return `## 任务：关联探索 · ${modeLabel(spec.mode)}

读者的问题：

${quote(spec.ask)}

${materialsBlock(spec.materials)}
${extra(spec.instruction)}
工作区的知识节点在文件夹根目录的 \`graph.json\`（\`nodes\` 里的 \`id\` 与 \`title\`；\`relations\` 是读者已收进图谱的关系）。关联图里的节点能对上工作区节点时，\`id\` 用它原有的 id。

${ANCHORS}

## 写法（站内这一模式的阶段要求，照做）

${stages}

## 产物

\`out/${EXPLORE_OUT}\`：一篇完整的 Markdown，以一级标题开头。关联图写在 \`\`\`vein-graph 图块里（格式见 prompt.md），可以每节一个，也可以文末一个，知脉会合并。

## 交付前自检

- 每条线都有 prompt.md 要求的类型、理由与成立条件；出处按上面的写法。
- 正文没有教材不用的说法（prompt.md 的语言清单）。`;
}

function mindBody(spec: MindSpec): string {
  return `## 任务：生成思维导图

${spec.request.trim() ? `读者的要求：\n\n${quote(spec.request)}` : '读者的要求：按这个工作区里的讲义生成一张思维导图。'}

${materialsBlock(spec.materials)}

输入不是现成的 JSON，要你自己从文件夹里读：
- 讲义：文件夹里的 Markdown（\`maps/\`、\`.vein/\` 除外）。公式只能逐字抄讲义里出现过的 LaTeX。
- 工作区节点：根目录 \`graph.json\` 的 \`nodes\`；\`ref\` 只能填这里已有的 id。
- 读者现有的导图：\`maps/mind.json\`（有就以它为底更新，保留读者认可的主题与位置；没有就新生成）。

${ANCHORS.split('\n- PDF')[0]}

## 输出格式（站内这一步的契约，照做）

${MIND_CONTRACT.replace(/^## [^\n]*\n\n/, '').replace('只输出一个 JSON 对象，不要任何解释或前后缀。结构：', '一个 JSON 对象，结构：')}

## 产物

\`out/${MIND_OUT}\`：上面这个 JSON 对象。接受后会写进工作区的 \`${MIND_OUT}\`（原来的那份可以一步撤销回来）。

## 交付前自检

- 按 prompt.md 第 6 节自检；公式、出处、ref 都能在讲义与 graph.json 里逐字找到，知脉收货时会逐条核对，对不上的会被删掉。`;
}

export function taskDoc(id: string, spec: JobSpec, ctx: { workspace: string; spanIds: string[]; createdAt: string }): string {
  const body =
    spec.kind === 'lesson'
      ? lessonBody(spec, ctx.spanIds)
      : spec.kind === 'viz'
        ? vizBody(id, spec)
        : spec.kind === 'explore'
          ? exploreBody(spec)
          : spec.kind === 'mind'
            ? mindBody(spec)
            : freeBody(spec);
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

${note.trim() ? `用户的意见：\n\n${quote(note)}\n` : ''}${issues.length ? `\n知脉程序检查发现的问题：\n\n${list(issues)}\n` : ''}`;
}
