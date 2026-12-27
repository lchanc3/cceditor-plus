/**
 * What became of one section, of which there are exactly five possibilities.
 *
 * The names here follow CONTEXT.md: 翻好了, 有疑慮, 沒翻到, 失敗, 沒輪到.
 */

import { describe, expect, it } from 'vitest';

import { Outcome, failure, judge, landedText } from '../src/ai/outcome';
import { ProviderError } from '../src/ai/types';

const zhTW = { targetLang: '繁體中文' };

const prose =
  'The Grand Maiden Elder rules from Ashfall Keep, and has done so for nine ' +
  'hundred years. No one now living remembers the name she was born under.';
const translated = '聖女長老自燼落堡統治，已歷九百年。如今在世的人裡，沒有誰記得她出生時的名字。';

describe('翻好了', () => {
  it('is a translation nothing was found wrong with', () => {
    expect(judge(prose, translated, zhTW)).toEqual({ kind: 'done', text: translated, converted: 0 });
  });

  it('still is when simplified characters were put right, and counts them', () => {
    const outcome = judge(prose, translated.replace('聖女長老', '圣女长老'), zhTW);
    expect(outcome).toEqual({ kind: 'done', text: translated, converted: 2 });
  });

  it('leaves the characters alone when traditional was not asked for', () => {
    expect(judge('A story.', '这个故事', { targetLang: '简体中文' })).toEqual({
      kind: 'done',
      text: '这个故事',
      converted: 0,
    });
  });

  it('is what a section with nothing to translate gets for coming back the same', () => {
    // A stat line or a bare macro is identical because that is the correct
    // translation of it.
    for (const text of ['{{char}}', '[Stats]\nHP 100 / SP 100']) {
      expect(judge(text, text, zhTW).kind).toBe('done');
    }
  });
});

describe('有疑慮', () => {
  const doubts = (source: string, answer: string) => {
    const outcome = judge(source, answer, zhTW);
    return outcome.kind === 'doubtful' ? outcome.issues : [];
  };

  it('is written, with what was found', () => {
    const outcome = judge('Hello {{char}}!', '哈囉！', zhTW);

    expect(outcome).toMatchObject({ kind: 'doubtful', text: '哈囉！' });
    expect(landedText(outcome)).toBe('哈囉！');
  });

  it('covers a character that was converted on a guess, naming the word', () => {
    const [issue] = doubts('She has short hair.', '她有一頭短发。');

    expect(issue.kind).toBe('script');
    expect(issue.message).toContain('发→髮');
    expect(issue.message).toContain('短髮');
  });

  it('covers a character that may have been meant', () => {
    const [issue] = doubts('He heard the wind.', '他听見了風聲。');
    expect(issue.message).toContain('听→聽');
    expect(issue.message).toContain('刻意');
  });

  it('covers a character left as it was because the Japanese original has it', () => {
    const [issue] = doubts('来栖はそう言った', '来栖這麼說了');
    expect(issue.message).toContain('来（繁體是 來）');
  });

  it('covers a section that came back in simplified as a whole', () => {
    const issues = doubts('She loved books.', '她从小就喜欢读书，长大后进入图书馆工作。');
    expect(issues.map((issue) => issue.kind)).toEqual(['script']);
    expect(issues[0].message).toContain('整段');
  });

  it('covers a section with only its heading translated', () => {
    const source = `[Ashfall Keep]\n${prose}`;
    expect(doubts(source, `【燼落堡】\n${prose}`).map((i) => i.kind)).toContain('untranslated');
  });
});

describe('沒翻到', () => {
  it('is the original handed back, in any language', () => {
    // Ten of one card's seventeen lorebook entries came back like this, and
    // every check on the text passed all of them.
    expect(judge(prose, prose, zhTW)).toEqual({ kind: 'echoed' });
    expect(judge(prose, `\n${prose}\n`, { targetLang: 'español' })).toEqual({ kind: 'echoed' });
  });

  it('is decided before anything is converted', () => {
    // Converting first would turn a refusal into something that looks translated.
    const source = '她从小就喜欢读书，长大以后进入图书馆工作，认识了许多爱书的人。';
    expect(judge(source, source, zhTW)).toEqual({ kind: 'echoed' });
  });

  it('writes nothing', () => {
    expect(landedText({ kind: 'echoed' })).toBeNull();
  });
});

describe('失敗 and 沒輪到', () => {
  const reasonOf = (outcome: Outcome) => ('reason' in outcome ? outcome.reason : undefined);

  it('tells the kinds of failure apart, since each wants a different fix', () => {
    const cases: [ProviderError, string][] = [
      [new ProviderError('擋下', { filtered: true }), 'filtered'],
      [new ProviderError('太長', { tooLong: true }), 'tooLong'],
      [new ProviderError('慢一點', { status: 429, retryable: true }), 'throttled'],
      [new ProviderError('金鑰無效', { status: 400 }), 'error'],
    ];
    for (const [error, reason] of cases) {
      expect(failure(error)).toEqual({ kind: 'failed', reason, message: error.message });
    }
  });

  it('does not call a cancellation a failure', () => {
    const outcome = failure(new DOMException('stop', 'AbortError'));
    expect(outcome.kind).toBe('unreached');
    expect(reasonOf(outcome)).toBe('cancelled');
  });
});
