/**
 * The glossary logic, exercised on cards assembled by hand so each rule is
 * visible in the test that covers it.
 *
 * The rules that matter most are the ones that decide whether a translated
 * lorebook entry still fires — `translatedKeysFor` — and the ones that stop a
 * later AI pass from quietly overwriting somebody's own wording — `mergeTerms`.
 */

import { describe, expect, it } from 'vitest';

import {
  CardFields,
  LorebookEntry,
  createEmptyCard,
  createEmptyLorebookEntry,
} from '../src/card';
import {
  GlossaryTerm,
  cardSections,
  duplicateTargets,
  keysWithoutTerms,
  mergeTerms,
  namesToSettle,
  parseSectionPath,
  scanUsage,
  simplifiedTargets,
  sectionGroup,
  seedTerms,
  termsInText,
  translatedKeysFor,
  unappliedTerms,
} from '../src/glossary';

function card(overrides: Partial<CardFields> = {}): CardFields {
  return { ...createEmptyCard().fields, ...overrides };
}

function lore(entries: Partial<LorebookEntry>[]): CardFields['character_book'] {
  return {
    name: '',
    extensions: {},
    entries: entries.map((entry, i) => ({ ...createEmptyLorebookEntry(i), ...entry })),
  };
}

function term(partial: Partial<GlossaryTerm> & { source: string }): GlossaryTerm {
  return {
    target: '',
    aliases: [],
    kind: 'other',
    origin: 'ai',
    locked: false,
    keepOriginal: false,
    ...partial,
  };
}

const paths = (fields: CardFields) => cardSections(fields).map((section) => section.path);

describe('cardSections', () => {
  it('skips empty fields', () => {
    expect(paths(card({ name: 'Kaelen', description: 'x', scenario: '   ' }))).toEqual([
      'name',
      'description',
    ]);
  });

  it('treats the nickname as a section, so it can be translated at all', () => {
    // It was seeded as a term from the beginning but never read as a section,
    // so it could not be translated and the term it seeded sat at zero
    // occurrences forever.
    const fields = card({ name: 'Kaelen', nickname: 'The Ashen' });

    expect(paths(fields)).toContain('nickname');
    expect(parseSectionPath('nickname')).toEqual({ kind: 'field', key: 'nickname' });
    expect(scanUsage(fields, [term({ source: 'The Ashen' })])[0].total).toBe(1);
  });

  it('leaves a card with no nickname alone', () => {
    expect(paths(card({ name: 'Kaelen' }))).not.toContain('nickname');
  });

  it('uses the same path keys as the translation UI', () => {
    const fields = card({
      description: 'd',
      alternate_greetings: ['a', '', 'c'],
      character_book: lore([{ content: 'one' }, { content: 'two' }]),
    });
    // the translation flow tracks status under exactly these keys.
    expect(paths(fields)).toEqual(['description', 'greeting:0', 'greeting:2', 'lore:0', 'lore:1']);
  });

  it('labels a lore section by its comment, falling back to its first key', () => {
    const fields = card({
      character_book: lore([
        { content: 'x', comment: '長老設定', keys: ['Elder'] },
        { content: 'y', keys: ['Ashfall Keep'] },
        { content: 'z' },
      ]),
    });
    const labels = cardSections(fields).map((section) => section.label);
    expect(labels).toEqual(['世界書 #1（長老設定）', '世界書 #2（Ashfall Keep）', '世界書 #3']);
  });
});

describe('parseSectionPath', () => {
  it('round-trips every path cardSections hands out', () => {
    // The two halves of the path grammar have to agree, or a translated field
    // would be written back to nowhere.
    const fields = card({
      name: 'n',
      description: 'd',
      creator_notes: 'c',
      system_prompt: 's',
      post_history_instructions: 'p',
      alternate_greetings: ['a', 'b'],
      character_book: lore([{ content: 'x' }, { content: 'y' }]),
    });

    for (const section of cardSections(fields)) {
      expect(parseSectionPath(section.path)).not.toBeNull();
    }
  });

  it('resolves each kind of path', () => {
    expect(parseSectionPath('description')).toEqual({ kind: 'field', key: 'description' });
    expect(parseSectionPath('greeting:2')).toEqual({ kind: 'greeting', index: 2 });
    expect(parseSectionPath('lore:0')).toEqual({ kind: 'lore', index: 0 });
  });

  it.each(['tags', 'extensions', 'greeting', 'greeting:', 'greeting:x', 'lore:1:keys', ''])(
    'rejects %p',
    (path) => {
      expect(parseSectionPath(path)).toBeNull();
    },
  );
});

