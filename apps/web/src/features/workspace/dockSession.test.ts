import { describe, expect, it } from 'vitest';
import { getDockUi, organizeDraft, setDockMode, setDockOpen, setOrganizeDraft } from './dockSession';

describe('dockSession：切路由后整理面板与对话框状态不丢', () => {
  it('整理草稿按工作区隔离存取（资料/指令/续轮历史都保留）', () => {
    const att = [{ kind: 'text', name: '课件.md', text: '正文', cut: false }] as const;
    setOrganizeDraft('ws-a', {
      attachments: [...att],
      instruction: '按章节归类',
      history: [{ instruction: '第一轮', plan: '{}' }],
    });
    expect(organizeDraft('ws-a').instruction).toBe('按章节归类');
    expect(organizeDraft('ws-a').attachments).toHaveLength(1);
    expect(organizeDraft('ws-a').history).toHaveLength(1);
    // 别的工作区不受影响（资料属于那个工作区）
    expect(organizeDraft('ws-b').attachments).toEqual([]);
  });

  it('打开状态与当前标签可跨路由恢复', () => {
    setDockOpen(true);
    setDockMode('organize');
    expect(getDockUi()).toEqual({ open: true, mode: 'organize' });
    setDockOpen(false);
    setDockMode('ask');
    expect(getDockUi()).toEqual({ open: false, mode: 'ask' });
  });
});
