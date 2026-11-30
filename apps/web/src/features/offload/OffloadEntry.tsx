import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ModeId } from '../connection/explore';
import { Icon } from '../../ui/Icon';
import { useT } from '../../ui/prefs';
import type { OffloadHooks } from './OffloadPanel';
import type { Board } from './taskDoc';
import '../../styles/offload.css';

/*
 * 面板本体（任务包读写、收货检查）点开才加载：四个板块的工具栏都放了这个按钮，
 * 不点的人不必为它多下载一份代码。这里只能 import type，别的值一 import 就会把面板拉回首屏。
 */
const OffloadPanel = lazy(() => import('./OffloadPanel').then((m) => ({ default: m.OffloadPanel })));

const BOARD_NAME: Record<Board, [string, string]> = {
  workspace: ['学习工作台', 'Workspace'],
  lab: ['可视化实验室', 'Lab'],
  connection: ['关联探索', 'Connections'],
  atlas: ['记忆图谱', 'Atlas'],
};

/**
 * 每个板块工具栏里的「本机 agent」按钮：点开从右侧滑出面板。任务类型由板块决定（BOARD_KINDS），
 * 只对当前打开的本地文件夹工作区生效——agent 要能在硬盘上看见这些文件。
 */
export function OffloadEntry({ board, defaultMode, className = 'key small', ...hooks }: { board: Board; defaultMode?: ModeId; className?: string } & OffloadHooks) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" className={`${className} offload-entry`} aria-expanded={open} onClick={() => setOpen((v) => !v)} title={tr('把长任务交给你电脑上的 agent', 'Hand a long task to an agent on your computer')}>
        <Icon name="computer" />
        {tr('本机 agent', 'Local agent')}
      </button>
      {open &&
        createPortal(
          <aside className="offload-drawer" role="dialog" aria-label={tr('交给本机 agent', 'Hand off to a local agent')}>
            <header className="offload-drawer-head">
              <p>
                {tr('交给本机 agent', 'Hand off to a local agent')}
                <span> · {tr(...BOARD_NAME[board])}</span>
              </p>
              <button type="button" className="btn quiet" aria-label={tr('关闭', 'Close')} onClick={() => setOpen(false)}>
                <Icon name="close" />
              </button>
            </header>
            {/* 占位不用 .desk-panel：那是「面板已就绪」的标志，验收脚本和样式都认它 */}
            <Suspense fallback={<p className="answer-foot offload-loading">{tr('正在打开…', 'Opening…')}</p>}>
              <OffloadPanel board={board} defaultMode={defaultMode} {...hooks} />
            </Suspense>
          </aside>,
          document.body,
        )}
    </>
  );
}
