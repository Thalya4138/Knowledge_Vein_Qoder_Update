import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Icon } from '../../ui/Icon';
import { useTask, beginTask } from '../../app/taskStore';
import { organizeDraft, setOrganizeDraft } from './dockSession';
import { useT } from '../../ui/prefs';
import type { ModelConfig } from '../../ui/prefs';
import type { Workspace, WorkspaceStore } from '../../store/types';
import { readScanAttachment, type Attachment } from '../connection/exploreAi';
import { ChangePreview } from './ChangePreview';
import type { ChangeSet } from './changes';
import { deskOrganize, organizeChanges, urlsToAttachments, type OrganizePlan, type ScanRef } from './deskOrganize';

/**
 * 步骤 1 的面板：放资料（文本 / PDF / 网页 / 截图）→ AI 给整理方案与讲义目录 → 预览差异 → 确认落盘。
 * 无 key 时给标注「示例」的方案。落盘与撤销都走共用的 ChangePreview。
 * 扫描件的文件句柄与页数（scans）交给上层，讲义生成一步按方案里模型报的页区间直接渲染书页，不重读目录。
 */
export function DeskOrganize({
  model,
  store,
  ws,
  onWorkspace,
  onStatus,
}: {
  model: ModelConfig | null;
  store: WorkspaceStore | null;
  ws: Workspace;
  onWorkspace?: (w: Workspace) => void;
  onStatus: (s: string) => void;
}) {
  const tr = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  // 已放入的资料/指令/续轮历史跨路由保留：切到首页再回来，整理面板原样恢复（内存级，整页重载才丢）
  const saved = organizeDraft(ws.id);
  const [attachments, setAttachments] = useState<Attachment[]>(saved.attachments);
  const [url, setUrl] = useState('');
  const [instruction, setInstruction] = useState(saved.instruction);
  const [attaching, setAttaching] = useState(false);
  const [preview, setPreview] = useState<ChangeSet | null>(null);
  const [history, setHistory] = useState<{ instruction: string; plan: string }[]>(saved.history);

  useEffect(() => {
    setOrganizeDraft(ws.id, { attachments, instruction, history });
  }, [ws.id, attachments, instruction, history]);

  const organizeTask = useTask(`organize:${ws.id}`);
  const orgResult = organizeTask?.status === 'done' ? (organizeTask.result as { plan: OrganizePlan; sample: boolean; scans: ScanRef[] }) : null;
  const busy = attaching || organizeTask?.status === 'running';
  const plan = orgResult?.plan ?? null;
  const sample = orgResult?.sample ?? false;

  const addFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!picked.length) return;
    setAttaching(true);
    const read = await Promise.all(picked.map((f) => readScanAttachment(f)));
    setAttachments((a) => [...a, ...read]);
    setAttaching(false);
  };

  const addUrl = async () => {
    const u = url.trim();
    if (!u) return;
    setUrl('');
    setAttaching(true);
    const [att] = await urlsToAttachments([u]);
    setAttachments((a) => [...a, att!]);
    setAttaching(false);
  };

  const run = async () => {
    if (busy) return;
    const asked = instruction;
    const task = beginTask(`organize:${ws.id}`, 'workspace', asked.trim() || '（没有写要求）');
    try {
      const { plan: p, sample: s, scans } = await deskOrganize(
        model,
        ws,
        attachments,
        asked,
        task.signal,
        (d) => task.progress({ label: '', chars: d.text.length, thinking: d.thinking }),
        onStatus,
        history.length ? history : undefined,
      );
      task.done({ plan: p, sample: s, scans });
      if (!s) setHistory((h) => [...h, { instruction: asked.trim() || '（没有写要求）', plan: JSON.stringify(p) }]);
      setInstruction('');
      if (p.status === 'insufficient') onStatus(p.summary || tr('资料不足，模型没有拟出目录。', 'Not enough material to outline.'));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        task.fail((e as Error).message);
        onStatus((e as Error).message);
      }
    }
  };

  const openPreview = async () => {
    if (!plan || !store) return;
    const existing = new Set((await store.list('')).map((e) => e.path));
    setPreview(organizeChanges(plan, existing));
  };

  return (
    <div className="desk-panel">
      <p className="answer-foot dock-mode">
        {model
          ? tr('放入资料，AI 给出整理方案与讲义目录；确认后才写进工作区。', 'Add material; AI proposes an organization plan and outline. Nothing is written until you confirm.')
          : tr('示例模式：给出预置的整理方案。接入你自己的 API key 后，会按你放入的资料生成。', 'Sample mode: a preset plan. Add your own API key to generate from your material.')}
      </p>

      <div className="desk-attach">
        <button type="button" className="btn quiet" onClick={() => fileInput.current?.click()} disabled={busy}>
          <Icon name="plus" />
          {tr('添加文件', 'Add files')}
        </button>
        <input ref={fileInput} type="file" hidden multiple onChange={(e) => void addFiles(e)} />
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={tr('或粘贴网页地址', 'or paste a web URL')}
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void addUrl();
            }
          }}
        />
        <button type="button" className="btn quiet" onClick={() => void addUrl()} disabled={busy || !url.trim()}>
          {tr('读取', 'Fetch')}
        </button>
      </div>

      {attachments.length > 0 && (
        <div className="desk-chips">
          {attachments.map((a, i) => (
            <span className="desk-chip" key={i}>
              {a.name}
              {a.kind === 'pdfscan' && <em className="hit-sep"> {tr('（扫描版）', '(scan)')}</em>}
              <button type="button" onClick={() => setAttachments((all) => all.filter((_, j) => j !== i))} aria-label={tr('移除', 'Remove')}>
                <Icon name="close" />
              </button>
            </span>
          ))}
        </div>
      )}

      <textarea
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        placeholder={
          history.length
            ? tr('补充指令（续轮）：上几轮的方案会一起带给模型，整本书页图每轮重新发；可以直接回复模型要你补充的内容', 'Follow-up instruction: previous plans are re-sent, and the full book pages are re-sent each round. Reply to what the model asked for.')
            : tr('整理要求（可选）：例如「按章节归类课件，拟一份最小二乘的讲义目录」', 'Optional instruction, e.g. “group slides by chapter; outline a least-squares lesson”')
        }
        rows={2}
      />

      <div>
        <button type="button" className="btn primary" onClick={() => void run()} disabled={busy}>
          <Icon name="send" />
          {busy ? tr('正在解读资料…', 'Reading material…') : history.length ? tr('补充并出方案', 'Refine the plan') : tr('给出整理方案', 'Propose a plan')}
        </button>
        {history.length > 0 && (
          <button type="button" className="btn quiet" onClick={() => setHistory([])} disabled={busy}>
            <Icon name="refresh" />
            {tr('清空对话重来', 'Start over')}
          </button>
        )}
      </div>

      {history.length > 0 && !busy && (
        <p className="answer-foot">
          {tr('续轮模式：已带上此前对话与方案。新加的文件与指令都会并入；整本书页图每轮重新发。', 'Follow-up mode: previous turns are included. New files and instructions merge in; the full book pages are re-sent each round.')}
        </p>
      )}

      {organizeTask?.status === 'running' && organizeTask.progress && organizeTask.progress.chars > 0 && (
        <p className="answer-foot" role="status">
          已写 {organizeTask.progress.chars} 字{(organizeTask.progress.thinking ?? 0) > 0 ? `（思考 ${organizeTask.progress.thinking} 字）` : ''}
          {organizeTask.backgrounded ? ` · ${tr('切到后台仍在继续', 'still running in background')}` : ''}
        </p>
      )}

      {plan && (
        <div className="dock-answer">
          <p className="answer-body">{plan.summary}</p>
          {plan.lessons.length > 0 && (
            <>
              <p className="answer-where">{tr('讲义目录', 'Lesson outline')}</p>
              <ol className="desk-outline">
                {plan.lessons.map((l) => (
                  <li key={l.file}>
                    <strong>{l.title}</strong>
                    {l.sections.length > 0 && <span>：{l.sections.join(' / ')}</span>}
                  </li>
                ))}
              </ol>
            </>
          )}
          {plan.stillMissing.length > 0 && (
            <p className="answer-foot">{tr('还缺：', 'Still missing: ')}{plan.stillMissing.join('；')}</p>
          )}
          {plan.ask && plan.ask.length > 0 && (
            <>
              <p className="answer-where">{tr('模型在等你补充（回复到上方输入框再点「补充并出方案」）', 'The model is waiting for you (reply in the box above, then refine)')}</p>
              <ol className="desk-outline">
                {plan.ask.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ol>
            </>
          )}
          {sample && <p className="answer-foot">{tr('示例结果：预置方案，非针对你的资料生成。', 'Sample result: a preset plan, not generated from your material.')}</p>}
          {plan.status === 'ok' && plan.lessons.length + plan.moves.length > 0 && (
            <div>
              <button type="button" className="btn primary" onClick={() => void openPreview()} disabled={!store}>
                <Icon name="save" />
                {tr('预览并落盘', 'Preview & write')}
              </button>
            </div>
          )}
        </div>
      )}

      <ChangePreview
        open={preview !== null}
        title={preview?.title ?? ''}
        changes={preview?.changes ?? []}
        store={store}
        ws={ws}
        onWorkspace={onWorkspace}
        onStatus={onStatus}
        onClose={() => setPreview(null)}
      />
    </div>
  );
}