describe('seedTerms', () => {
  it('takes the name, the nickname and every lorebook key for free', () => {
    const fields = card({
      name: 'Kaelen',
      nickname: 'Kael',
      character_book: lore([
        { keys: ['Grand Maiden Elder'], secondary_keys: ['Ashfall Keep'] },
        { keys: ['Emberwright'] },
      ]),
    });

    expect(seedTerms(fields).map((t) => t.source)).toEqual([
      'Kaelen',
      'Kael',
      'Grand Maiden Elder',
      'Ashfall Keep',
      'Emberwright',
    ]);
  });

  it('marks where each seed came from and leaves it undecided', () => {
    const seeded = seedTerms(card({ name: 'Kaelen', character_book: lore([{ keys: ['Keep'] }]) }));
    expect(seeded[0]).toEqual(term({ source: 'Kaelen', kind: 'person', origin: 'name' }));
    expect(seeded[1]).toEqual(term({ source: 'Keep', origin: 'lore-key' }));
  });

  it('skips keys that are genuinely patterns', () => {
    const fields = card({
      character_book: lore([
        { keys: ['^(the )?elders?$', 'stone|rock', '/ash.*/i'], use_regex: true },
        { keys: ['Emberwright'] },
      ]),
    });
    expect(seedTerms(fields).map((t) => t.source)).toEqual(['Emberwright']);
  });

  it('keeps plain keys on an entry whose regex flag is set', () => {
    // A real card had use_regex on all twenty entries while every key was an
    // ordinary word. Skipping on the flag alone lost the lot.
    const fields = card({
      character_book: lore([
        { keys: ['silver compass', 'observatory', 'keepers'], use_regex: true },
        { keys: ['C.H.I.P.'], use_regex: true },
      ]),
    });
    expect(seedTerms(fields).map((t) => t.source)).toEqual([
      'silver compass',
      'observatory',
      'keepers',
      'C.H.I.P.',
    ]);
  });

  it('takes a slashed key for a pattern on any entry', () => {
    const fields = card({ character_book: lore([{ keys: ['/ash.*/i', 'and/or', 'Elder'] }]) });
    expect(seedTerms(fields).map((t) => t.source)).toEqual(['and/or', 'Elder']);
  });

  it('keeps a key with brackets when the entry is not a regex entry', () => {
    const fields = card({ character_book: lore([{ keys: ['Elder (Grand)'] }]) });
    expect(seedTerms(fields).map((t) => t.source)).toEqual(['Elder (Grand)']);
  });

  it('skips macros and keys with no letters', () => {
    const fields = card({
      character_book: lore([{ keys: ['{{char}}', '{{user}}', '123', '---', '  ', 'Elder'] }]),
    });
    expect(seedTerms(fields).map((t) => t.source)).toEqual(['Elder']);
  });

  it('deduplicates keys that differ only in case', () => {
    const fields = card({
      character_book: lore([{ keys: ['Elder', 'elder'] }, { keys: ['ELDER'] }]),
    });
    expect(seedTerms(fields)).toHaveLength(1);
  });

  it('ignores tags, which classify the card rather than describe its world', () => {
    expect(seedTerms(card({ tags: ['fantasy', 'NSFW'] }))).toEqual([]);
  });
});

describe('sectionGroup', () => {
  it('separates the parts a translation can quietly break', () => {
    // `name` feeds every {{char}}; the directives are written for the model.
    expect(sectionGroup('name')).toBe('name');
    expect(sectionGroup('system_prompt')).toBe('directives');
    expect(sectionGroup('post_history_instructions')).toBe('directives');
    expect(sectionGroup('creator_notes')).toBe('notes');
    expect(sectionGroup('description')).toBe('core');
    expect(sectionGroup('mes_example')).toBe('core');
    expect(sectionGroup('greeting:3')).toBe('greetings');
    expect(sectionGroup('lore:12')).toBe('lore');
  });

  it('covers every path cardSections produces', () => {
    const fields = card({
      name: 'n',
      description: 'd',
      creator_notes: 'c',
      system_prompt: 's',
      post_history_instructions: 'p',
      alternate_greetings: ['a'],
      character_book: lore([{ content: 'x' }]),
    });
    for (const section of cardSections(fields)) {
      expect(sectionGroup(section.path)).toBeTruthy();
    }
  });
});

