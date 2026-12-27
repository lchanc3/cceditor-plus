/**
 * 轉繁: putting back the traditional form of a character the model slipped into.
 *
 * It rewrites finished prose, which nothing else here is allowed to do, so most
 * of what follows is about what it must leave alone.
 */

import { describe, expect, it } from 'vitest';

import { GlossaryTerm, simplifiedTable, toTraditional, traditionalName } from '../src/glossary';

const text = (input: string, context?: Parameters<typeof toTraditional>[1]) =>
  toTraditional(input, context).text;

const term = (partial: Partial<GlossaryTerm> & { source: string }): GlossaryTerm => ({
  target: '',
  aliases: [],
  kind: 'other',
  origin: 'ai',
  locked: false,
  keepOriginal: false,
  ...partial,
});

describe('characters with one traditional form', () => {
  it('fixes one left in the middle of traditional prose', () => {
    const result = toTraditional('她在門口掛一个舊鈴鐺');

    expect(result.text).toBe('她在門口掛一個舊鈴鐺');
    expect(result.changed).toEqual([{ at: 6, had: '个', wanted: '個', certainty: 'sure' }]);
    expect(result.held).toEqual([]);
  });

  it('leaves clean traditional prose exactly as it was', () => {
    const clean = '皇后在台北的公里數只有天干地支的表面系統，茶几後面是松樹與山谷。';
    const result = toTraditional(clean);

    expect(result.text).toBe(clean);
    expect(result.changed).toEqual([]);
  });

  it.each([
    ['说话', '說話'], ['钱银', '錢銀'], ['红线', '紅線'], ['财货', '財貨'], ['转轮', '轉輪'],
    ['问间', '問間'], ['骑马', '騎馬'], ['鸡鸭', '雞鴨'], ['鱼鲜', '魚鮮'], ['观见', '觀見'],
    ['饭饮', '飯飲'], ['围韩', '圍韓'], ['龙笼', '龍籠'], ['齐剂', '齊劑'],
  ])('covers the radical families: %s', (simplified, traditional) => {
    expect(text(simplified)).toBe(traditional);
  });

  it.each([
    ['墙', '牆'], ['强', '強'], ['陕', '陝'], ['鉴定', '鑑定'], ['鱼钩', '魚鉤'], ['鲜艳', '鮮豔'],
  ])('uses the form Taiwan writes: %s', (simplified, traditional) => {
    expect(text(simplified)).toBe(traditional);
  });
});

describe('characters that are two words in traditional', () => {
  it.each([
    ['头发', '頭髮'], ['发现', '發現'], ['長发', '長髮'], ['成長发育', '成長發育'],
    ['重复', '重複'], ['恢复', '恢復'], ['反复', '反覆'],
    ['日历', '日曆'], ['历史', '歷史'],
    ['词汇', '詞彙'], ['汇合', '匯合'],
    ['标签', '標籤'], ['签名', '簽名'],
    ['尽管', '儘管'], ['尽頭', '盡頭'],
    ['叮当', '叮噹'], ['当然', '當然'],
    ['饭团', '飯糰'], ['团體', '團體'],
    ['酒坛', '酒罈'], ['祭坛', '祭壇'],
    ['纤夫', '縴夫'], ['纤細', '纖細'],
    ['胡须', '胡鬚'], ['必须', '必須'], ['必须根據', '必須根據'],
    ['饥荒', '饑荒'], ['饥餓', '飢餓'],
    ['赞助', '贊助'], ['稱赞', '稱讚'],
    ['裙摆', '裙襬'], ['摆放', '擺放'],
    ['苏醒', '甦醒'], ['苏州', '蘇州'],
    ['收获', '收穫'], ['获得', '獲得'],
    ['钟愛', '鍾愛'], ['钟聲', '鐘聲'],
    ['恶心', '噁心'], ['邪恶', '邪惡'],
    ['心脏', '心臟'], ['弄脏', '弄髒'],
    ['加仑', '加侖'], ['拿破仑', '拿破崙'],
  ])('reads the neighbours: %s', (simplified, traditional) => {
    const result = toTraditional(simplified);

    expect(result.text).toBe(traditional);
    // However good the guess, it is a guess, and the reader is told.
    expect(result.changed.some((change) => change.certainty === 'guessed')).toBe(true);
  });
});

describe('characters a card might mean', () => {
  // Every one of these is also an old character, and a card with a taste for
  // the arcane writes 气 on purpose.
  it('converts them, and never without saying so', () => {
    const result = toTraditional('他听見空气裡有极細的聲音');

    expect(result.text).toBe('他聽見空氣裡有極細的聲音');
    expect(result.changed.map((change) => change.certainty)).toEqual(Array(3).fill('archaic'));
  });

  it('leaves one the original has as well', () => {
    const result = toTraditional('「气」之術士听見了', { source: 'The mage of 「气」 heard it.' });

    expect(result.text).toBe('「气」之術士聽見了');
    expect(result.held).toEqual([{ had: '气', wanted: '氣', why: 'source' }]);
  });

  it('does not take a simplified original as meaning it', () => {
    const source = '她从小就喜欢读书，长大以后听见图书馆的声音。';
    expect(text('她听見了', { source })).toBe('她聽見了');
  });

  it('leaves them in a name, where they would be meant, and fixes the rest', () => {
    expect(traditionalName('极恶圣剑', '繁體中文')).toBe('极惡聖劍');
  });
});

