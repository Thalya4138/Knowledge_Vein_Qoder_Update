import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '../../app/WorkspaceProvider';
import { useTask } from '../../app/taskStore';
import { openStore } from '../../store/open';
import type { Workspace, WorkspaceStore } from '../../store/types';
import { Icon } from '../../ui/Icon';
import { usePrefs, useT } from '../../ui/prefs';
import { Md } from '../connection/md';
import { MODES, type ModeId } from '../connection/explore';
import type { OrganizeLesson } from '../workspace/deskOrganize';
import { restoreLocalFolder } from '../workspace/localFolder';
import { filePath } from '../workspace/workspaceData';
import { EXECUTORS, executorById, kickoffSentence, launchCommand, loadExecutorChoice, needsPaste, saveExecutorChoice } from './executors';
import {
  acceptJob,
  createJob,
  discardJob,
  inspectJob,
  isStale,
  listJobs,
  previewPath,
  readStatus,
  refreshPreview,
  reworkJob,
  undoAccept,
  type AcceptOutcome,
  type AcceptSnapshot,
  type Inspection,
  type JobRecord,
  type JobStatus,
} from './jobs';
import '../../styles/offload.css';
import { BOARD_KINDS, BROWSER_TOOLS, outlineText, parseOutline, type Board, type JobKind, type JobSpec } from './taskDoc';

const POLL_MS = 4000;

const BOARD_NAME: Record<Board, [string, string]> = {
  workspace: ['学习工作台', 'Workspace'],
  lab: ['可视化实验室', 'Lab'],
  connection: ['关联探索', 'Connections'],
  atlas: ['记忆图谱', 'Atlas'],
};

const KIND_NAME: Record<JobKind, [string, string]> = {
  lesson: ['讲义', 'Lessons'],
  free: ['其他', 'Other'],
  viz: ['可视化', 'Visualisation'],
  explore: ['关联探索', 'Exploration'],
  mind: ['思维导图', 'Mind map'],
};

/** 页面可以接手的接受结果：关联探索要把对话登记进自己的历史，图谱要重读导图 */
export interface OffloadHooks {
  onAccepted?: (outcome: AcceptOutcome) => void;
  onUndone?: () => void;
}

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
            <OffloadPanel board={board} defaultMode={defaultMode} {...hooks} />
          </aside>,
          document.body,
        )}
    </>
  );
}

type StoreState = { kind: 'none' } | { kind: 'loading' } | { kind: 'auth' } | { kind: 'missing'; message: string } | { kind: 'ready'; store: WorkspaceStore };

