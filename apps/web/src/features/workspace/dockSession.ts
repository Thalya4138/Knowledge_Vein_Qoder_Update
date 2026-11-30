import { useSyncExternalStore } from 'react';
import type { Attachment } from '../connection/exploreAi';

/**
 * 悬浮对话框的打开状态与整理面板的输入：跨路由保留（内存级，与 taskStore 同一哲学——
 * 切到首页 / 别的板块再回来不丢；整页重载才会清空）。
 * taskStore 只保任务（进度 + 结果），这里保面板本身的打开状态与用户已放入的资料。
 */

export type DockMode = 'ask' | 'organize' | 'lesson' | 'offload';

export interface OrganizeDraft {
  attachments: Attachment[];
  instruction: string;
  history: { instruction: string; plan: string }[];
}

let ui: { open: boolean; mode: DockMode } = { open: false, mode: 'ask' };
const uiListeners = new Set<() => void>();

function publishUi() {
  for (const l of [...uiListeners]) l();
}
function subscribeUi(l: () => void) {
  uiListeners.add(l);
  return () => {
    uiListeners.delete(l);
  };
}

/** 对话框打开与否 + 当前标签：AiDock 订阅，切路由回来恢复原样。 */
export function getDockUi(): { open: boolean; mode: DockMode } {
  return ui;
}

export function useDockUi(): { open: boolean; mode: DockMode } {
  return useSyncExternalStore(subscribeUi, getDockUi, getDockUi);
}

export function setDockOpen(open: boolean) {
  if (ui.open === open) return;
  ui = { ...ui, open };
  publishUi();
}

export function setDockMode(mode: DockMode) {
  if (ui.mode === mode) return;
  ui = { ...ui, mode };
  publishUi();
}

/** 每个工作区一份整理草稿：资料属于那个工作区。文件句柄与截图数据都在内存里，整页重载才丢。 */
const drafts = new Map<string, OrganizeDraft>();

export function organizeDraft(wsId: string): OrganizeDraft {
  return drafts.get(wsId) ?? { attachments: [], instruction: '', history: [] };
}

export function setOrganizeDraft(wsId: string, draft: OrganizeDraft) {
  drafts.set(wsId, draft);
}
