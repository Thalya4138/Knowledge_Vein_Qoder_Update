/**
 * 本机 agent 清单：外挂任务由谁来执行。网页不能启动本机程序，所以这里只生成「复制到终端」的命令，
 * 真正启动的是用户自己。所有执行者读同一份任务包（.vein/jobs/<id>/TASK.md），差别只在怎么把那句话交给它。
 *
 * 命令形式（2026-11-30 在本机按各自 --help 核对；verified=false 的是本机没装、按官方文档写的，首次使用时请确认）：
 * - inline：命令本身带着那句话启动交互会话（能看着它干、中途能插话）；
 * - paste：先启动，再把那句话粘贴进去；
 * - gui：桌面客户端，在客户端里打开这个文件夹，把那句话发给它的 agent；
 * - custom：用户自填命令模板，{prompt} 处替换成那句话。
 */

export type ExecutorStyle = 'inline' | 'paste' | 'gui' | 'custom';

export interface Executor {
  id: string;
  name: string;
  style: ExecutorStyle;
  /** inline：带 {prompt} 的命令模板；paste：启动命令；gui：空 */
  command: string;
  verified: boolean;
  note?: string;
  noteEn?: string;
}

export const EXECUTORS: Executor[] = [
  {
    id: 'qoder-app',
    name: 'Qoder 客户端',
    style: 'gui',
    command: '',
    verified: true,
    note: '在 Qoder 里打开这个文件夹，把下面那句话发到它的智能体对话里。',
    noteEn: 'Open this folder in Qoder and send the sentence below in its agent chat.',
  },
  {
    id: 'qodercli',
    name: 'Qoder CLI',
    style: 'paste',
    command: 'qodercli',
    verified: false,
    note: '本机尚未安装，命令名按官方文档；装好后先跑一次 qodercli --help 确认。',
    noteEn: 'Not installed on this machine; the command name follows the official docs — run qodercli --help once to confirm.',
  },
  { id: 'claude', name: 'Claude Code', style: 'inline', command: 'claude "{prompt}"', verified: true },
  { id: 'codex', name: 'Codex CLI', style: 'inline', command: 'codex "{prompt}"', verified: true },
  { id: 'agy', name: 'Antigravity CLI', style: 'inline', command: 'agy -i "{prompt}"', verified: true },
  {
    id: 'kimi',
    name: 'Kimi Code',
    style: 'paste',
    command: 'kimi',
    verified: true,
    note: 'kimi 的 -p 是一次性无交互模式，长任务中途没法插话，所以这里先启动再粘贴。',
    noteEn: 'kimi -p runs non-interactively, so for long tasks start it first and paste the sentence.',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    style: 'inline',
    command: 'dsh --profile headless "{prompt}"',
    verified: false,
    note: 'headless 会一口气跑完再退出，中途不能插话。想边看边插话：在这个文件夹里运行 dsh web，在打开的网页里发下面那句话（dsh 以启动时所在目录为工作区）。本机尚未安装（npm 包 @deepseek-ai/dsh）。',
    noteEn: 'headless runs to completion without interaction. To watch and steer, run dsh web in this folder and send the sentence below in its web UI (dsh uses the launch directory as its workspace). Not installed here (npm package @deepseek-ai/dsh).',
  },
  { id: 'custom', name: '自定义命令', style: 'custom', command: '', verified: false },
];

export const DEFAULT_EXECUTOR = 'qoder-app';

const EXEC_KEY = 'vein.offload.executor';
const CUSTOM_KEY = 'vein.offload.custom';

export function executorById(id: string | null | undefined): Executor {
  return EXECUTORS.find((e) => e.id === id) ?? EXECUTORS.find((e) => e.id === DEFAULT_EXECUTOR)!;
}

/** 交给 agent 的那一句话：所有执行者一样，路径相对文件夹根目录。 */
export function kickoffSentence(jobId: string): string {
  return `读 .vein/jobs/${jobId}/TASK.md，照它把这个任务做完。`;
}

/** PowerShell / cmd / bash 双引号里都要转义的只有双引号本身；那句话里没有，但自定义模板可能放进别的地方，统一处理。 */
const quoteSafe = (s: string) => s.replace(/"/g, '\\"');

/**
 * 执行者 + 任务 → 要复制的命令。gui 返回 null（没有命令，只粘贴那句话）。
 * custom 模板里没写 {prompt} 时把那句话加在末尾（加引号）。
 */
export function launchCommand(ex: Executor, jobId: string, customTemplate = ''): string | null {
  const sentence = quoteSafe(kickoffSentence(jobId));
  if (ex.style === 'gui') return null;
  if (ex.style === 'paste') return ex.command;
  const template = ex.style === 'custom' ? customTemplate.trim() : ex.command;
  if (!template) return null;
  return template.includes('{prompt}') ? template.split('{prompt}').join(sentence) : `${template} "${sentence}"`;
}

/** 这种执行者要不要用户另外粘贴那句话 */
export function needsPaste(ex: Executor, customTemplate = ''): boolean {
  if (ex.style === 'gui' || ex.style === 'paste') return true;
  if (ex.style === 'custom') return !customTemplate.trim();
  return false;
}

/* 选择与自定义模板记在本机（不是密钥，记住无妨） */
export function loadExecutorChoice(): { id: string; custom: string } {
  try {
    return { id: localStorage.getItem(EXEC_KEY) ?? DEFAULT_EXECUTOR, custom: localStorage.getItem(CUSTOM_KEY) ?? '' };
  } catch {
    return { id: DEFAULT_EXECUTOR, custom: '' };
  }
}

export function saveExecutorChoice(id: string, custom: string): void {
  try {
    localStorage.setItem(EXEC_KEY, id);
    localStorage.setItem(CUSTOM_KEY, custom);
  } catch {
    /* 隐私模式下写不进去就算了，下次回到默认 */
  }
}
