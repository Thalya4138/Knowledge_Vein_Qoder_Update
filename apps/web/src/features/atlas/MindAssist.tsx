import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { WorkspaceStore } from '../../store/types';
import { beginTask, clearTask, stopTask, useTask } from '../../app/taskStore';
import { Icon } from '../../ui/Icon';
import { modelReady, usePrefs } from '../../ui/prefs';
import { rich, type MindCanvas } from './mindCanvas';
import type { GraphLike, MNode } from './mindDoc';
import { collectInput, diffDocs, diffSize, SYNC_REQUEST, UPDATE_BUDGET, updateMind, type MindDiff, type Updated } from './mindGen';

/**
 * 导图页的 AI 对话框：提问，或让它代你改图；「按资料更新」是同一条路，只是要求固定。
 * 模型给出的修改先列成差异（新增 / 删去 / 改动 / 移动）给你看，点「应用」才落到图上，
 * 并且作为一步记进历史：Ctrl+Z 或提示里的「撤回」一下就整体回到改之前（AGENTS.md §1 第 4 条）。
 */

/** AI 改图的结果（挂后台任务仓库，切路由回来还能恢复差异预览） */
interface AssistResult {
  ask: string;
  result: Updated;
  diff: MindDiff | null;
}

const Rich = ({ text }: { text: string }) => <span dangerouslySetInnerHTML={{ __html: rich(text) }} />;
const LIMIT = 6;

function DiffList({ title, items }: { title: string; items: { key: string; node: MNode; note?: string }[] }) {
  if (!items.length) return null;
  return (
    <div className="assist-diff">
      <h4>
        {title} <span>{items.length}</span>
      </h4>
      <ul>
        {items.slice(0, LIMIT).map((x) => (
          <li key={x.key}>
            <Rich text={x.node.text} />
            {x.note && (
              <em>
                <Rich text={x.note} />
              </em>
            )}
          </li>
        ))}
        {items.length > LIMIT && <li className="more">另有 {items.length - LIMIT} 处</li>}
      </ul>
    </div>
  );
}

