/**
 * The first describe block is what went wrong on real cards translated through
 * this editor, and why these checks exist. The failures are real and the text is
 * not: this repository is public, and nobody's card belongs in it.
 */

import { describe, expect, it } from 'vitest';

import { checkTranslation, createTerm } from '../src/glossary';

const zhTW = { targetLang: '繁體中文' };
const kinds = (source: string, translated: string, options = zhTW) =>
  checkTranslation(source, translated, options).map((issue) => issue.kind);

describe('what went wrong on real cards', () => {
  it('catches the translator note the model wrote into the description', () => {
    const source = 'Patient and careful, she punctually winds the town clock.';
    const translated =
      '她有耐心又細心，每天 puntualmente（ puntualmente 應為 punctually 的筆誤，此處譯為「準時」）替鎮上的鐘上發條。';

    const issues = checkTranslation(source, translated, zhTW);
    const note = issues.find((issue) => issue.kind === 'note');
    expect(note).toBeDefined();
    expect(note?.excerpt).toContain('應為');
  });

  it('catches the extra {{user}} the model invented', () => {
    // Four in the source, five in the translation: the model replaced a pronoun
    // with a macro on its own initiative.
    const source = 'He met {{user}}. {{user}} fixed the clock. Trust {{user}}. Thanking {{user}} daily.';
    const translated =
      '他遇見了 {{user}}。因為他常向 {{user}} 請教。{{user}} 修好了鐘。信任 {{user}}。每天感謝 {{user}}。';

    const issue = checkTranslation(source, translated, zhTW).find((i) => i.kind === 'macro');
    expect(issue?.message).toContain('{{user}}');
    expect(issue?.message).toContain('多加了');
  });

  it('catches the characters the model destroyed', () => {
    // Two of the forty-nine that one run produced: a name's first character and
    // the middle of a word, in a lorebook entry every other check passed.
    const source = "The clock above the harbour belongs to Kassia.";
    const translated = '港口上方的�樓屬於�西亞。';

    const issue = checkTranslation(source, translated, zhTW).find((i) => i.kind === 'encoding');
    expect(issue?.message).toContain('2 個');
    expect(issue?.excerpt).toContain('西亞');
  });

  it('does not blame the translation for damage the source arrived with', () => {
    const damaged = 'The harbour clock of Kass�a.';
    expect(kinds(damaged, '凱西�的港口鐘樓。')).not.toContain('encoding');
  });

  it('passes what was fine', () => {
    // Macros and paragraph structure held throughout mes_example.
    const source = '{{user}}: You found the key.\n{{char}}: *She winds the clock.*\n— Really?';
    const translated = '{{user}}: 你找到鑰匙了。\n{{char}}: *她替鐘上發條。*\n— 真的嗎？';
    expect(checkTranslation(source, translated, zhTW)).toEqual([]);
  });
});

describe('macro checks', () => {
  it('reports a macro that vanished', () => {
    const issue = checkTranslation('Hello {{char}}!', '哈囉！', zhTW)[0];
    expect(issue.kind).toBe('macro');
    expect(issue.message).toContain('消失');
  });

  it('counts each macro separately', () => {
    expect(kinds('{{char}} {{user}}', '{{char}} {{char}}')).toEqual(['macro', 'macro']);
  });

  it('watches <START> as well', () => {
    // Same line count either side, so only the macro check should fire.
    expect(kinds('<START>\na', '開始\na')).toEqual(['macro']);
  });

  it('ignores case, the way the engine does', () => {
    expect(checkTranslation('{{Char}} said', '{{char}} 說', zhTW)).toEqual([]);
  });

  it('is not fooled by braces that are not macros', () => {
    expect(checkTranslation('a { b } c', 'a { b } c', zhTW)).toEqual([]);
  });
});

describe('structure check', () => {
  it('reports a changed paragraph count', () => {
    expect(kinds('a\nb\nc', '甲\n乙')).toEqual(['structure']);
  });

  it('ignores a trailing newline the output trim removed', () => {
    // `cleanOutput` strips surrounding whitespace from every translation, so
    // without this a source ending in a newline flagged every single section —
    // seventeen of eighteen lorebook entries on a real card, all spurious.
    expect(checkTranslation('a\nb\n', '甲\n乙', zhTW)).toEqual([]);
    expect(checkTranslation('\n\na\nb\n\n', '甲\n乙', zhTW)).toEqual([]);
  });

  it('still reports paragraphs that were actually merged', () => {
    expect(kinds('a\n\nb\n\nc', '甲 乙 丙')).toEqual(['structure']);
  });

  it('treats CRLF as one break, since SillyTavern rewrites line endings', () => {
    // A card that has been through SillyTavern comes back with CRLF throughout;
    // that is not a structural change.
    expect(checkTranslation('a\nb', '甲\r\n乙', zhTW)).toEqual([]);
  });
});

describe('translator note check', () => {
  it('leaves a note the author wrote alone', () => {
    // The pattern appears in the source too, so it is the card's own text.
    const source = '（原文為古語）The elder spoke.';
    const translated = '（原文為古語）長老開口了。';
    expect(kinds(source, translated)).toEqual([]);
  });

  it('reports at most one note per section', () => {
    const translated = '甲（應為乙）丙（此處譯為丁）';
    expect(kinds('a b', translated).filter((k) => k === 'note')).toHaveLength(1);
  });

  it('ignores ordinary parentheses', () => {
    expect(checkTranslation('Tamsin (18) smiled.', '塔姆辛（18 歲）笑了。', zhTW)).toEqual([]);
  });
});

