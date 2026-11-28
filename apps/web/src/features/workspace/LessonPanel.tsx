import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { beginTask, useTask } from '../../app/taskStore';
import { Icon } from '../../ui/Icon';
import { usePrefs, useT } from '../../ui/prefs';
import type { ModelConfig } from '../../ui/prefs';
import { readText } from '../../store/open';
import type { Workspace, WorkspaceStore } from '../../store/types';
import { readScanAttachment, type Attachment } from '../connection/exploreAi';
import { ChangePreview } from './ChangePreview';
import type { ChangeSet } from './changes';
import { discoverResources, generateLesson, lessonChanges, loadManifest, type Discovery, type ResourceCandidate } from './deskLesson';
import { urlsToAttachments, type OrganizeLesson, type ScanRef } from './deskOrganize';

/** 讲义生成任务的结果（挂在后台任务仓库，切路由回来还能恢复草稿与预览差异） */
interface LessonGenResult {
  markdown: string;
  sample: boolean;
  status: 'ok' | 'insufficient' | 'needs-scope';
  unresolved: string[];
  changes: ChangeSet | null;
}

/**
 * 步骤 2 的面板：选一节（来自整理方案的目录）→ 找资源（候选资源卡，采纳由你勾选）→ 生成教材体讲义 → 预览落盘。
 * 资源只引用不复制；候选 status=candidate，登记进 resources/manifest.json。无 key 时讲义与候选都标注「示例」。
 * scans：整理步骤带出的扫描件句柄——生成时每节按方案里报的页区间（pages[i]）直接附教材书页图。
 */