describe('what it does not touch', () => {
  it('leaves words that are already correct, simplified-looking or not', () => {
    for (const word of ['生活拮据', '複姓万俟', '胜肽保養品', '党項人']) {
      expect(toTraditional(word)).toMatchObject({ text: word, changed: [], held: [] });
    }
  });

  it('never rewrites 祢, which addresses a god', () => {
    expect(text('願祢的旨意')).toBe('願祢的旨意');
  });

  it('leaves macros, tags and code, which something else reads', () => {
    const input = '他说：{{getvar::对话}} <状态 类="坏">开心</状态> `变量` \n```\n对话\n```\n说';
    expect(text(input)).toBe(
      '他說：{{getvar::对话}} <状态 类="坏">開心</状态> `变量` \n```\n对话\n```\n說',
    );
  });

  it('sees into a macro inside a macro', () => {
    expect(text('{{random::{{getvar::对话}}::变量}}这')).toBe('{{random::{{getvar::对话}}::变量}}這');
  });

  it('says so when the markup it left is something the model wrote', () => {
    // Text a reader will see, sitting where this must not rewrite it.
    const { held } = toTraditional('{{random:开心,sad}}', { source: '{{random:happy,sad}}' });
    expect(held).toEqual([{ had: '开', wanted: '開', why: 'markup' }]);
  });

  it('says nothing about markup that came from the card itself', () => {
    const { held } = toTraditional('<状态>好</状态>', { source: '<状态>fine</状态>' });
    expect(held).toEqual([]);
  });

  it('leaves a term kept in the source language, silently', () => {
    const glossary = [term({ source: '来栖', keepOriginal: true })];
    expect(toTraditional('来栖过来了', { glossary })).toMatchObject({
      text: '来栖過來了',
      held: [],
    });
  });

  it('leaves a 譯名 somebody typed, and points at it', () => {
    // The glossary is their decision. Rewriting it here would make the prose
    // disagree with the term that was pinned into the prompt.
    const glossary = [term({ source: 'order', target: '圣团', origin: 'manual' })];
    const result = toTraditional('圣团的圣人', { glossary });

    expect(result.text).toBe('圣团的聖人');
    expect(result.held.map((h) => [h.had, h.why])).toEqual([['圣', 'glossary'], ['团', 'glossary']]);
  });
});

describe('a Japanese original', () => {
  it('only points at a character the original has too', () => {
    // 来 may be a name left as it was, or a slip. Nothing here can tell which.
    const result = toTraditional('来栖说话了', { source: '来栖はそう言った' });

    expect(result.text).toBe('来栖說話了');
    expect(result.held).toEqual([{ had: '来', wanted: '來', why: 'source' }]);
  });

  it('does not hold back for a Chinese original', () => {
    expect(text('这个学生', { source: '这个学生来了' })).toBe('這個學生');
  });
});

describe('a section that came back in simplified', () => {
  it('is converted and marked as such', () => {
    const result = toTraditional('她从小就喜欢读书，长大以后进入图书馆工作，认识了许多爱书的人。');
    expect(result.text).toBe('她從小就喜歡讀書，長大以后進入圖書館工作，認識了許多愛書的人。');
    expect(result.wholesale).toBe(true);
  });

  it('is not what one or two slips look like', () => {
    expect(toTraditional('她從小就喜歡读书，長大後進入圖書館工作。').wholesale).toBe(false);
  });
});

describe('the table', () => {
  const table = simplifiedTable();

  it('never lists a character that is valid traditional Chinese', () => {
    // Converting 皇后 to 皇後 is worse than missing any number of slips.
    for (const char of '后台里只干面表系制划松谷丑斗几卜云舍借折布采志克困御秋杰庄丰夸准向游栖祢') {
      expect(table.has(char)).toBe(false);
    }
  });

  it('maps every entry to a different character', () => {
    for (const [simplified, traditional] of table) {
      expect(simplified).not.toBe(traditional);
      expect(simplified).toHaveLength(1);
      expect(traditional).toHaveLength(1);
    }
  });

  it('settles in one pass, so converting twice changes nothing', () => {
    for (const traditional of table.values()) {
      expect(toTraditional(traditional).text).toBe(traditional);
    }
  });

  it('is large enough to be worth calling a table', () => {
    expect(table.size).toBeGreaterThan(2000);
  });
});
