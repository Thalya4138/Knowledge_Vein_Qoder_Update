import { describe, expect, it } from 'vitest';
import { ModelError } from '../../ai/chat';
import { isScan } from './pdf';
import { cn2int, isChapterTitle, matchSection, parseToc, topNumber, type TocEntry } from './scannedPdf';

const toc: TocEntry[] = [
  { title: '第 1 章　静电场', page: 15 },
  { title: '1.4　高斯定理', page: 25 },
  { title: '1.5　环路定理　电势', page: 33 },
  { title: '第 2 章　静电场中的导体与电介质', page: 41 },
  { title: '附录 A　矢量分析', page: 60 },
];

describe('问题 → 目录条目（确定性匹配）', () => {
  it('编号全等最强：1.4 命中「1.4 高斯定理」，页区间到下一节为止', () => {
    expect(matchSection('1.4 节是怎么证明的？', toc)).toMatchObject({ from: 25, to: 32, entry: { title: '1.4　高斯定理' } });
  });

  it('编号前缀：1.5.2 命中 1.5，而不是 1.4', () => {
    expect(matchSection('讲讲 1.5.2', toc)).toMatchObject({ from: 33, to: 40, entry: { title: '1.5　环路定理　电势' } });
  });

  it('没写编号时按词重合：问题里的「高斯定理」命中对应节', () => {
    expect(matchSection('什么是高斯定理？', toc)).toMatchObject({ from: 25, to: 32 });
  });

  it('短问题两个字的词也认：问「高斯」就落到高斯定理那节', () => {
    expect(matchSection('高斯', toc)).toMatchObject({ entry: { title: '1.4　高斯定理' } });
  });

  it('节名整个出现在问题里：加分命中，页区间到下一节为止', () => {
    expect(matchSection('第 2 章静电场中的导体与电介质讲了什么', toc)).toMatchObject({ entry: { title: '第 2 章　静电场中的导体与电介质' }, from: 41, to: 59 });
  });

  it('章节超过 8 页也整节全发：页区间到下一节为止，不再封顶', () => {
    const two = [{ title: '第 1 章', page: 15 }, { title: '第 2 章', page: 41 }];
    expect(matchSection('第 1 章讲什么', two)).toMatchObject({ from: 15, to: 40 });
  });

  it('最后一条没有下一节：给书页数就发到书尾，不给就只发本节起页', () => {
    expect(matchSection('附录 A 矢量分析', toc, 80)).toMatchObject({ from: 60, to: 80 });
    expect(matchSection('附录 A 矢量分析', toc)).toMatchObject({ from: 60, to: 60 });
  });

  it('全是停用词或对不上：返回 null，交给「列出目录」的回退', () => {
    expect(matchSection('是什么？', toc)).toBeNull();
    expect(matchSection('电磁感应', toc)).toBeNull();
  });

  it('目录为空时返回 null，不报错', () => {
    expect(matchSection('高斯定理', [])).toBeNull();
  });
});

describe('章级条目标记（deskAsk 单节问答仍用）', () => {
  it('isChapterTitle / topNumber 区分章与小节', () => {
    expect(isChapterTitle('第 2 章　静电场中的导体与电介质')).toBe(true);
    expect(isChapterTitle('第二章　静电场')).toBe(true);
    expect(isChapterTitle('1.4　高斯定理')).toBe(false);
    expect(isChapterTitle('附录 A　矢量分析')).toBe(false);
    expect(topNumber('第 2 章　静电场')).toBe(2);
    expect(topNumber('第二章　静电场')).toBe(2);
    expect(topNumber('1.4　高斯定理')).toBe(1);
    expect(topNumber('附录 A')).toBeNull();
  });

  it('cn2int 换算阿拉伯与中文数字', () => {
    expect(cn2int('2')).toBe(2);
    expect(cn2int('十')).toBe(10);
    expect(cn2int('十一')).toBe(11);
    expect(cn2int('二十一')).toBe(21);
    expect(cn2int('一百')).toBeNull();
  });

  it('命中章发整章：越过本章的 2.1/2.2，直到下一章前', () => {
    const book: TocEntry[] = [
      { title: '第 1 章　静电场', page: 14 },
      { title: '第 2 章　静电场中的导体与电介质', page: 49 },
      { title: '2.1　导体的静电平衡', page: 51 },
      { title: '2.2　电容与电容器', page: 58 },
      { title: '第 7 章　磁介质', page: 241 },
    ];
    expect(matchSection('第 2 章讲什么', book)).toMatchObject({ entry: { title: '第 2 章　静电场中的导体与电介质' }, from: 49, to: 240 });
    expect(matchSection('2.1 怎么证', book)).toMatchObject({ entry: { title: '2.1　导体的静电平衡' }, from: 51, to: 57 });
  });

  it('次级标题（§1.4.1/§1.4.2）不结束 §1.4：跳过子标题，直到同层 §1.5', () => {
    const book: TocEntry[] = [
      { title: '第 1 章　静电场', page: 15 },
      { title: '1.4　高斯定理', page: 25 },
      { title: '1.4.1　高斯定理的证明', page: 26 },
      { title: '1.4.2　高斯定理的应用', page: 30 },
      { title: '1.5　环路定理　电势', page: 33 },
    ];
    expect(matchSection('1.4 高斯定理怎么证', book)).toMatchObject({ from: 25, to: 32 });
  });

  it('没有同层下一节时，更高层的标题（第 2 章）也结束 §1.4，子标题照跳', () => {
    const book: TocEntry[] = [
      { title: '第 1 章　静电场', page: 15 },
      { title: '1.4　高斯定理', page: 25 },
      { title: '1.4.1　高斯定理的证明', page: 26 },
      { title: '第 2 章　静电场中的导体', page: 41 },
    ];
    expect(matchSection('1.4 高斯定理', book)).toMatchObject({ from: 25, to: 40 });
  });
});