export function OffloadPanel({ board, defaultMode, onAccepted, onUndone }: { board: Board; defaultMode?: ModeId } & OffloadHooks) {
  const tr = useT();
  const { lang } = usePrefs();
  const navigate = useNavigate();
  const { workspace, replace } = useWorkspace();
  const ws = workspace ?? null;
  const kinds = BOARD_KINDS[board];
  const [st, setSt] = useState<StoreState>({ kind: 'none' });
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<'new' | 'job'>('new');
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [snapshot, setSnapshot] = useState<AcceptSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [reworkNote, setReworkNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const store = st.kind === 'ready' ? st.store : null;
  const active = jobs.find((j) => j.id === activeId) ?? null;

  const wsRef = useRef(ws);
  wsRef.current = ws;
  const connect = useCallback(async (request: boolean) => {
    const w = wsRef.current;
    if (!w || w.origin !== 'folder') return setSt({ kind: 'none' });
    setSt({ kind: 'loading' });
    const opened = await openStore(w, request);
    if (opened.status === 'ready') setSt({ kind: 'ready', store: opened.store });
    else if (opened.status === 'auth') setSt({ kind: 'auth' });
    else setSt({ kind: 'missing', message: opened.message });
  }, []);
  // 只跟着工作区 id 走：写入后文件栏刷新会换 ws 对象，store 不该跟着重建
  useEffect(() => {
    void connect(false);
  }, [connect, ws?.id, ws?.origin]);

  const refreshJobs = useCallback(async () => {
    if (!store) return [];
    const list = await listJobs(store, kinds);
    setJobs(list);
    return list;
  }, [store, kinds]);

  useEffect(() => {
    void refreshJobs().then((list) => {
      if (list.length) {
        setActiveId(list[0]!.id);
        setView('job');
      }
    });
  }, [refreshJobs]);

  // 轮询进度：读 status.json；可视化顺手组装预览页给 agent 自测；到 done / failed 跑一次检查
  const lastState = useRef<string | null>(null);
  useEffect(() => {
    if (!store || !active || view !== 'job') return;
    let alive = true;
    const tick = async () => {
      const s = await readStatus(store, active.id);
      if (!alive || !s) return;
      setStatus(s);
      if (s.state !== 'waiting') await refreshPreview(store, active, lang).catch(() => false);
      const settled = s.state === 'done' || s.state === 'failed';
      const key = `${active.id}:${s.state}:${s.updatedAt}`;
      if (settled && lastState.current !== key) {
        lastState.current = key;
        const ins = await inspectJob(store, active);
        if (alive) setInspection(ins);
      }
    };
    void tick();
    const t = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [store, active, view, lang]);

  const openJob = (id: string) => {
    setActiveId(id);
    setView('job');
    setStatus(null);
    setInspection(null);
    setSnapshot(null);
    setReworkNote('');
    setMessage(null);
    lastState.current = null;
  };

  if (!ws || ws.origin !== 'folder') {
    return (
      <div className="desk-panel offload">
        <p className="answer-foot">
          {tr(
            '本机 agent 要在硬盘上读写文件，所以只对「本地文件夹」工作区开放。到学习工作台左栏「打开本地文件夹」，选你的资料文件夹，再回到这里。',
            'A local agent reads and writes files on disk, so this only works for a local-folder workspace. Open one from the workspace’s left rail, then come back.',
          )}
        </p>
      </div>
    );
  }
  if (st.kind === 'auth') {
    return (
      <div className="desk-panel offload">
        <p className="answer-foot">{tr('浏览器这次还没允许读写这个文件夹。', 'The browser has not been allowed to read and write this folder yet.')}</p>
        <button type="button" className="btn primary" onClick={() => void connect(true)}>
          {tr('允许读写这个文件夹', 'Allow this folder')}
        </button>
      </div>
    );
  }
  if (st.kind === 'missing') {
    return (
      <div className="desk-panel offload">
        <p className="answer-foot">{st.message}</p>
      </div>
    );
  }
  if (!store) {
    return (
      <div className="desk-panel offload">
        <p className="answer-foot">{tr('正在连接文件夹…', 'Connecting to the folder…')}</p>
      </div>
    );
  }

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(`${label}：${(e as Error).message}`);
    }
    setBusy(false);
  };

  const refreshTree = async (w: Workspace) => {
    const res = await restoreLocalFolder(w, false);
    if (res && res.permission === 'granted') replace(res.ws);
  };

  /** 去看接受的结果：可视化进实验室那张实验，关联探索打开那条对话（地址带着当前工作区） */
  const openResult = (job: JobRecord) => {
    const p = new URLSearchParams({ ws: ws.id });
    if (job.accepted?.run) {
      p.set('q', job.accepted.q ?? '');
      p.set('run', job.accepted.run);
      navigate(`/lab?${p.toString()}`);
    } else if (job.accepted?.thread) {
      p.set('t', job.accepted.thread);
      if (job.accepted.mode && job.accepted.mode !== 'fragments') p.set('mode', job.accepted.mode);
      navigate(`/connection?${p.toString()}`);
    }
  };

  const accept = () =>
    run(tr('接受失败', 'Accept failed'), async () => {
      if (!active || !inspection) return;
      const res = await acceptJob(store, active, inspection.files, executorById(active.executor).name, lang);
      setSnapshot(res.snapshot.before.length ? res.snapshot : null);
      setJobs((all) => all.map((j) => (j.id === res.job.id ? res.job : j)));
      const o = res.outcome;
      if (o.kind === 'files') {
        await refreshTree(ws);
        setMessage(tr(`已写入 ${o.files.length} 个文件；不满意的可以撤销，或在文件栏里删掉。`, `Wrote ${o.files.length} file(s); undo, or delete what you don’t want.`));
      } else if (o.kind === 'mind') {
        onAccepted?.(o);
        setMessage(tr('导图已写进 maps/mind.json；不满意可以撤销。', 'Map written to maps/mind.json; you can undo.'));
      } else if (o.kind === 'thread') {
        onAccepted?.(o);
        setMessage(tr('已收进对话历史。', 'Added to the conversation history.'));
      } else {
        onAccepted?.(o);
        openResult(res.job);
      }
    });

  const undo = () =>
    run(tr('撤销失败', 'Undo failed'), async () => {
      if (!active || !snapshot) return;
      const next = await undoAccept(store, active, snapshot);
      setSnapshot(null);
      setJobs((all) => all.map((j) => (j.id === next.id ? next : j)));
      if (active.kind === 'mind') onUndone?.();
      else await refreshTree(ws);
      setMessage(tr('已撤销这次接受。', 'Accept undone.'));
    });

  const rework = () =>
    run(tr('返工失败', 'Rework failed'), async () => {
      if (!active) return;
      const issues = inspection ? [...inspection.general, ...Object.entries(inspection.issues).flatMap(([f, xs]) => xs.map((x) => `${f}：${x}`))] : [];
      const next = await reworkJob(store, active, reworkNote, issues.slice(0, 40));
      setJobs((all) => all.map((j) => (j.id === next.id ? next : j)));
      setReworkNote('');
      setInspection(null);
      setSnapshot(null);
      setStatus(await readStatus(store, next.id));
      lastState.current = null;
      setMessage(tr('返工意见已写进任务说明。回到终端，让 agent 再读一遍 TASK.md。', 'Rework note added to TASK.md. Ask the agent to read it again.'));
    });

  const discard = () =>
    run(tr('丢弃失败', 'Discard failed'), async () => {
      if (!active) return;
      await discardJob(store, active.id);
      const list = await refreshJobs();
      if (list.length) openJob(list[0]!.id);
      else setView('new');
    });

  const settled = status?.state === 'done' || status?.state === 'failed';

  return (
    <div className="desk-panel offload">
      {jobs.length > 0 && (
        <div className="desk-attach offload-bar">
          <select value={view === 'job' ? (activeId ?? '') : ''} onChange={(e) => (e.target.value ? openJob(e.target.value) : setView('new'))} aria-label={tr('任务', 'Task')}>
            {view === 'new' && <option value="">{tr('新任务', 'New task')}</option>}
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
                {j.accepted ? tr('（已接受）', ' (accepted)') : ''}
              </option>
            ))}
          </select>
          {view === 'job' && (
            <button type="button" className="btn quiet" onClick={() => setView('new')}>
              <Icon name="plus" />
              {tr('新任务', 'New task')}
            </button>
          )}
        </div>
      )}

      {message && (
        <p className="answer-foot offload-message" role="status">
          {message}
        </p>
      )}

      {view === 'new' ? (
        <NewJob
          ws={ws}
          kinds={kinds}
          defaultMode={defaultMode}
          busy={busy}
          onCreate={(spec, executor) =>
            run(tr('发出任务失败', 'Could not create the task'), async () => {
              const job = await createJob(store, ws.name, spec, executor);
              setJobs((all) => [job, ...all]);
              openJob(job.id);
            })
          }
        />
      ) : active ? (
        <>
          {/* 等待开工或疑似停了才展开启动说明；交付后收起，把位置让给交付清单 */}
          <Launch key={`${active.id}:${status?.state ?? ''}:${isStale(status)}`} job={active} folder={ws.name} defaultOpen={!status || status.state === 'waiting' || isStale(status)} />
          <Progress status={status} />
          {active.kind === 'viz' && status && status.state !== 'waiting' && (
            <p className="answer-foot">{tr(`组装好的预览页：${previewPath(active.id)}（给 agent 自测用）`, `Assembled preview: ${previewPath(active.id)} (for the agent’s self-test)`)}</p>
          )}
          {inspection && settled && <Delivery job={active} inspection={inspection} />}

          {active.accepted ? (
            <div className="offload-done">
              <p className="answer-foot">
                {tr(`已接受：${active.accepted.at.slice(0, 16).replace('T', ' ')}`, `Accepted ${active.accepted.at.slice(0, 16).replace('T', ' ')}`)}
                {active.accepted.files.length > 0 && ` · ${active.accepted.files.join('、')}`}
              </p>
              <div className="desk-attach">
                {(active.accepted.run || active.accepted.thread) && (
                  <button type="button" className="btn primary" onClick={() => openResult(active)}>
                    <Icon name="expand" />
                    {active.accepted.run ? tr('在实验室打开', 'Open in the lab') : tr('打开这条对话', 'Open this conversation')}
                  </button>
                )}
                {snapshot && (
                  <button type="button" className="btn quiet" onClick={() => void undo()} disabled={busy}>
                    {tr('撤销接受', 'Undo accept')}
                  </button>
                )}
              </div>
            </div>
          ) : (
            inspection &&
            status?.state === 'done' && (
              <div className="desk-attach">
                <button type="button" className="btn primary" onClick={() => void accept()} disabled={busy || !inspection.acceptable}>
                  <Icon name="save" />
                  {active.kind === 'lesson' || active.kind === 'free'
                    ? tr(`全部接受（${inspection.files.length} 个文件）`, `Accept all (${inspection.files.length} files)`)
                    : tr('接受', 'Accept')}
                </button>
              </div>
            )
          )}

          {settled && (
            <>
              <textarea
                rows={2}
                value={reworkNote}
                onChange={(e) => setReworkNote(e.target.value)}
                placeholder={tr('返工意见（可空）：说清哪里要改。程序检查出的问题会自动附上。', 'Rework note (optional). Issues found by the checks are attached automatically.')}
              />
              <div className="desk-attach">
                <button type="button" className="btn quiet" onClick={() => void rework()} disabled={busy}>
                  <Icon name="refresh" />
                  {tr('返工', 'Rework')}
                </button>
                <button type="button" className="btn quiet" onClick={() => void discard()} disabled={busy}>
                  <Icon name="close" />
                  {tr('丢弃这个任务', 'Discard this task')}
                </button>
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}

/* ---------- 新任务表单：字段随任务类型变 ---------- */

function NewJob({
  ws,
  kinds,
  defaultMode,
  busy,
  onCreate,
}: {
  ws: Workspace;
  kinds: JobKind[];
  defaultMode?: ModeId;
  busy: boolean;
  onCreate: (spec: JobSpec, executor: string) => void;
}) {
  const tr = useT();
  const saved = useMemo(() => loadExecutorChoice(), []);
  const [kind, setKind] = useState<JobKind>(kinds[0]!);
  const [course, setCourse] = useState(ws.name);
  const [outline, setOutline] = useState('');
  const [question, setQuestion] = useState('');
  const [tool, setTool] = useState('');
  const [mode, setMode] = useState<ModeId>(defaultMode ?? 'fragments');
  const [ask, setAsk] = useState('');
  const [request, setRequest] = useState('');
  const [goal, setGoal] = useState('');
  const [instruction, setInstruction] = useState('');
  const [materials, setMaterials] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  const [executor, setExecutor] = useState(saved.id);
  const [custom, setCustom] = useState(saved.custom);

  // 学习工作台：整理步骤拟好的目录可以直接带入
  const organize = useTask(`organize:${ws.id}`);
  const lessons = ((organize?.status === 'done' ? organize.result : null) as { plan?: { lessons?: OrganizeLesson[] } } | null)?.plan?.lessons ?? [];

  const paths = useMemo(
    () =>
      ws.folders
        .flatMap((f) => f.files)
        .map((f) => filePath(f))
        .filter((p): p is string => Boolean(p) && !p!.startsWith('.vein/')),
    [ws.folders],
  );
  const notes = parseOutline(outline);
  const ready =
    kind === 'lesson' ? Boolean(course.trim()) : kind === 'viz' ? Boolean(question.trim()) : kind === 'explore' ? Boolean(ask.trim()) : kind === 'mind' ? true : Boolean(goal.trim());
  const ex = executorById(executor);

  const submit = () => {
    if (!ready || busy) return;
    if (ex.style === 'custom' && !custom.trim()) return;
    saveExecutorChoice(executor, custom);
    const spec: JobSpec =
      kind === 'lesson'
        ? { kind, course: course.trim(), notes, materials, instruction }
        : kind === 'viz'
          ? { kind, question: question.trim(), tool: tool || null, materials, instruction }
          : kind === 'explore'
            ? { kind, mode, ask: ask.trim(), materials, instruction }
            : kind === 'mind'
              ? { kind, request: request.trim(), materials }
              : { kind: 'free', goal: goal.trim(), materials };
    onCreate(spec, executor);
  };

  return (
    <>
      <p className="answer-foot dock-mode">
        {tr(
          '长任务交给你电脑上的 agent：知脉把任务说明、站内同一份写作规范和进度文件放进这个文件夹的 .vein/jobs/，agent 照着做完，产物先放在任务目录里，经程序检查后由你接受。',
          'Hand long tasks to an agent on your computer: Vein writes the brief, the same writing rules the site uses and a progress file into .vein/jobs/ in this folder; the agent leaves its output in the task folder for you to accept after the checks.',
        )}
      </p>

      {kinds.length > 1 && (
        <div className="dock-tabs offload-kinds" role="tablist">
          {kinds.map((k) => (
            <button key={k} type="button" role="tab" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {tr(...KIND_NAME[k])}
            </button>
          ))}
        </div>
      )}

      {kind === 'lesson' && (
        <>
          <label className="desk-field">
            {tr('课程', 'Course')}
            <input value={course} onChange={(e) => setCourse(e.target.value)} autoComplete="off" />
          </label>
          <label className="desk-field">
            {tr('目录（一行一讲：讲义题名：小节1，小节2）', 'Outline (one lesson per line: title: section 1, section 2)')}
            <textarea rows={4} value={outline} onChange={(e) => setOutline(e.target.value)} placeholder={tr('留空：让 agent 读资料后自己拟目录', 'Leave empty to let the agent draft the outline from the material')} />
          </label>
          {lessons.length > 0 && (
            <button type="button" className="btn quiet" onClick={() => setOutline(outlineText(lessons))}>
              {tr(`带入整理方案的目录（${lessons.length} 讲）`, `Use the organize plan (${lessons.length} lessons)`)}
            </button>
          )}
          {notes.length > 0 && (
            <p className="answer-foot">
              {tr(
                `共 ${notes.length} 讲、${notes.reduce((n, x) => n + x.sections.length, 0)} 节，产物写到 ${notes.map((n) => n.file).slice(0, 3).join('、')}${notes.length > 3 ? ' 等' : ''}。`,
                `${notes.length} lessons; output goes to ${notes.map((n) => n.file).slice(0, 3).join(', ')}${notes.length > 3 ? ' …' : ''}.`,
              )}
            </p>
          )}
        </>
      )}

      {kind === 'viz' && (
        <>
          <label className="desk-field">
            {tr('想看懂什么', 'What should it make clear?')}
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={tr('例如：刚体定点转动时角速度矢量为什么不沿转轴', 'e.g. why the angular velocity of a top is not along its axis')} autoComplete="off" />
          </label>
          <label className="desk-field">
            {tr('工具', 'Tool')}
            <select value={tool} onChange={(e) => setTool(e.target.value)}>
              <option value="">{tr('让 agent 选', 'Let the agent choose')}</option>
              {BROWSER_TOOLS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <p className="answer-foot">{tr('agent 只写画图代码和计划，页面由实验室的模板组装，外观与站内生成的一致。', 'The agent writes only the drawing code and plan; the lab’s template assembles the page, so it looks like the site’s own.')}</p>
        </>
      )}

      {kind === 'explore' && (
        <>
          <label className="desk-field">
            {tr('模式', 'Mode')}
            <select value={mode} onChange={(e) => setMode(e.target.value as ModeId)}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="desk-field">
            {tr('问题', 'Question')}
            <textarea rows={3} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={tr('例如：线性代数这门课的主干是什么，各章怎么连成一张网', 'e.g. what holds this course together, and how do the chapters connect')} />
          </label>
        </>
      )}

      {kind === 'mind' && (
        <label className="desk-field">
          {tr('要求（可空）', 'Request (optional)')}
          <textarea rows={3} value={request} onChange={(e) => setRequest(e.target.value)} placeholder={tr('留空：按这个文件夹里的讲义生成整张导图；已有导图时以它为底更新', 'Leave empty to build the map from all notes in this folder; an existing map is updated rather than replaced')} />
        </label>
      )}

      {kind === 'free' && (
        <label className="desk-field">
          {tr('要做什么', 'What to do')}
          <textarea rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={tr('写清要交付什么、放在哪里，例如「把 notes/ 下的五讲统一术语，修订稿按原路径交付」', 'Say what to deliver and where')} />
        </label>
      )}

      <div className="desk-attach">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={tr('从文件栏选资料', 'Pick material')}>
          <option value="">{tr('指定资料（可不选，agent 会自己在文件夹里找）', 'Point at material (optional)')}</option>
          {paths
            .filter((p) => !materials.includes(p))
            .map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
        </select>
        <button
          type="button"
          className="btn quiet"
          disabled={!pick}
          onClick={() => {
            setMaterials((m) => [...m, pick]);
            setPick('');
          }}
        >
          <Icon name="plus" />
          {tr('加入', 'Add')}
        </button>
      </div>
      {materials.length > 0 && (
        <div className="desk-chips">
          {materials.map((m) => (
            <span className="desk-chip" key={m}>
              {m}
              <button type="button" onClick={() => setMaterials((all) => all.filter((x) => x !== m))} aria-label={tr('移除', 'Remove')}>
                <Icon name="close" />
              </button>
            </span>
          ))}
        </div>
      )}

      {(kind === 'lesson' || kind === 'viz' || kind === 'explore') && (
        <textarea rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder={tr('补充要求（可空）', 'Extra requirements (optional)')} />
      )}

      <label className="desk-field">
        {tr('交给谁', 'Executor')}
        <select value={executor} onChange={(e) => setExecutor(e.target.value)}>
          {EXECUTORS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      {ex.style === 'custom' && (
        <label className="desk-field">
          {tr('命令模板：{prompt} 处换成交给 agent 的那句话', 'Command template: {prompt} is replaced with the kickoff sentence')}
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder='mycli run "{prompt}"' autoComplete="off" spellCheck={false} />
        </label>
      )}

      <div className="desk-attach">
        <button type="button" className="btn primary" onClick={submit} disabled={!ready || busy || (ex.style === 'custom' && !custom.trim())}>
          <Icon name="send" />
          {busy ? tr('正在写任务包…', 'Writing the task…') : tr('发出任务', 'Create task')}
        </button>
      </div>
    </>
  );
}

/* ---------- 启动说明 ---------- */

function Copyable({ text, label }: { text: string; label: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="offload-copy">
      <code>{text}</code>
      <button
        type="button"
        className="btn quiet"
        aria-label={label}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? tr('已复制', 'Copied') : tr('复制', 'Copy')}
      </button>
    </div>
  );
}

function Launch({ job, folder, defaultOpen }: { job: JobRecord; folder: string; defaultOpen: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(defaultOpen);
  const custom = loadExecutorChoice().custom;
  const ex = executorById(job.executor);
  const cmd = launchCommand(ex, job.id, custom);
  const sentence = kickoffSentence(job.id);
  const paste = needsPaste(ex, custom);
  return (
    <details className="offload-launch" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>{tr(`怎么启动 · ${ex.name}`, `How to start · ${ex.name}`)}</summary>
      {ex.style === 'gui' ? (
        <p className="answer-foot">{tr(`在 ${ex.name} 里打开文件夹「${folder}」。`, `Open the folder “${folder}” in ${ex.name}.`)}</p>
      ) : (
        <p className="answer-foot">{tr(`在文件夹「${folder}」里打开终端（资源管理器里右键 →「在终端中打开」），运行：`, `Open a terminal in the folder “${folder}” and run:`)}</p>
      )}
      {cmd && <Copyable text={cmd} label={tr('复制命令', 'Copy command')} />}
      <p className="answer-foot">
        {paste
          ? ex.style === 'gui'
            ? tr('把这句话发给它的智能体：', 'Send its agent this sentence:')
            : tr('启动后粘贴这句话：', 'Then paste this sentence:')
          : tr('换别的方式启动时，把这句话发给它：', 'If you start it another way, send it this sentence:')}
      </p>
      <Copyable text={sentence} label={tr('复制那句话', 'Copy sentence')} />
      {ex.note && <p className="answer-foot">{tr(ex.note, ex.noteEn ?? ex.note)}</p>}
      {!ex.verified && ex.style !== 'custom' && <p className="answer-foot">{tr('这条命令没有在本机实测过。', 'This command has not been tested on this machine.')}</p>}
      <p className="answer-foot">{tr('中途断了：再运行一次同样的命令，agent 会读进度从断点接着做。', 'If it stops midway, run the same command again — the agent resumes from the progress file.')}</p>
    </details>
  );
}

/* ---------- 进度 ---------- */

function ago(iso: string, tr: (zh: string, en: string) => string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  return min < 1 ? tr('刚刚', 'just now') : tr(`${min} 分钟前`, `${min} min ago`);
}

function Progress({ status }: { status: JobStatus | null }) {
  const tr = useT();
  if (!status) {
    return (
      <p className="answer-foot" role="status">
        {tr('正在读进度…', 'Reading progress…')}
      </p>
    );
  }
  const done = status.steps.filter((s) => s.done).length;
  const label =
    status.state === 'waiting'
      ? tr('等待 agent 开工', 'Waiting for the agent')
      : status.state === 'running'
        ? tr('进行中', 'Running')
        : status.state === 'done'
          ? tr('agent 已交付', 'Delivered')
          : tr('agent 报告失败', 'The agent reported failure');
  return (
    <div className="offload-progress" role="status">
      <p className="answer-where">
        {label}
        {status.steps.length > 0 && ` · ${done}/${status.steps.length}`}
        {status.updatedAt && <span className="hit-sep"> · {tr('更新于', 'updated')} {ago(status.updatedAt, tr)}</span>}
      </p>
      {status.note && <p className="answer-foot">{status.note}</p>}
      {isStale(status) && (
        <p className="answer-foot offload-warn">
          {tr('超过 15 分钟没有更新进度，agent 可能已经停了。看一眼终端；停了就再运行一次启动命令。', 'No progress for 15 minutes — the agent may have stopped. Check the terminal and rerun the command if so.')}
        </p>
      )}
      {status.steps.length > 0 && (
        <ol className="offload-steps">
          {status.steps.map((s, i) => (
            <li key={i} className={s.done ? 'done' : ''}>
              {s.title}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ---------- 交付与检查 ---------- */

function Delivery({ job, inspection }: { job: JobRecord; inspection: Inspection }) {
  const tr = useT();
  const flagged = Object.entries(inspection.issues).filter(([, xs]) => xs.length);
  const many = job.kind === 'lesson' || job.kind === 'free';
  const shown = many ? inspection.files.map((f) => f.rel) : Object.keys(inspection.issues);
  const kindName = tr(...KIND_NAME[job.kind]);
  return (
    <div className="dock-answer offload-delivery">
      <p className="answer-where">
        {many ? tr(`交付：${inspection.files.length} 个文件`, `Delivered: ${inspection.files.length} file(s)`) : tr(`交付：${kindName}`, `Delivered: ${kindName}`)}
        {flagged.length === 0 && inspection.general.length === 0
          ? ` · ${tr('程序检查全部通过', 'all checks passed')}`
          : inspection.acceptable
            ? ` · ${tr('程序检查有问题，接受与否由你定', 'checks found issues — your call')}`
            : ` · ${tr('缺必需的产物，接受不了', 'required output missing')}`}
      </p>
      {shown.length > 0 && (
        <ul className="offload-files">
          {shown.map((rel) => {
            const xs = inspection.issues[rel] ?? [];
            return (
              <li key={rel}>
                <code>{rel}</code>
                {xs.length > 0 ? (
                  <details>
                    <summary>{tr(`${xs.length} 处问题`, `${xs.length} issue(s)`)}</summary>
                    <ul>
                      {xs.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <span className="hit-sep"> · {tr('通过', 'ok')}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {inspection.general.length > 0 && (
        <ul className="offload-files">
          {inspection.general.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {inspection.report && (
        <details>
          <summary>{tr('agent 的交付说明（REPORT.md）', 'The agent’s report (REPORT.md)')}</summary>
          <Md text={inspection.report} className="answer-body" />
        </details>
      )}
    </div>
  );
}