describe('scanUsage', () => {
  const fields = card({
    description: 'The Grand Maiden Elder rules. The Grand Maiden Elder is old.',
    first_mes: 'Welcome to Ashfall Keep.',
    character_book: lore([{ keys: ['Emberwright'], content: 'A guild in Ashfall Keep.' }]),
  });

  it('carries the context the naming pass was given', () => {
    // The same entry title and snippet the model is shown. Read
    // in the glossary UI they are what lets somebody judge a 譯名 without
    // already knowing the card: a word with an ordinary everyday sense is only
    // obviously right or wrong next to the entry it keys.
    const fields = card({
      description: 'The ember is carried from the forge at first light.',
      character_book: lore([{ keys: ['ember'], comment: 'Emberwright', content: 'x' }]),
    });

    const [ember] = scanUsage(fields, [term({ source: 'ember' })]);

    expect(ember.entryTitle).toBe('Emberwright');
    expect(ember.snippet).toContain('carried from the forge');
    expect(ember.hits[0].label).toBe('角色描述');
  });

  it('quotes the term from the entry it keys, not from wherever it first appears', () => {
    // The shape that sent this: a term whose first occurrence was a status
    // listing naming the word without using it, which tells the reader nothing,
    // while the entry it keys says what the word is in its opening line.
    const fields = card({
      first_mes: '► Ashfall Keep [ON]  ► Emberwright [ON]  ► Grand Maiden Elder [ON]',
      character_book: lore([
        {
          keys: ['Emberwright'],
          comment: '長老設定',
          content: 'The Emberwright is a guild of smiths, not a single person.',
        },
      ]),
    });

    const [ember] = scanUsage(fields, [term({ source: 'Emberwright' })]);

    expect(ember.snippet).toContain('guild of smiths');
    expect(ember.snippet).not.toContain('[ON]');
  });

  it('quotes the word itself before a longer one it is part of', () => {
    const fields = card({
      description: 'Kaelen is a baker who hates bread.',
      scenario: 'Kael is the king.',
    });
    const [kael] = scanUsage(fields, [term({ source: 'Kael' })]);
    expect(kael.snippet).toBe('Kael is the king.');
  });

  it('quotes a plural, and part of a word when there is nothing better', () => {
    const fields = card({
      description: 'Parasitesque things.',
      personality: 'The parasites ride inside machines.',
      scenario: 'Kaelen is a baker.',
    });
    const [parasite, kael] = scanUsage(fields, [
      term({ source: 'parasite' }),
      term({ source: 'Kael' }),
    ]);
    expect(parasite.snippet).toBe('The parasites ride inside machines.');
    expect(kael.snippet).toBe('Kaelen is a baker.');
  });

  it('quotes an alias when that is all the card uses', () => {
    const fields = card({ description: 'The old bell ringer sleeps.' });
    const [tamsin] = scanUsage(fields, [
      term({ source: 'Tamsin Vale', aliases: ['bell ringer'] }),
    ]);
    expect(tamsin.snippet).toBe('The old bell ringer sleeps.');
  });

  it('leaves the context out when the card cannot supply it', () => {
    // A key on two entries names neither, and a term nothing mentions has no
    // first occurrence to quote. Both are absent rather than guessed at.
    const fields = card({
      character_book: lore([
        { keys: ['observatory'], comment: 'The Guild', content: 'a' },
        { keys: ['observatory'], comment: 'The Observatory', content: 'b' },
      ]),
    });

    const [shared, absent] = scanUsage(fields, [
      term({ source: 'observatory' }),
      term({ source: 'Emberwright' }),
    ]);

    expect(shared.entryTitle).toBeUndefined();
    expect(absent.snippet).toBeUndefined();
  });
  it('reports each section a term appears in, with counts', () => {
    const [elder, keep] = scanUsage(fields, [
      term({ source: 'Grand Maiden Elder' }),
      term({ source: 'Ashfall Keep' }),
    ]);

    // Compared on path and count: the label beside them is the section's own,
    // asserted where it is the point rather than in every usage test.
    const where = (usage: { hits: { path: string; count: number }[] }) =>
      usage.hits.map(({ path, count }) => ({ path, count }));

    expect(where(elder)).toEqual([{ path: 'description', count: 2 }]);
    expect(elder.total).toBe(2);
    expect(where(keep)).toEqual([
      { path: 'first_mes', count: 1 },
      { path: 'lore:0', count: 1 },
    ]);
  });

  it('does not count a lorebook key as an occurrence of itself', () => {
    // Otherwise every seeded term would look used whether or not any prose
    // mentions it.
    const [ember] = scanUsage(fields, [term({ source: 'Emberwright' })]);
    expect(ember.total).toBe(0);
  });

  it('counts aliases too', () => {
    const [elder] = scanUsage(fields, [
      term({ source: 'Grand Maiden Elder', aliases: ['Ashfall Keep'] }),
    ]);
    // Two of the source term in description, one alias each in first_mes and lore:0.
    expect(elder.hits.map(({ path, count }) => ({ path, count }))).toEqual([
      { path: 'description', count: 2 },
      { path: 'first_mes', count: 1 },
      { path: 'lore:0', count: 1 },
    ]);
    expect(elder.total).toBe(4);
  });

  it('is case-insensitive', () => {
    const [keep] = scanUsage(card({ description: 'ashfall KEEP' }), [term({ source: 'Ashfall Keep' })]);
    expect(keep.total).toBe(1);
  });
});