export function MindAssist({
  id,
  canvas,
  store,
  graph,
  name,
  syncTick,
}: {
  /** 工作区 id：后台任务按它区分不同工作区的 AI 改图 */
  id: string;
  canvas: () => MindCanvas | null;
  store: WorkspaceStore;
  graph: GraphLike | null;
  name: string;
  /** 页头「按资料更新」每点一次加一 */
  syncTick: number;
}) {
  const { model, openSettings } = usePrefs();
  const [draft, setDraft] = useState('');
  const [nokey, setNokey] = useState(false);
  const [applied, setApplied] = useState<{ reply: string } | null>(null);

  const taskId = `assist:${id}`;
  const task = useTask(taskId);
  const running = task?.status === 'running';
  const result = task?.status === 'done' ? (task.result as AssistResult) : null;
  const error = task?.status === 'error' ? (task.error ?? '') : null;

  const run = async (ask: string, label: string) => {
    const c = canvas();
    if (!c) return;
    if (!modelReady(model)) return setNokey(true);
    const t = beginTask(taskId, 'atlas', label);
    t.progress({ label, chars: 0, thinking: 0 });
    try {
      const prev = c.docCopy();
      // 改图只带与这次要求相关的笔记（旧图本身已含全部主题）；「按资料更新」要发现新材料，按原序收满预算
      const { input } = await collectInput(store, name, graph, ask === SYNC_REQUEST ? { ranked: false } : { query: ask, budget: UPDATE_BUDGET });
      const result = await updateMind(model, store, { ...input, existingMap: prev, userRequest: ask }, t.signal, (p) => t.progress(p));
      if (t.signal.aborted) return;
      t.done({ ask, result, diff: result.checked ? diffDocs(prev, result.checked.doc) : null });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      t.fail((e as Error).message);
    }
  };

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (syncTick > 0) void run(SYNC_REQUEST, '正在对照工作区里的笔记，看导图哪里需要更新…');
    // 只响应按钮点击
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncTick]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const ask = draft.trim();
    if (!ask) return;
    setDraft('');
    void run(ask, '正在读这张图和你的笔记…');
  };

  const apply = () => {
    if (!result || !result.result.checked) return;
    canvas()?.applyDoc(result.result.checked.doc, '已应用 AI 的修改，Ctrl+Z 可以撤回');
    clearTask(taskId);
    setApplied({ reply: result.result.reply });
  };

  const close = () => {
    setNokey(false);
    setApplied(null);
    clearTask(taskId);
  };

  return (
    <div className="askbar assist">
      {nokey && (
        <div className="askbar-note">
          <p>让 AI 改图需要接入你自己的模型。知脉不提供 key，key 默认只存在当前标签页。</p>
          <button type="button" className="btn primary small" onClick={() => openSettings('model')}>
            接入我的模型
          </button>
          <button type="button" onClick={close} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
      )}
      {running && task && (
        <div className="askbar-note" role="status">
          <p>
            {task.progress?.label ?? task.label}
            {(task.progress?.chars ?? 0) > 0 ? `，已写 ${task.progress!.chars} 字` : ''}
            {(task.progress?.thinking ?? 0) > 0 ? `（思考 ${task.progress!.thinking} 字）` : ''}
            {task.backgrounded ? ' · 切到后台仍在继续' : ''}
          </p>
          <button type="button" className="btn quiet small" onClick={() => stopTask(taskId)}>
            取消
          </button>
        </div>
      )}
      {error && (
        <div className="askbar-note" role="alert">
          <p>{error}</p>
          <button type="button" onClick={close} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
      )}
      {applied && (
        <div className="askbar-note" role="status">
          <p>已应用。{applied.reply}</p>
          <button
            type="button"
            className="btn quiet small"
            onClick={() => {
              canvas()?.undo();
              close();
            }}
          >
            撤回这次修改
          </button>
          <button type="button" onClick={close} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
      )}
      {result && (
        <section className="assist-panel" aria-label="AI 的回答与修改">
          <p className="assist-ask">{result.ask === SYNC_REQUEST ? '按资料更新' : result.ask}</p>
          <p className="assist-reply">{result.result.reply}</p>
          {result.diff && diffSize(result.diff) > 0 && (
            <>
              <DiffList title="新增" items={result.diff.added.map((x) => ({ key: x.node.id, node: x.node, note: x.parent ? `挂在「${x.parent}」下` : undefined }))} />
              <DiffList title="删去" items={result.diff.removed.map((x) => ({ key: x.node.id, node: x.node }))} />
              <DiffList title="改动" items={result.diff.changed.map((x) => ({ key: x.after.id, node: x.after, note: x.fields.join('、') }))} />
              <DiffList title="移动" items={result.diff.moved.map((x) => ({ key: x.node.id, node: x.node, note: `从「${x.from}」到「${x.to}」` }))} />
            </>
          )}
          {result.result.checked && result.result.checked.fixes.length > 0 && (
            <p className="assist-fix">核对时改掉：{result.result.checked.fixes.join('；')}</p>
          )}
          <div className="assist-actions">
            {result.diff && diffSize(result.diff) > 0 ? (
              <>
                <button type="button" className="btn primary small" onClick={apply}>
                  应用这些修改
                </button>
                <button type="button" className="btn quiet small" onClick={close}>
                  不要
                </button>
              </>
            ) : (
              <button type="button" className="btn quiet small" onClick={close}>
                {result.diff ? '没有需要改的，关闭' : '关闭'}
              </button>
            )}
          </div>
        </section>
      )}
      <form className="askbar-bar" onSubmit={submit}>
        <label className="sr-only" htmlFor="assist-input">
          问这张图，或让它帮你改
        </label>
        <input
          id="assist-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="问这张图，或让它帮你改：比如「把同一类问题合并成一支」"
          autoComplete="off"
          disabled={running}
        />
        <button type="submit" aria-label="发送" disabled={!draft.trim() || running}>
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}
