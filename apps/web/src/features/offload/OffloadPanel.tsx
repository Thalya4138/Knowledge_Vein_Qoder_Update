import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../ui/Icon';
import { useT } from '../../ui/prefs';
import type { Workspace, WorkspaceStore, WsFile } from '../../store/types';
import { Md } from '../connection/md';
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
  readStatus,
  reworkJob,
  undoAccept,
  type AcceptSnapshot,
  type Inspection,
  type JobRecord,
  type JobStatus,
} from './jobs';
import { BROWSER_TOOLS, outlineText, parseOutline, type JobKind, type JobSpec } from './taskDoc';

const POLL_MS = 4000;

/**
 * 工作台 AI 框的「本机 agent」标签：长程任务（整本讲义、高难度可视化）打成任务包交给本机 agent。
 * 发任务 → 复制命令到终端启动 agent → 面板定时读进度 → 完成后程序检查 → 全部接受（可撤销）/ 返工 / 丢弃。
 * 只对本地文件夹工作区开放：agent 要能在硬盘上看见这些文件。
 */
export function OffloadPanel({
  store,
  ws,
  files,
  lessons,
  onWorkspace,
  onStatus,
}: {
  store: WorkspaceStore | null;
  ws: Workspace;
  files: WsFile[];
  lessons: OrganizeLesson[];
  onWorkspace?: (w: Workspace) => void;
  onStatus: (s: string) => void;
}) {
  const tr = useT();
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<'new' | 'job'>('new');
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [snapshot, setSnapshot] = useState<AcceptSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [reworkNote, setReworkNote] = useState('');

  const active = jobs.find((j) => j.id === activeId) ?? null;

  const refreshJobs = useCallback(async () => {
    if (!store) return;
    const list = await listJobs(store);
    setJobs(list);
    return list;
  }, [store]);

  useEffect(() => {
    void refreshJobs().then((list) => {
      if (list?.length) {
        setActiveId(list[0]!.id);
        setView('job');
      }
    });
  }, [refreshJobs]);

  // 轮询进度：等待 / 进行中时读 status.json；到 done / failed 就跑一次检查
  const lastState = useRef<string | null>(null);
  useEffect(() => {
    if (!store || !active || view !== 'job') return;
    let alive = true;
    const tick = async () => {
      const s = await readStatus(store, active.id);
      if (!alive || !s) return;
      setStatus(s);
      const settled = s.state === 'done' || s.state === 'failed';
      if (settled && lastState.current !== `${active.id}:${s.state}:${s.updatedAt}`) {
        lastState.current = `${active.id}:${s.state}:${s.updatedAt}`;
        setInspection(await inspectJob(store, active));
      }
    };
    void tick();
    const t = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [store, active, view]);

  const openJob = (id: string) => {
    setActiveId(id);
    setView('job');
    setStatus(null);
    setInspection(null);
    setSnapshot(null);
    setReworkNote('');
    lastState.current = null;
  };

  const refreshTree = async () => {
    const res = await restoreLocalFolder(ws, false);
    if (res && res.permission === 'granted') onWorkspace?.(res.ws);
  };

  if (ws.origin !== 'folder') {
    return (
      <div className="desk-panel">
        <p className="answer-foot dock-mode">
          {tr(
            '交给本机 agent 的任务要在硬盘上读写文件，只能用在「本地文件夹」工作区。在左栏「打开本地文件夹」，选你的资料文件夹，再回到这里。',
            'Offloaded tasks read and write files on disk, so they only work in a local-folder workspace. Use “Open local folder” in the left rail, then come back.',
          )}
        </p>
      </div>
    );
  }
  if (!store) {
    return (
      <div className="desk-panel">
        <p className="answer-foot dock-mode">{tr('先在左栏重新授权这个文件夹。', 'Re-authorise this folder in the left rail first.')}</p>
      </div>
    );
  }

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onStatus(`${label}：${(e as Error).message}`);
    }
    setBusy(false);
  };

  const accept = () =>
    run(tr('接受失败', 'Accept failed'), async () => {
      if (!active || !inspection) return;
      const ex = executorById(active.executor);
      const res = await acceptJob(store, active, inspection.files, ex.name);
      setSnapshot(res.snapshot);
      setJobs((all) => all.map((j) => (j.id === res.job.id ? res.job : j)));
      await refreshTree();
      onStatus(
        active.kind === 'viz'
          ? tr('已登记进实验室，可以去实验室打开。', 'Registered in the lab — open it there.')
          : tr(`已写入 ${res.job.accepted?.files.length ?? 0} 个文件；不满意的可以撤销，或在文件栏里删掉。`, `Wrote ${res.job.accepted?.files.length ?? 0} file(s); undo, or delete what you don’t want.`),
      );
    });

  const undo = () =>
    run(tr('撤销失败', 'Undo failed'), async () => {
      if (!active || !snapshot) return;
      const next = await undoAccept(store, active, snapshot);
      setSnapshot(null);
      setJobs((all) => all.map((j) => (j.id === next.id ? next : j)));
      await refreshTree();
      onStatus(tr('已撤销这次接受。', 'Accept undone.'));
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
      onStatus(tr('返工意见已写进任务说明。回到终端，让 agent 再读一遍 TASK.md。', 'Rework note added to TASK.md. Ask the agent to read it again.'));
    });

  const discard = () =>
    run(tr('丢弃失败', 'Discard failed'), async () => {
      if (!active) return;
      await discardJob(store, active.id);
      const list = (await refreshJobs()) ?? [];
      if (list.length) openJob(list[0]!.id);
      else setView('new');
    });

  return (
    <div className="desk-panel offload">
      <div className="desk-attach offload-bar">
        {jobs.length > 0 && (
          <select value={view === 'job' ? (activeId ?? '') : ''} onChange={(e) => (e.target.value ? openJob(e.target.value) : setView('new'))} aria-label={tr('任务', 'Task')}>
            {view === 'new' && <option value="">{tr('新任务', 'New task')}</option>}
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
                {j.accepted ? tr('（已接受）', ' (accepted)') : ''}
              </option>
            ))}
          </select>
        )}
        {view === 'job' && (
          <button type="button" className="btn quiet" onClick={() => setView('new')}>
            <Icon name="plus" />
            {tr('新任务', 'New task')}
          </button>
        )}
      </div>

      {view === 'new' ? (
        <NewJob
          ws={ws}
          files={files}
          lessons={lessons}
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
          {inspection && (status?.state === 'done' || status?.state === 'failed') && <Delivery job={active} inspection={inspection} />}

          {active.accepted ? (
            <div className="offload-done">
              <p className="answer-foot">
                {tr(`已接受：${active.accepted.at.slice(0, 16).replace('T', ' ')}`, `Accepted ${active.accepted.at.slice(0, 16).replace('T', ' ')}`)}
                {active.kind !== 'viz' && ` · ${active.accepted.files.join('、')}`}
              </p>
              <div className="desk-attach">
                {active.accepted.run && (
                  <Link className="btn primary" to={`/lab?run=${active.accepted.run}`}>
                    <Icon name="expand" />
                    {tr('去实验室打开', 'Open in the lab')}
                  </Link>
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
                <button type="button" className="btn primary" onClick={() => void accept()} disabled={busy || inspection.files.length === 0}>
                  <Icon name="save" />
                  {tr(`全部接受（${inspection.files.length} 个文件）`, `Accept all (${inspection.files.length} files)`)}
                </button>
              </div>
            )
          )}

          {(status?.state === 'done' || status?.state === 'failed') && (
            <>
              <textarea
                rows={2}
                value={reworkNote}
                onChange={(e) => setReworkNote(e.target.value)}
                placeholder={tr('返工意见（可空）：例如「第 3 讲的例题换成教材原题」。程序检查出的问题会自动附上。', 'Rework note (optional). Issues found by the checks are attached automatically.')}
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

/* ---------- 新任务表单 ---------- */

function NewJob({
  ws,
  files,
  lessons,
  busy,
  onCreate,
}: {
  ws: Workspace;
  files: WsFile[];
  lessons: OrganizeLesson[];
  busy: boolean;
  onCreate: (spec: JobSpec, executor: string) => void;
}) {
  const tr = useT();
  const saved = useMemo(() => loadExecutorChoice(), []);
  const [kind, setKind] = useState<JobKind>('lesson');
  const [course, setCourse] = useState(ws.name);
  const [outline, setOutline] = useState('');
  const [question, setQuestion] = useState('');
  const [tool, setTool] = useState('');
  const [goal, setGoal] = useState('');
  const [instruction, setInstruction] = useState('');
  const [materials, setMaterials] = useState<string[]>([]);
  const [pick, setPick] = useState('');
  const [executor, setExecutor] = useState(saved.id);
  const [custom, setCustom] = useState(saved.custom);

  const paths = useMemo(() => files.map((f) => filePath(f)).filter((p): p is string => Boolean(p) && !p!.startsWith('.vein/')), [files]);
  const notes = parseOutline(outline);

  const ready = kind === 'lesson' ? Boolean(course.trim()) : kind === 'viz' ? Boolean(question.trim()) : Boolean(goal.trim());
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
          : { kind, goal: goal.trim(), materials };
    onCreate(spec, executor);
  };

  return (
    <>
      <p className="answer-foot dock-mode">
        {tr(
          '长任务交给你电脑上的 agent：知脉把任务说明、写作规范和进度文件放进这个文件夹的 .vein/jobs/，agent 照着做完，产物先放在任务目录里，经程序检查后由你一键接受。',
          'Hand long tasks to an agent on your computer: Vein writes the brief, the writing rules and a progress file into .vein/jobs/ in this folder; the agent works from them and leaves its output in the task folder for you to accept after the checks.',
        )}
      </p>

      <div className="dock-tabs offload-kinds" role="tablist">
        {(['lesson', 'viz', 'free'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k === 'lesson' ? tr('讲义', 'Lessons') : k === 'viz' ? tr('可视化', 'Visualisation') : tr('其他', 'Other')}
          </button>
        ))}
      </div>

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
          {notes.length > 0 && <p className="answer-foot">{tr(`共 ${notes.length} 讲、${notes.reduce((n, x) => n + x.sections.length, 0)} 节，产物写到 ${notes.map((n) => n.file).slice(0, 3).join('、')}${notes.length > 3 ? ' 等' : ''}。`, `${notes.length} lessons; output goes to ${notes.map((n) => n.file).slice(0, 3).join(', ')}${notes.length > 3 ? ' …' : ''}.`)}</p>}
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
        </>
      )}

      {kind === 'free' && (
        <label className="desk-field">
          {tr('要做什么', 'What to do')}
          <textarea rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={tr('写清要交付什么、放在哪里，例如「把 notes/ 下的五讲统一术语，修订稿按原路径交付」', 'Say what to deliver and where')} />
        </label>
      )}

      <div className="desk-attach">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={tr('从文件栏选资料', 'Pick material')}>
          <option value="">{tr('从文件栏选资料（可不选）', 'Pick material from the file list (optional)')}</option>
          {paths.filter((p) => !materials.includes(p)).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <button type="button" className="btn quiet" disabled={!pick} onClick={() => { setMaterials((m) => [...m, pick]); setPick(''); }}>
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

      {kind !== 'free' && (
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
  return (
    <details className="offload-launch" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>{tr(`怎么启动 · ${ex.name}`, `How to start · ${ex.name}`)}</summary>
      {ex.style === 'gui' ? (
        <p className="answer-foot">{tr(`在 ${ex.name} 里打开文件夹「${folder}」。`, `Open the folder “${folder}” in ${ex.name}.`)}</p>
      ) : (
        <p className="answer-foot">{tr(`在文件夹「${folder}」里打开终端（资源管理器里右键 →「在终端中打开」），运行：`, `Open a terminal in the folder “${folder}” and run:`)}</p>
      )}
      {cmd && <Copyable text={cmd} label={tr('复制命令', 'Copy command')} />}
      {needsPaste(ex, custom) && (
        <>
          <p className="answer-foot">{ex.style === 'gui' ? tr('把这句话发给它的智能体：', 'Send its agent this sentence:') : tr('启动后粘贴这句话：', 'Then paste this sentence:')}</p>
          <Copyable text={sentence} label={tr('复制那句话', 'Copy sentence')} />
        </>
      )}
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
  if (!status) return <p className="answer-foot" role="status">{tr('正在读进度…', 'Reading progress…')}</p>;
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
      {isStale(status) && <p className="answer-foot offload-warn">{tr('超过 15 分钟没有更新进度，agent 可能已经停了。看一眼终端；停了就再运行一次启动命令。', 'No progress for 15 minutes — the agent may have stopped. Check the terminal and rerun the command if so.')}</p>}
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
  return (
    <div className="dock-answer offload-delivery">
      <p className="answer-where">
        {job.kind === 'viz'
          ? tr('交付：可视化页面', 'Delivered: a visualisation page')
          : tr(`交付：${inspection.files.length} 个文件`, `Delivered: ${inspection.files.length} file(s)`)}
        {flagged.length === 0 && inspection.general.length === 0 ? ` · ${tr('程序检查全部通过', 'all checks passed')}` : ` · ${tr('程序检查有问题，接受与否由你定', 'checks found issues — your call')}`}
      </p>
      {job.kind !== 'viz' && (
        <ul className="offload-files">
          {inspection.files.map((f) => {
            const xs = inspection.issues[f.rel] ?? [];
            return (
              <li key={f.rel}>
                <code>{f.rel}</code>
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
      {job.kind === 'viz' && (inspection.issues['viz/page.html'] ?? []).length > 0 && (
        <ul className="offload-files">
          {inspection.issues['viz/page.html']!.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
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
