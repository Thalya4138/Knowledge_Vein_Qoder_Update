import { useSyncExternalStore } from 'react';
import { idbDelete, idbGetAll, idbPut } from '../store/idb';

/**
 * 后台生成任务仓库：长文本生成（问答 / 整理 / 讲义 / 导图 / 关联探索 / 可视化）统一挂在这里，
 * 组件卸载（切路由）不中断、不丢状态；切回来用 useTask 恢复进度与结果。
 * 切标签页不主动中止任何任务——fetch 流式请求不靠定时器，隐藏标签页本身不会断；
 * 浏览器省电冻结导致流在中途断开时，由 ai/chat.ts 的 readStream 转成清晰的 ModelError。
 *
 * 断点续看：任务 done/error 的**成品**落盘到 IndexedDB（vein-workspaces/tasks），
 * 整页重载（浏览器杀掉后台标签页再回来）后恢复成品显示；只存成品、不存半成品、
 * 不存书/密钥（result 里的 File/Blob/ArrayBuffer 一律置 null）。生成中途被杀的那一半拿不回来，照旧重跑。
 */

export type Board = 'workspace' | 'atlas' | 'connection' | 'lab';

export interface TaskProgress {
  label: string;
  chars: number;
  thinking?: number;
  /** 关联探索的多步进度：当前步与总步数 */
  step?: number;
  total?: number;
  /** 实验室的进度：读讲义 / 拟计划 / 写页面 / 修复 */
  stage?: string;
  plan?: unknown;
  tool?: string;
  tail?: string;
}

export type TaskStatus = 'running' | 'done' | 'error' | 'stopped';

export interface TaskState {
  id: string;
  board: Board;
  label: string;
  status: TaskStatus;
  progress: TaskProgress | null;
  error: string | null;
  result: unknown;
  /** 切到别的标签页后仍在跑：界面上据此给「后台继续」的提示，绝不因此中止任务 */
  backgrounded: boolean;
  startedAt: number;
}

export interface TaskHandle {
  signal: AbortSignal;
  progress: (p: TaskProgress | null) => void;
  done: (result?: unknown) => void;
  fail: (error: string) => void;
}

const tasks = new Map<string, TaskState>();
const controllers = new Map<string, AbortController>();
let snapshot: Readonly<Record<string, TaskState>> = {};
const listeners = new Set<() => void>();

function publish() {
  snapshot = Object.freeze(Object.fromEntries(tasks) as Record<string, TaskState>);
  for (const l of [...listeners]) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 订阅单个任务：组件卸载后重新挂载，靠它读回「还在跑 / 已出结果」的任务。只在该任务变化时重渲染。 */
export function useTask(id: string | null | undefined): TaskState | undefined {
  return useSyncExternalStore(subscribe, () => (id ? snapshot[id] : undefined), () => (id ? snapshot[id] : undefined));
}

/** 只读快照（e2e 用它验证：切路由后任务没被中断、结果还在仓库里）。 */
export function taskSnapshot(): Readonly<Record<string, TaskState>> {
  return snapshot;
}

/* ---------- 断点续看：成品落盘 IndexedDB，整页重载后恢复显示 ---------- */

/** 只保留最近 24 小时内的成品；更早的过期记录恢复时顺手删掉。 */
const TASKS_TTL_MS = 24 * 60 * 60 * 1000;

interface PersistedTask {
  id: string;
  board: Board;
  label: string;
  status: 'done' | 'error';
  error: string | null;
  result: unknown;
  startedAt: number;
  finishedAt: number;
}

/** File/Blob/ArrayBuffer 不进持久层（书与二进制原样不存，置 null）；整体 JSON 不可序列化就整体置 null。 */
function sanitize(value: unknown): unknown {
  try {
    const json = JSON.stringify(value, (_k, v) => {
      if (v instanceof Blob || v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return null;
      return v;
    });
    return json === undefined ? null : JSON.parse(json);
  } catch {
    return null;
  }
}

function persist(id: string) {
  const t = tasks.get(id);
  if (!t || (t.status !== 'done' && t.status !== 'error')) return;
  const record: PersistedTask = {
    id: t.id,
    board: t.board,
    label: t.label,
    status: t.status,
    error: t.error,
    result: sanitize(t.result),
    startedAt: t.startedAt,
    finishedAt: Date.now(),
  };
  void idbPut('tasks', record).catch(() => undefined);
}

function forget(id: string) {
  void idbDelete('tasks', id).catch(() => undefined);
}

let restored = false;
/**
 * 恢复是异步的：读回 IndexedDB 之前，页面可能已经对同一个 id 开了新任务、清掉了旧任务或盖了新结果
 * （例如整页重载后实验室按地址里的 run 读回别的结果，先 clearTask）。这些 id 记下来，恢复时跳过，
 * 否则读回的旧成品会把页面刚做的决定盖掉。恢复结束后清空。
 */
let restoring = true;
const touchedWhileRestoring = new Set<string>();
const touch = (id: string) => {
  if (restoring) touchedWhileRestoring.add(id);
};

function restoreTasks() {
  if (restored) return;
  restored = true;
  void idbGetAll<PersistedTask>('tasks')
    .then((records) => {
      const now = Date.now();
      let changed = false;
      for (const r of records) {
        if (now - r.finishedAt > TASKS_TTL_MS) {
          void idbDelete('tasks', r.id).catch(() => undefined);
          continue;
        }
        if (tasks.has(r.id) || touchedWhileRestoring.has(r.id)) continue;
        tasks.set(r.id, {
          id: r.id,
          board: r.board,
          label: r.label,
          status: r.status,
          progress: null,
          error: r.error,
          result: r.result,
          backgrounded: false,
          startedAt: r.startedAt,
        });
        changed = true;
      }
      if (changed) publish();
    })
    .catch(() => undefined)
    .finally(() => {
      restoring = false;
      touchedWhileRestoring.clear();
    });
}
restoreTasks();

let visibilityBound = false;
function bindVisibility() {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    let changed = false;
    for (const [id, t] of tasks) {
      const backgrounded = document.visibilityState === 'hidden';
      if (t.status === 'running' && t.backgrounded !== backgrounded) {
        tasks.set(id, { ...t, backgrounded });
        changed = true;
      }
    }
    if (changed) publish();
  });
}