describe('模型读出的目录 JSON（parseToc）', () => {
  const bodyStart = { printed: 1, image: 15 };

  it('按「图片编号 − 印刷页码」的偏移换算成 PDF 页码，超出书页数的条目丢弃', () => {
    const entries = parseToc(
      { entries: [{ title: '第 1 章　静电场', printed: 1 }, { title: '1.4　高斯定理', printed: 11 }, { title: '附录', printed: 200 }], bodyStart },
      300,
    );
    expect(entries).toEqual([
      { title: '第 1 章　静电场', page: 15 },
      { title: '1.4　高斯定理', page: 25 },
      { title: '附录', page: 214 },
    ]);
    const cut = parseToc(
      { entries: [{ title: '第 1 章　静电场', printed: 1 }, { title: '附录', printed: 200 }], bodyStart },
      250,
    );
    expect(cut).toEqual([
      { title: '第 1 章　静电场', page: 15 },
      { title: '附录', page: 214 },
    ]);
    // 换算后剩下的条目不足 2 条（页码超出书页数）：如实报错
    expect(() =>
      parseToc({ entries: [{ title: '第 1 章　静电场', printed: 1 }, { title: '附录', printed: 200 }], bodyStart }, 100),
    ).toThrow(ModelError);
  });

  it('没有页码的条目在前后页码之间线性插值', () => {
    const entries = parseToc(
      { entries: [{ title: '1.1 电荷', printed: 1 }, { title: '1.2 库仑定律' }, { title: '1.3 电场', printed: 5 }], bodyStart },
      100,
    );
    expect(entries.map((e) => e.page)).toEqual([15, 17, 19]);
  });

  it('首尾没有页码的条目沿用最近的一条', () => {
    const head = parseToc({ entries: [{ title: '绪论' }, { title: '1.1 电荷', printed: 1 }], bodyStart }, 100);
    expect(head.map((e) => e.page)).toEqual([15, 15]);
    const tail = parseToc({ entries: [{ title: '1.1 电荷', printed: 1 }, { title: '习题' }], bodyStart }, 100);
    expect(tail.map((e) => e.page)).toEqual([15, 15]);
  });

  it('目录条目不足、缺 bodyStart、全都没有页码：如实报错', () => {
    expect(() => parseToc({ entries: [{ title: '只有一条' }], bodyStart }, 100)).toThrow(ModelError);
    expect(() => parseToc({ entries: [{ title: 'a', printed: 1 }, { title: 'b', printed: 2 }] }, 100)).toThrow(ModelError);
    expect(() => parseToc({ entries: [{ title: 'a' }, { title: 'b' }], bodyStart }, 100)).toThrow(ModelError);
    expect(() => parseToc('不是 JSON', 100)).toThrow(ModelError);
  });
});

describe('扫描版判定（isScan）', () => {
  const text = (n: number, withText: number) => Array.from({ length: n }, (_, i) => (i < withText ? 'x'.repeat(60) : ''));
  it('没有文字层或只有零星文字：判为扫描版', () => {
    expect(isScan(text(80, 0))).toBe(true);
    expect(isScan(text(40, 1))).toBe(true);
  });
  it('绝大多数页有正文：不是扫描版', () => {
    expect(isScan(text(40, 3))).toBe(false);
    expect(isScan(text(80, 80))).toBe(false);
  });
  it('空数组不当扫描版', () => {
    expect(isScan([])).toBe(false);
  });
});