describe('term matching', () => {
  const present = (text: string, source: string, aliases: string[] = []) =>
    termsInText(text, [term({ source, aliases })]).length === 1;

  it('respects word boundaries in space-separated scripts', () => {
    expect(present('Kaelen walked in.', 'Kael')).toBe(false);
    expect(present('Kael walked in.', 'Kael')).toBe(true);
    expect(present('"Kael!" she said.', 'Kael')).toBe(true);
  });

  it('matches CJK by substring, where boundaries do not exist', () => {
    expect(present('聖女長老走了進來。', '聖女長老')).toBe(true);
    expect(present('他向聖女長老行禮', '聖女長老')).toBe(true);
  });

  it('treats regex metacharacters in a term as literal text', () => {
    expect(present('The C.H.I.P. unit.', 'C.H.I.P.')).toBe(true);
    expect(present('The CxHxIxPx unit.', 'C.H.I.P.')).toBe(false);
    expect(present('Elder (Grand) spoke.', 'Elder (Grand)')).toBe(true);
  });

  it('returns only the terms a text actually contains', () => {
    const terms = [term({ source: 'Kaelen' }), term({ source: 'Ashfall Keep' })];
    expect(termsInText('Kaelen went home.', terms).map((t) => t.source)).toEqual(['Kaelen']);
  });
});

describe('a word two terms lay claim to', () => {
  // As cards saved before `mergeTerms` kept them apart still have it.
  const own = term({ source: 'Tamsin', target: '塔姆辛' });
  const wide = term({ source: 'Tamsin Vane', target: '塔姆辛·范恩', aliases: ['Tamsin'] });
  const pair = term({ source: 'Tamsin & Rook', target: '塔姆辛與洛克', aliases: ['Tamsin', 'Rook'] });

  it('belongs to the term it is the source of', () => {
    const [first, second] = scanUsage(card({ description: 'Tamsin waits. Tamsin Vane.' }), [own, wide]);
    expect([first.total, second.total]).toEqual([2, 1]);
    expect(termsInText('Tamsin waits.', [own, wide])).toEqual([own]);
    for (const terms of [[own, wide], [wide, own]]) {
      expect(translatedKeysFor(['Tamsin'], terms)).toEqual(['塔姆辛']);
    }
  });

  it('is still an alias while it has no term of its own', () => {
    expect(termsInText('Tamsin waits.', [wide])).toEqual([wide]);
  });

  it('is never the pair it is half of', () => {
    expect(termsInText('Rook waits.', [pair])).toEqual([]);
    expect(unappliedTerms('Rook waits.', '洛克等著。', [pair])).toEqual([]);
    expect(termsInText('Tamsin & Rook wait.', [pair])).toEqual([pair]);

    const trio = term({ source: 'Tamsin, Rook and Fen', aliases: ['Tamsin', 'Fen'] });
    expect(termsInText('Tamsin and Fen wait.', [trio])).toEqual([]);
    const port = term({ source: 'Ellin, Northmark', aliases: ['Ellin'] });
    expect(termsInText('Back to Ellin.', [port])).toEqual([port]);
  });
});