/** 有任务在跑时拦截刷新/关页：浏览器弹原生确认框（文案由浏览器定，不能自定义）。 */
function anyRunning(): boolean {
  for (const t of tasks.values()) if (t.status === 'running') return true;
  return false;
}

let beforeUnloadBound = false;
function bindBeforeUnload() {
  if (beforeUnloadBound || typeof window === 'undefined') return;
  beforeUnloadBound = true;
  window.addEventListener('beforeunload', (e) => {
    if (!anyRunning()) return;
    // 现代浏览器只认 preventDefault + returnValue 置空，弹的是浏览器自带的「离开/留下」对话框
    e.preventDefault();
    e.returnValue = '';
  });
}

/** 开一个后台任务；同名 id 重开会先中止上一轮。handle 只在仍是当前这一轮时生效（防旧轮完成误写新轮）。 */
export function beginTask(id: string, board: Board, label: string): TaskHandle {
  bindVisibility();
  bindBeforeUnload();
  touch(id);
  controllers.get(id)?.abort();
  const ctrl = new AbortController();
  controllers.set(id, ctrl);
  forget(id);
  tasks.set(id, {
    id,
    board,
    label,
    status: 'running',
    progress: null,
    error: null,
    result: undefined,
    backgrounded: false,
    startedAt: Date.now(),
  });
  publish();
  const current = () => controllers.get(id) === ctrl;
  return {
    signal: ctrl.signal,
    progress: (p) => {
      if (!current()) return;
      const t = tasks.get(id);
      if (!t || t.status !== 'running') return;
      tasks.set(id, { ...t, progress: p });
      publish();
    },
    done: (result) => {
      if (!current()) return;
      const t = tasks.get(id);
      if (!t) return;
      tasks.set(id, { ...t, status: 'done', progress: null, error: null, result });
      controllers.delete(id);
      publish();
      persist(id);
    },
    fail: (error) => {
      if (!current()) return;
      const t = tasks.get(id);
      if (!t) return;
      tasks.set(id, { ...t, status: 'error', progress: null, error });
      controllers.delete(id);
      publish();
      persist(id);
    },
  };
}

/** 用户点「停止」：中止请求并把任务标成 stopped（组件不卸载也会中止）。 */
export function stopTask(id: string) {
  touch(id);
  controllers.get(id)?.abort();
  const t = tasks.get(id);
  if (!t || t.status !== 'running') return;
  tasks.set(id, { ...t, status: 'stopped', progress: null });
  controllers.delete(id);
  forget(id);
  publish();
}

/** 清掉某个任务（例如显示切到与它无关的内容时）；若仍在跑会一并中止。 */
export function clearTask(id: string) {
  touch(id);
  controllers.get(id)?.abort();
  forget(id);
  if (tasks.delete(id)) publish();
}

/** 任务已出结果后把最新结果盖回去（实验室：沙箱把 running 推进到 ok/failed 后同步，切路由回来读到的仍是最新）。 */
export function setTaskResult(id: string, result: unknown) {
  const t = tasks.get(id);
  if (!t || t.status !== 'done' || t.result === result) return;
  tasks.set(id, { ...t, result });
  publish();
  persist(id);
}
