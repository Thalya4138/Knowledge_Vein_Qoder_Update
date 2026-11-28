import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { assembleLesson, candidateToResource, checkSectionDraft, ensureHeading, firstSentence, lessonChanges, mergeManifest, parseCandidates, parseDraft, sampleCandidates, sampleLesson, splitSections } from './deskLesson';

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const schema = JSON.parse(readFileSync(at('../../../../../schemas/manifest.schema.json'), 'utf8')) as object;
const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
const validate = ajv.compile(schema);

describe('deskLesson · 资源发现与讲义生成', () => {
  it('parseCandidates 丢掉缺题名或 uri 的候选，许可缺失写待核对，status 一律 candidate', () => {
    const { candidates, stillMissing } = parseCandidates({
      candidates: [
        { title: 'MIT 18.06', uri: 'https://ocw.mit.edu/x', kind: 'video-course', license: 'CC BY-NC-SA 4.0', limitations: 'NC' },
        { title: '没有地址' },
        { uri: 'https://x.com', title: '没有许可', kind: '不存在的类型' },
      ],
      stillMissing: ['缺定义'],
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[0]!.id).toMatch(/^res\./);
    expect(candidates[1]!.license).toBe('待核对');
    expect(candidates[1]!.kind).toBe('web');
    expect(candidates[1]!.limitations).toContain('自行核对');
    expect(stillMissing).toEqual(['缺定义']);
  });

  it('candidateToResource：origin=discovered，status=candidate，note 含局限', () => {
    const c = parseCandidates({ candidates: [{ title: 'T', uri: 'https://x.com', limitations: 'NC 许可' }] }).candidates[0]!;
    const r = candidateToResource(c);
    expect(r.origin).toBe('discovered');
    expect(r.status).toBe('candidate');
    expect(r.note).toContain('NC 许可');
  });

  it('mergeManifest 按 id 与 uri 去重，保留 spans，且符合 manifest schema', () => {
    const adopted = sampleCandidates().candidates;
    const first = mergeManifest(null, adopted, 'kb.x');
    expect(first.resources).toHaveLength(2);
    expect(validate(first), JSON.stringify(validate.errors)).toBe(true);
    // 再并一次同样的候选不重复；uri 相同但 id 不同也不重复
    const again = mergeManifest(first, [...adopted, { ...adopted[0]!, id: 'res.discovered.别名' }], 'kb.x');
    expect(again.resources).toHaveLength(2);
    expect(validate(again)).toBe(true);
  });

  it('mergeManifest 保留读者已登记的资源与 spans', () => {
    const existing = { schemaVersion: '1.1', kbId: 'kb.x', resources: [candidateToResource(sampleCandidates().candidates[0]!)], spans: [{ id: 's.1', resourceId: 'res.discovered.mit1806sc-l15', locator: { type: 'page', value: '1' } }] };
    const merged = mergeManifest(existing, sampleCandidates().candidates, 'kb.x');
    expect(merged.resources).toHaveLength(2);
    expect(merged.spans).toHaveLength(1);
  });

  it('lessonChanges：讲义新建 + 清单登记；已有讲义则更新', () => {
    const adopted = sampleCandidates().candidates;
    const fresh = lessonChanges('notes/新课.md', '# 新课', false, null, adopted, 'kb.x');
    expect(fresh.changes.map((c) => c.op)).toEqual(['create', 'create']);
    const update = lessonChanges('notes/新课.md', '# 新课（改）', true, null, [], 'kb.x');
    expect(update.changes).toHaveLength(1);
    expect(update.changes[0]!.op).toBe('update');
  });

  it('parseDraft 容忍非对象；示例讲义非空且是教材体', () => {
    expect(parseDraft(null).markdown).toBe('');
    expect(parseDraft({ status: 'insufficient' }).status).toBe('insufficient');
    const md = sampleLesson();
    expect(md.length).toBeGreaterThan(500);
    expect(md).toContain('[!');
  });
});

describe('checkSectionDraft · 逐节确定性检查（agent 工作方式的检查＋修复）', () => {
  const good = [
    '## 正交投影',
    '',
    '> [!problem] 问题探讨',
    '> 引子。',
    '',
    '> [!focus]+ 本节聚焦',
    '> - 怎么判断成立？',
    '',
    '正文。',
    '',
    '> [!training] 思维训练',
    '> 任务。',
    '',
    '> [!exercise]- 练习与应用',
    '> 概念检测。',
  ].join('\n');

  it('四必需栏目齐全、无资源卡、无页码：通过', () => {
    expect(checkSectionDraft(good, { spanIds: null, scan: null })).toEqual([]);
  });

  it('缺栏目逐个报', () => {
    const issues = checkSectionDraft('## 甲\n正文。', { spanIds: null, scan: null });
    const all = issues.join('');
    expect(all).toContain('问题探讨');
    expect(all).toContain('本节聚焦');
    expect(all).toContain('思维训练');
    expect(all).toContain('练习与应用');
  });

  it('资源卡：缺 span id 报、不在清单报、在清单不报、清单为空报', () => {
    expect(checkSectionDraft(`${good}\n\n> [!res] s.zzz`, { spanIds: new Set(['s.1']), scan: null }).join('')).toContain('不在清单');
    expect(checkSectionDraft(`${good}\n\n> [!res]`, { spanIds: new Set(['s.1']), scan: null }).join('')).toContain('没有紧跟 span id');
    expect(checkSectionDraft(`${good}\n\n> [!res] s.1`, { spanIds: new Set(['s.1']), scan: null })).toEqual([]);
    expect(checkSectionDraft(`${good}\n\n> [!res] s.1`, { spanIds: null, scan: null }).join('')).toContain('清单里没有任何片段');
  });

  it('扫描件页码：超区间报，区间内不报；无关资源页码不查', () => {
    const ctx = { spanIds: null, scan: { name: '电磁学.pdf', from: 51, to: 57 } };
    expect(checkSectionDraft(`${good}\n\n引《电磁学.pdf》第 200 页。`, ctx).join('')).toContain('不在本节给定页区间');
    expect(checkSectionDraft(`${good}\n\n引《电磁学.pdf》第 55 页。`, ctx)).toEqual([]);
    expect(checkSectionDraft(`${good}\n\n引《别的书》第 200 页。`, ctx)).toEqual([]);
  });

  it('frontmatter 开头与章标题 h1 报错', () => {
    expect(checkSectionDraft(`---\ntitle: x\n---\n${good}`, { spanIds: null, scan: null }).join('')).toContain('frontmatter');
    expect(checkSectionDraft(`${good}\n\n# 章标题`, { spanIds: null, scan: null }).join('')).toContain('一级标题');
  });

  it('围栏代码块里的标记不计入栏目', () => {
    expect(checkSectionDraft(`${good}\n\n\`\`\`\n> [!problem] 示例代码里的标记\n\`\`\``, { spanIds: null, scan: null })).toEqual([]);
    const noReal = '## 甲\n正文。\n\n```\n> [!problem] x\n> [!focus] x\n> [!training] x\n> [!exercise] x\n```';
    expect(checkSectionDraft(noReal, { spanIds: null, scan: null }).join('')).toContain('问题探讨');
  });
});

describe('deskLesson · 逐节生成骨架与保真拼装', () => {
  const note = ['# 正交投影与最小二乘法', '', '导语一段。', '', '## 正交投影', '', '投影正文。', '', '## 法方程与解的唯一性', '', '法方程正文。', '', '## 旧节不在目录里', '', '这段必须保留。'].join('\n');

  it('splitSections 切出引子与各节，标题与正文分离', () => {
    const { preamble, sections } = splitSections(note);
    expect(preamble).toContain('# 正交投影与最小二乘法');
    expect(preamble).toContain('导语一段。');
    expect(sections.map((s) => s.heading)).toEqual(['正交投影', '法方程与解的唯一性', '旧节不在目录里']);
    expect(sections[0]!.body).toBe('投影正文。');
    expect(splitSections(null).sections).toHaveLength(0);
  });

  it('ensureHeading 兜底节标题：缺标题补、一级降二级、已有二级不动', () => {
    expect(ensureHeading('正交投影', '正文。')).toBe('## 正交投影\n\n正文。');
    expect(ensureHeading('正交投影', '# 正交投影\n\n正文。')).toBe('## 正交投影\n\n正文。');
    expect(ensureHeading('正交投影', '## 正交投影\n\n正文。')).toBe('## 正交投影\n\n正文。');
  });

  it('firstSentence 跳过标题/引用/列表，取第一句散文', () => {
    const md = '## 正交投影\n\n> [!problem] 问题探讨\n> 引文\n\n投影把向量映到子空间。\n\n- 列表项';
    expect(firstSentence(md)).toBe('投影把向量映到子空间。');
  });

  it('assembleLesson 新建用章标题；修订保留旧引子与目录未覆盖的旧节（保真）', () => {
    const created = assembleLesson('新课', ['## 甲\n\n甲正文。'], []);
    expect(created.startsWith('# 新课')).toBe(true);
    expect(created).toContain('## 甲');

    const { preamble, sections } = splitSections(note);
    const used = new Set(['正交投影', '法方程与解的唯一性']);
    const leftover = sections.filter((s) => !used.has(s.heading));
    const revised = assembleLesson('正交投影与最小二乘法', ['## 正交投影\n\n新投影正文。', '## 法方程与解的唯一性\n\n新法方程正文。'], leftover, preamble);
    expect(revised).toContain('导语一段。');
    expect(revised).toContain('新投影正文。');
    expect(revised).toContain('## 旧节不在目录里');
    expect(revised).toContain('这段必须保留。');
  });
});