describe('namesToSettle', () => {
  const [entry] = lore([{ keys: ['church', 'the blade', 'Baal'], content: '' }])!.entries;

  it('wants the open terms a section uses and the keys nobody has listed', () => {
    const terms = [term({ source: 'grail' }), term({ source: 'keep' }), term({ source: 'blade', aliases: ['the blade'] })];
    expect(namesToSettle('Her grail.', entry, terms).map((t) => t.source)).toEqual([
      'grail', 'blade', 'church', 'Baal',
    ]);
  });

  it('leaves out whatever is decided, and a blank term that was locked', () => {
    const terms = [
      term({ source: 'church', target: '教會' }),
      term({ source: 'blade', aliases: ['the blade'], locked: true }),
      term({ source: 'Baal', keepOriginal: true }),
    ];
    expect(namesToSettle('The church.', entry, terms)).toEqual([]);
  });
});

describe('mergeTerms', () => {
  it('lets AI fill in a blank translation', () => {
    const merged = mergeTerms(
      [term({ source: 'Ashfall Keep', origin: 'lore-key' })],
      [term({ source: 'Ashfall Keep', target: '燼落堡', origin: 'ai' })],
    );
    expect(merged[0].target).toBe('燼落堡');
    expect(merged[0].origin).toBe('ai');
  });

  it('does not let AI overwrite a translation somebody chose', () => {
    const merged = mergeTerms(
      [term({ source: 'Elder', target: '聖女長老', origin: 'manual' })],
      [term({ source: 'Elder', target: '大女長老', origin: 'ai' })],
    );
    expect(merged[0].target).toBe('聖女長老');
  });

  it('lets a person overwrite an AI translation', () => {
    const merged = mergeTerms(
      [term({ source: 'Elder', target: '大女長老', origin: 'ai' })],
      [term({ source: 'Elder', target: '聖女長老', origin: 'manual' })],
    );
    expect(merged[0].target).toBe('聖女長老');
  });

  it('never overwrites a locked term, whatever the authority', () => {
    const merged = mergeTerms(
      [term({ source: 'Elder', target: '聖女長老', origin: 'ai', locked: true })],
      [term({ source: 'Elder', target: '大女長老', origin: 'manual' })],
    );
    expect(merged[0].target).toBe('聖女長老');
    expect(merged[0].locked).toBe(true);
  });

  it('does not undo 保留原文 by seeding the same word again', () => {
    // Seeding happens at the start of every translation, so a merge that takes a
    // blank for an improvement would undo the decision every single time.
    const kept = term({ source: 'Baal', keepOriginal: true, origin: 'manual' });
    const seeded = mergeTerms([kept], [term({ source: 'Baal', origin: 'lore-key' })]);
    expect(seeded).toEqual([kept]);

    const named = mergeTerms([kept], [term({ source: 'Baal', target: '巴力', origin: 'ai' })]);
    expect(named[0]).toMatchObject({ keepOriginal: true, target: '' });
  });

  it('takes nothing from an incoming term nobody has decided', () => {
    const blank = term({ source: 'Keep', origin: 'manual' });
    expect(mergeTerms([blank], [term({ source: 'Keep', origin: 'lore-key' })])[0].origin).toBe(
      'manual',
    );
  });

  it('lists a name once, under whichever term had it first', () => {
    const vane = term({ source: 'Tamsin Vane', aliases: ['Tamsin'], origin: 'manual' });
    expect(mergeTerms([vane], [term({ source: 'tamsin' })])).toEqual([vane]);
    // One that has been decided says something the alias does not.
    expect(mergeTerms([vane], [term({ source: 'Tamsin', target: '塔姆辛' })])).toHaveLength(2);

    const tamsin = term({ source: 'Tamsin' });
    const [, added] = mergeTerms([tamsin], [{ ...vane, aliases: ['Tamsin', 'Miss Vane'] }]);
    expect(added.aliases).toEqual(['Miss Vane']);
    const [, met] = mergeTerms([tamsin, { ...vane, aliases: [] }], [vane]);
    expect(met.aliases).toEqual([]);
  });

  it('takes the names in a pair for names, not for other ways to write the pair', () => {
    const pair = term({ source: 'Tamsin & Rook', aliases: ['Tamsin', 'Rook', 'the pair'] });
    const merged = mergeTerms([], [pair, term({ source: 'Tamsin' }), term({ source: 'Rook' })]);
    expect(merged.map((t) => [t.source, t.aliases])).toEqual([
      ['Tamsin & Rook', ['the pair']],
      ['Tamsin', []],
      ['Rook', []],
    ]);
  });

  it('unions aliases and keeps the more specific kind', () => {
    const merged = mergeTerms(
      [term({ source: 'Elder', aliases: ['the Elder'], kind: 'other' })],
      [term({ source: 'Elder', aliases: ['the Elder', 'Elders'], kind: 'title' })],
    );
    expect(merged[0].aliases).toEqual(['the Elder', 'Elders']);
    expect(merged[0].kind).toBe('title');
  });

  it('matches on the source case-insensitively but keeps the original spelling', () => {
    const merged = mergeTerms(
      [term({ source: 'Ashfall Keep' })],
      [term({ source: 'ashfall keep', target: '燼落堡' })],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe('Ashfall Keep');
    expect(merged[0].target).toBe('燼落堡');
  });

  it('appends unknown terms without disturbing the existing order', () => {
    const merged = mergeTerms(
      [term({ source: 'A' }), term({ source: 'B' })],
      [term({ source: 'B', target: 'b' }), term({ source: 'C' })],
    );
    expect(merged.map((t) => t.source)).toEqual(['A', 'B', 'C']);
  });

  it('ignores incoming terms with no source', () => {
    expect(mergeTerms([term({ source: 'A' })], [term({ source: '  ' })])).toHaveLength(1);
  });
});

describe('duplicateTargets', () => {
  it('reports two terms sharing one translation', () => {
    const found = duplicateTargets([
      term({ source: 'Elder', target: '長老' }),
      term({ source: 'Elder Council', target: '長老' }),
      term({ source: 'Keep', target: '堡' }),
    ]);
    expect(found).toEqual([{ target: '長老', sources: ['Elder', 'Elder Council'] }]);
  });

  it('ignores undecided and kept-original terms', () => {
    expect(
      duplicateTargets([
        term({ source: 'A' }),
        term({ source: 'B' }),
        term({ source: 'C', target: 'x', keepOriginal: true }),
        term({ source: 'D', target: 'x', keepOriginal: true }),
      ]),
    ).toEqual([]);
  });
});

describe('simplifiedTargets', () => {
  const zhTW = '繁體中文';

  it('catches a simplified character somebody typed into a 譯名', () => {
    // The real slip: 蛻變 typed as 蜕變 is caught by the script check on the
    // model's prose but never on the glossary, where it does the most damage.
    const found = simplifiedTargets([term({ source: 'order', target: '圣团' })], zhTW);
    expect(found).toEqual([
      {
        source: 'order',
        target: '圣团',
        found: [
          { had: '圣', wanted: '聖' },
          { had: '团', wanted: '團' },
        ],
      },
    ]);
  });

  it('points at an old character in a name, which is left for its owner to judge', () => {
    expect(simplifiedTargets([term({ source: 'qi', target: '真气' })], zhTW)[0].found).toEqual([
      { had: '气', wanted: '氣' },
    ]);
  });

  it('leaves clean translations, blanks and kept-original terms alone', () => {
    expect(
      simplifiedTargets(
        [
          term({ source: 'guild', target: '行會' }),
          term({ source: 'kassia' }),
          term({ source: 'Baal', target: '巴力', keepOriginal: true }),
        ],
        zhTW,
      ),
    ).toEqual([]);
  });

  it('inherits the exceptions list, so 皇后 is not an error', () => {
    expect(simplifiedTargets([term({ source: 'empress', target: '皇后' })], zhTW)).toEqual([]);
  });

  it('says nothing when the target language is not traditional', () => {
    expect(simplifiedTargets([term({ source: 'order', target: '圣团' })], '简体中文')).toEqual([]);
  });
});

describe('unappliedTerms', () => {
  const terms = [
    term({ source: 'Grand Maiden Elder', target: '聖女長老' }),
    term({ source: 'Kaelen', keepOriginal: true }),
    term({ source: 'Emberwright' }),
  ];

  it('reports a term the translation failed to honour', () => {
    const missed = unappliedTerms(
      'The Grand Maiden Elder greeted Kaelen.',
      '大女長老向 Kaelen 問好。',
      terms,
    );
    expect(missed.map((t) => t.source)).toEqual(['Grand Maiden Elder']);
  });

  it('reports nothing when the agreed names were used', () => {
    expect(
      unappliedTerms('The Grand Maiden Elder greeted Kaelen.', '聖女長老向 Kaelen 問好。', terms),
    ).toEqual([]);
  });

  it('flags a kept-original term that got translated anyway', () => {
    const missed = unappliedTerms('Kaelen arrived.', '凱倫抵達了。', terms);
    expect(missed.map((t) => t.source)).toEqual(['Kaelen']);
  });

  it('says nothing about terms that are still undecided', () => {
    expect(unappliedTerms('Emberwright rose.', '某某會崛起了。', terms)).toEqual([]);
  });

  it('says nothing about terms the source never used', () => {
    expect(unappliedTerms('A quiet day.', '平靜的一天。', terms)).toEqual([]);
  });
});

describe('translatedKeysFor', () => {
  const terms = [
    term({ source: 'Grand Maiden Elder', target: '聖女長老', aliases: ['the Elder'] }),
    term({ source: 'Kaelen', target: '凱倫', keepOriginal: true }),
    term({ source: 'Emberwright' }),
  ];

  it('returns the agreed translation, which is what makes the entry fire', () => {
    // The key has to be the term as it appears in the translated text; taking
    // both from the glossary is the only thing that guarantees they agree.
    expect(translatedKeysFor(['Grand Maiden Elder'], terms)).toEqual(['聖女長老']);
  });

  it('resolves an alias to the same translation', () => {
    expect(translatedKeysFor(['the Elder'], terms)).toEqual(['聖女長老']);
  });

  it('matches a key case-insensitively and ignores surrounding space', () => {
    expect(translatedKeysFor(['  grand maiden elder '], terms)).toEqual(['聖女長老']);
  });

  it('adds nothing for kept-original, undecided or unknown keys', () => {
    expect(translatedKeysFor(['Kaelen', 'Emberwright', 'Something Else'], terms)).toEqual([]);
  });

  it('does not add a key the entry already has', () => {
    expect(translatedKeysFor(['Grand Maiden Elder', '聖女長老'], terms)).toEqual([]);
  });

  it('does not repeat itself when two keys share a translation', () => {
    expect(translatedKeysFor(['Grand Maiden Elder', 'the Elder'], terms)).toEqual(['聖女長老']);
  });
});

describe('keysWithoutTerms', () => {
  const terms = [
    term({ source: 'Grand Maiden Elder', target: '聖女長老', aliases: ['the Elder'] }),
    term({ source: 'Kaelen', target: '', keepOriginal: true }),
    term({ source: 'Emberwright' }),
  ];

  it('names the keys nobody has decided anything about', () => {
    // These are the only ones worth translating on their own: the glossary has
    // no opinion to contradict.
    expect(keysWithoutTerms(['Ashfall Keep', 'the Hollow'], terms)).toEqual([
      'Ashfall Keep',
      'the Hollow',
    ]);
  });

  it('leaves out a key whose term was deliberately kept in the source language', () => {
    // The distinction the whole function exists for. `translatedKeysFor` adds
    // nothing for Kaelen either, but for the opposite reason — translating it
    // anyway would undo somebody's decision.
    expect(keysWithoutTerms(['Kaelen'], terms)).toEqual([]);
  });

  it('leaves out a key the glossary knows but has not settled yet', () => {
    // Undecided is still an opinion in progress; the naming pass owns it.
    expect(keysWithoutTerms(['Emberwright'], terms)).toEqual([]);
  });

  it('recognises a term by its alias, and ignores case and space', () => {
    expect(keysWithoutTerms(['  the elder ', 'GRAND MAIDEN ELDER'], terms)).toEqual([]);
  });

  it('drops blanks and repeats', () => {
    expect(keysWithoutTerms(['Ashfall Keep', ' ', 'ashfall keep'], terms)).toEqual([
      'Ashfall Keep',
    ]);
  });

  it('treats every key as unclaimed when there is no glossary at all', () => {
    // The state a refused naming pass leaves you in, and the one where a
    // whole-card run used to add no keys whatsoever.
    expect(keysWithoutTerms(['Kaelen', 'Ashfall Keep'], [])).toEqual(['Kaelen', 'Ashfall Keep']);
  });
});