describe('edge cases', () => {
  it('says nothing about an empty translation', () => {
    expect(checkTranslation('{{char}} hello', '', zhTW)).toEqual([]);
  });

  it('needs no target language', () => {
    expect(checkTranslation('{{char}}', '{{char}}')).toEqual([]);
  });
});

describe('kana in a Chinese translation', () => {
  const found = (source: string, translated: string, options: object = zhTW) =>
    checkTranslation(source, translated, options).filter((issue) => /假名/.test(issue.message));

  it('is a slip of the model, and is shown where it is', () => {
    const [issue] = found('She locks her own tower.', '她鎖上自己的の高塔。');
    expect(issue.message).toContain('己的の高塔');
  });

  it('is meant when the original has it, or a name in the glossary does', () => {
    expect(found('She bought さくら tea. ヽ(^o^)ノ', '她買了さくら茶。ヽ(^o^)ノ')).toEqual([]);
    const glossary = [createTerm({ source: 'Cherry Shop', target: '櫻の屋' })];
    expect(found('The Cherry Shop.', '櫻の屋。', { ...zhTW, glossary })).toEqual([]);
    expect(found('A book.', 'ほん', { targetLang: '日本語' })).toEqual([]);
  });
});

describe('a sibling the wrong way round', () => {
  const cast = 'Tamsin：女，30 歲，Rook 的姐姐。\nRook：男，27 歲，Tamsin 的弟弟。';
  const found = (source: string, translated: string, options: object = { ...zhTW, cast }) =>
    checkTranslation(source, translated, options).filter((issue) => issue.kind === 'kin');

  it('is held against who is who', () => {
    const [issue] = found('Rook left, but not his sister.', '魯克走了，留下他的妹妹。');
    expect(issue.message).toContain('姐姐');
    expect(issue.message).toContain('他的妹妹');
    expect(found('Her brother waits.', '她的哥哥在等。')).toHaveLength(1);
    expect(found('Rook left, but not his sister.', '魯克走了，留下他的姐姐。')).toEqual([]);
    expect(found('His sister.', '他的妹妹。', { ...zhTW, cast: 'Tamsin：Rook 的姊姊。' })).toHaveLength(1);
  });

  it('is nothing to go by when the card has one of each, or says which', () => {
    const both = `${cast}\nEllin：女，12 歲，Rook 的妹妹。`;
    expect(found('His sister waits.', '他的妹妹在等。', { ...zhTW, cast: both })).toEqual([]);
    expect(found('Fen has a little sister.', '芬有個妹妹。')).toEqual([]);
    expect(found('「お兄ちゃん！」', '「哥哥！」')).toEqual([]);
    expect(found('His sister waits.', '他的妹妹在等。', zhTW)).toEqual([]);
  });
});

describe('untranslated check', () => {
  const prose =
    'The Grand Maiden Elder rules from Ashfall Keep, and has done so for nine ' +
    'hundred years. No one now living remembers the name she was born under.';

  it('catches a section whose heading was translated and whose body was not', () => {
    const source = `[Ashfall Keep]\n${prose}`;
    expect(kinds(source, `【燼落堡】\n${prose}`)).toContain('untranslated');
  });

  it('leaves a real translation alone, names kept in the source language and all', () => {
    const translated =
      '聖女長老自燼落堡統治，已歷九百年。如今在世的人裡，沒有誰記得她出生時的名字。';
    expect(kinds(prose, translated)).not.toContain('untranslated');
  });

  it('does not judge a section too short to have prose in it', () => {
    // A stat line or a bare macro comes back identical because that is the
    // correct translation of it.
    expect(kinds('[Stats]\nHP 100 / SP 100', '[Stats]\nHP 100 / SP 100.')).not.toContain(
      'untranslated',
    );
    expect(kinds('{{char}}', '{{char}}')).not.toContain('untranslated');
  });

  it('catches one that went back to the original part of the way through', () => {
    // A real reply: the first part in Chinese, then the rest as it was written,
    // which left it a fifth Chinese and past the share alone.
    const rest =
      'Her brother keeps the gate, and has not spoken to her since the fire took the east wing. ' +
      'She writes to him every winter and has yet to get an answer.';
    const partly = `聖女長老自燼落堡統治，已歷九百年。如今在世的人裡，沒有誰記得她出生時的名字。${rest}`;
    expect(kinds(`${prose} ${rest}`, partly)).toContain('untranslated');
  });

  it('does not take what is not prose for something left untranslated', () => {
    const rule = 'color: red; margin: 0 auto; padding: 4px 8px; border: 1px solid black; display: grid;';
    const panel = `<div class="panel wide dark"><style>.panel { ${rule} } .panel b { ${rule} }</style>`;
    const translated = '聖女長老自燼落堡統治，已歷九百年。如今在世的人裡，沒有誰記得她出生時的名字。';
    expect(kinds(`${panel}\n${prose}</div>`, `${panel}\n${translated}</div>`)).not.toContain(
      'untranslated',
    );
  });

  it('sees a partly translated section only in 中文', () => {
    // Stated rather than worked around: the share half of this check reads Han
    // characters, so an English section returned in English is invisible to it.
    const es = { targetLang: 'español' };
    const partly = `【燼落堡】\n${prose}`;

    expect(kinds(prose, partly, es)).not.toContain('untranslated');
  });
});