export function DeskLesson({
  model,
  store,
  ws,
  lessons,
  scans,
  onWorkspace,
  onStatus,
}: {
  model: ModelConfig | null;
  store: WorkspaceStore | null;
  ws: Workspace;
  lessons: OrganizeLesson[];
  scans?: ScanRef[];
  onWorkspace?: (w: Workspace) => void;
  onStatus: (s: string) => void;
}) {
  const tr = useT();
  const { searchKey } = usePrefs();
  const [idx, setIdx] = useState(0);
  const [manualTitle, setManualTitle] = useState('');
  const [manualSections, setManualSections] = useState('');
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [adopted, setAdopted] = useState<Set<string>>(new Set());
  const [finding, setFinding] = useState(false);
  const genTask = useTask(`lesson:${ws.id}`);
  const genResult = genTask?.status === 'done' ? (genTask.result as LessonGenResult) : null;
  const generating = genTask?.status === 'running';
  const [lastDraft, setLastDraft] = useState<string | null>(() => (genResult?.status === 'ok' ? genResult.markdown : null));
  const [genSample, setGenSample] = useState<boolean>(() => genResult?.sample ?? false);
  const [preview, setPreview] = useState<ChangeSet | null>(() => genResult?.changes ?? null);
  const [refine, setRefine] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [url, setUrl] = useState('');
  const [attaching, setAttaching] = useState(false);

  const lesson: OrganizeLesson = useMemo(() => {
    if (lessons.length) return lessons[Math.min(idx, lessons.length - 1)]!;
    const title = manualTitle.trim() || '新建讲义';
    return { file: `notes/${title}.md`, title, sections: manualSections.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean) };
  }, [lessons, idx, manualTitle, manualSections]);

  const adoptedCandidates: ResourceCandidate[] = useMemo(
    () => (discovery?.candidates ?? []).filter((c) => adopted.has(c.id)),
    [discovery, adopted],
  );

  const find = async () => {
    if (finding || generating) return;
    setFinding(true);
    setDiscovery(null);
    setAdopted(new Set());
    try {
      const d = await discoverResources(model, ws, lesson, [], searchKey || undefined);
      setDiscovery(d);
    } catch (e) {
      onStatus((e as Error).message);
    }
    setFinding(false);
  };

  const generate = async () => {
    if (finding || generating || attaching || !store) return;
    const asked = refine.trim();
    const task = beginTask(`lesson:${ws.id}`, 'workspace', lesson.title);
    try {
      const existing = await readText(store, lesson.file);
      const draft = await generateLesson(
        model,
        ws,
        lesson,
        adoptedCandidates,
        existing !== null ? existing : lastDraft,
        task.signal,
        (done, total, section, delta) =>
          task.progress({
            label: section ? tr(`正在写第 ${done + 1}/${total} 节：${section}`, `Writing section ${done + 1}/${total}: ${section}`) : '',
            chars: delta?.chars ?? 0,
          }),
        scans?.length ? scans : undefined,
        asked || undefined,
        attachments.length ? attachments : undefined,
      );
      setGenSample(draft.sample);
      if (draft.status !== 'ok') {
        task.done({ markdown: draft.markdown, sample: draft.sample, status: draft.status, unresolved: draft.unresolved, changes: null });
        onStatus(draft.unresolved.join('；') || tr('模型认为资料不足，没有写讲义。', 'The model found the material insufficient.'));
        return;
      }
      setLastDraft(draft.markdown);
      setRefine('');
      const manifest = await loadManifest(store);
      const changes = lessonChanges(lesson.file, draft.markdown, existing !== null, manifest, adoptedCandidates, ws.id);
      task.done({ markdown: draft.markdown, sample: draft.sample, status: draft.status, unresolved: draft.unresolved, changes });
      setPreview(changes);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        task.fail((e as Error).message);
        onStatus((e as Error).message);
      }
    }
  };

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

  return (
    <div className="desk-panel">
      <p className="answer-foot dock-mode">
        {model
          ? tr('按目录逐节找公开资源、写成教材体讲义；资源只引用不复制，确认后才落盘。', 'Find public resources per section and write a textbook-style lesson. Resources are cited, not copied; nothing is written until you confirm.')
          : searchKey
            ? tr('未接模型：讲义为预置样例；「找资源」用联网检索候选（许可待核对）。', 'No model connected: the lesson is a preset; “Find resources” uses live web candidates (licenses unverified).')
            : tr('示例模式：讲义与资源卡取自预置样例。接入你自己的 API key 后，按你的目录生成。', 'Sample mode: lesson and resource cards are presets. Add your own API key to generate from your outline.')}
      </p>

      {lessons.length > 0 ? (
        <label className="desk-field">
          {tr('选一节', 'Pick a section')}
          <select value={idx} onChange={(e) => setIdx(Number(e.target.value))}>
            {lessons.map((l, i) => (
              <option key={l.file} value={i}>
                {l.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <input value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} placeholder={tr('讲义题名（专业名词短语）', 'Lesson title (a professional noun phrase)')} autoComplete="off" />
          <input value={manualSections} onChange={(e) => setManualSections(e.target.value)} placeholder={tr('小节，用逗号分隔', 'Sections, comma-separated')} autoComplete="off" />
        </>
      )}

      <div className="desk-attach">
        <button type="button" className="btn quiet" onClick={() => fileInput.current?.click()} disabled={attaching || finding || generating}>
          <Icon name="plus" />
          {tr('添加资料', 'Add material')}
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
        <button type="button" className="btn quiet" onClick={() => void addUrl()} disabled={attaching || finding || generating || !url.trim()}>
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

      {attachments.length > 0 && (
        <p className="answer-foot">{tr('这些资料作为讲义来源随每节请求发出（正文 / 网页 / 截图）；扫描版 PDF 需先经「整理」带出页区间。', 'These materials are sent per section as lesson sources (text / web / images); a scanned PDF needs the organize step to carry its page images.')}</p>
      )}

      <div className="desk-attach">
        <button type="button" className="btn quiet" onClick={() => void find()} disabled={finding || generating}>
          <Icon name="link" />
          {finding ? tr('正在找资源…', 'Finding resources…') : tr('找资源', 'Find resources')}
        </button>
        <button type="button" className="btn primary" onClick={() => void generate()} disabled={finding || generating || !store}>
          <Icon name="doc" />
          {generating ? tr('正在写讲义…', 'Writing lesson…') : lastDraft && refine.trim() ? tr('按补充重写', 'Rewrite with my note') : tr('生成讲义', 'Generate lesson')}
        </button>
      </div>

      {lastDraft && !generating && (
        <>
          <input
            value={refine}
            onChange={(e) => setRefine(e.target.value)}
            placeholder={tr('补充指令（续轮）：例如「第 2 节例题换成教材原题，推导补全」；重写结果先在预览里对比', 'Follow-up note, e.g. “swap section 2’s exercise for the textbook’s; complete the derivation”. The rewrite shows in the preview diff first.')}
            autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void generate();
              }
            }}
          />
          <p className="answer-foot">{tr('续轮重写：以刚才这一稿为底（已落盘的文件不改），只按补充指令调整；教材书页仍按方案里的页区间自动附带。', 'Refinement rewrites on top of the last draft (written files stay untouched) and keeps carrying the textbook page images.')}</p>
        </>
      )}

      {model && scans && scans.length > 0 && (
        <p className="answer-foot">{tr('已带扫描件教材：生成时每节按整理方案里报的页区间发对应书页图（出处页码为 PDF 页码）。', 'Scan attachments carried over: each section sends its textbook page images for the page ranges reported in the organize plan (PDF page numbers).')}</p>
      )}

      {generating && genTask?.progress?.label && (
        <p className="answer-foot" role="status">
          {genTask.progress.label}
          {genTask.progress.chars > 0 ? `，已写 ${genTask.progress.chars} 字` : ''}
          {genTask.backgrounded ? ` · ${tr('切到后台仍在继续', 'still running in background')}` : ''}
        </p>
      )}

      {discovery && (
        <div className="dock-answer">
          <p className="answer-where">{tr('候选资源（勾选采纳）', 'Candidate resources (check to adopt)')}</p>
          {discovery.candidates.map((c) => (
            <div className="res-card" key={c.id}>
              <label>
                <input
                  type="checkbox"
                  checked={adopted.has(c.id)}
                  onChange={(e) =>
                    setAdopted((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(c.id);
                      else n.delete(c.id);
                      return n;
                    })
                  }
                />
                <h4>{c.title}</h4>
              </label>
              <p className="res-meta">
                {c.author} · {c.license} · <a href={c.uri} target="_blank" rel="noreferrer">{tr('来源', 'source')}</a>
              </p>
              {c.trustWhy && <p className="res-why">{c.trustWhy}</p>}
              <p className="res-limit">{tr('局限：', 'Limitation: ')}{c.limitations}</p>
            </div>
          ))}
          {discovery.stillMissing.length > 0 && <p className="answer-foot">{tr('找不到：', 'Not found: ')}{discovery.stillMissing.join('；')}</p>}
          {discovery.sample && <p className="answer-foot">{tr('示例候选：预置公开来源，非针对本节实时检索。', 'Sample candidates: preset public sources, not a live search for this section.')}</p>}
          {discovery.live && <p className="answer-foot">{tr('联网检索候选：实时搜索结果，许可待核对，采纳前请自行核对。', 'Web search candidates: live results, licenses unverified — check before adopting.')}</p>}
        </div>
      )}

      {genSample && <p className="answer-foot">{tr('示例讲义：取自示例知识库，非针对你的资料生成。', 'Sample lesson: from the demo knowledge base, not generated from your material.')}</p>}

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