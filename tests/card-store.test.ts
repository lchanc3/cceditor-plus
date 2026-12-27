/**
 * The reducer, with the glossary rules that matter most:
 *
 * - the working copy and the copy on the card never drift apart, because
 *   whatever is in state is what a draft save and an export will carry;
 * - an AI pass fills blanks but never overwrites a decision;
 * - reopening a card restores the names it was translated with.
 */

import { describe, expect, it } from 'vitest';

import {
  CardModel,
  createEmptyCard,
  createEmptyLorebookEntry,
  normalizeCard,
} from '../src/card';
import {
  GLOSSARY_NAMESPACE,
  GlossaryTerm,
  createTerm,
  createTranslationMeta,
  readTranslationMeta,
} from '../src/glossary';
import {
  CardAction,
  CardState,
  cardReducer,
  createCardStore,
  lostByLeaving,
  openCard,
  renamedFrom,
  reopenDraft,
} from '../src/state/cardStore';

function run(state: CardState, ...actions: CardAction[]): CardState {
  return actions.reduce(cardReducer, state);
}

function loaded(model: CardModel = createEmptyCard()): CardState {
  return openCard({ model });
}

/** A card with a lorebook, so seeding has something to find. */
function worldCard(): CardModel {
  const model = createEmptyCard();
  model.fields.name = 'Kaelen';
  model.fields.description = 'The Grand Maiden Elder rules Ashfall Keep.';
  model.fields.character_book = {
    name: '',
    extensions: {},
    entries: [
      {
        ...createEmptyLorebookEntry(0),
        keys: ['Grand Maiden Elder'],
        content: 'She has ruled for eighty years.',
      },
      { ...createEmptyLorebookEntry(1), keys: ['Ashfall Keep'], content: 'A fortress of ash.' },
    ],
  };
  return model;
}

const terms = (state: CardState): GlossaryTerm[] => state.glossary.glossary;

/** The glossary as it would actually be exported, read back off the card. */
const onCard = (state: CardState) => readTranslationMeta(state.model.fields);

describe('glossary lives on the card', () => {
  it('starts empty and writes nothing into extensions', () => {
    const state = loaded();
    expect(state.glossary).toEqual(createTranslationMeta());
    expect(state.model.fields.extensions[GLOSSARY_NAMESPACE]).toBeUndefined();
  });

  it('mirrors every change onto the card', () => {
    const state = run(loaded(), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Ashfall Keep', target: '燼落堡' }),
    });

    // What a draft save and an export will carry has to match what the UI shows.
    expect(onCard(state)?.glossary).toEqual(state.glossary.glossary);
    expect(state.dirty).toBe(true);
  });

  it('restores the glossary when the card is loaded again', () => {
    const saved = run(loaded(), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Elder', target: '聖女長老', locked: true }),
    });

    const reopened = loaded(saved.model);
    expect(terms(reopened)).toEqual(terms(saved));
    expect(reopened.dirty).toBe(false);
  });

  it('survives a round trip through the exported JSON', async () => {
    const { buildCardJson } = await import('../src/card/write');
    const saved = run(loaded(worldCard()), { type: 'glossary.seed' }, {
      type: 'glossary.merge',
      terms: [createTerm({ source: 'Ashfall Keep', target: '燼落堡', origin: 'ai' })],
    });

    const reopened = loaded(normalizeCard(JSON.parse(buildCardJson(saved.model, 'max'))));
    expect(terms(reopened)).toEqual(terms(saved));
  });

  it('restores it from a draft too', () => {
    const saved = run(loaded(), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Elder', target: '聖女長老' }),
    });
    // A draft stores the model, so the glossary rides along with no extra work.
    const restored = reopenDraft({ model: saved.model });
    expect(terms(restored)).toEqual(terms(saved));
    // Nobody has exported it yet, or there would be no draft.
    expect(restored.dirty).toBe(true);
  });

  it('leaves other extensions alone', () => {
    const model = createEmptyCard();
    model.fields.extensions = { talkativeness: '0.5', fav: false };

    const state = run(loaded(model), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Elder', target: '長老' }),
    });

    expect(state.model.fields.extensions.talkativeness).toBe('0.5');
    expect(state.model.fields.extensions.fav).toBe(false);
  });

  it('removes the block from the card when cleared', () => {
    const state = run(
      loaded(),
      { type: 'glossary.addTerm', term: createTerm({ source: 'Elder', target: '長老' }) },
      { type: 'glossary.clear' },
    );

    expect(terms(state)).toEqual([]);
    expect(state.model.fields.extensions[GLOSSARY_NAMESPACE]).toBeUndefined();
  });

  it('follows the card when the extensions are replaced some other way', () => {
    const start = loaded();
    const named = run(start, {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Elder', target: '長老' }),
    });

    // Listing a term that no export or draft would carry is worse than losing it.
    const emptied = run(named, {
      type: 'setField',
      key: 'extensions',
      value: start.model.fields.extensions,
    });
    expect(terms(emptied)).toEqual([]);

    const back = run(emptied, {
      type: 'setField',
      key: 'extensions',
      value: named.model.fields.extensions,
    });
    expect(terms(back)).toEqual(terms(named));
  });

  it('keeps what is being typed as it is typed, though the card holds it trimmed', () => {
    const state = run(
      loaded(),
      { type: 'glossary.setStyleNotes', notes: '用書面語 ' },
      { type: 'setField', key: 'description', value: 'A mage.' },
    );
    expect(state.glossary.styleNotes).toBe('用書面語 ');
  });
});

describe('seeding and merging', () => {
  it('seeds from the name and the lorebook keys', () => {
    const state = run(loaded(worldCard()), { type: 'glossary.seed' });
    expect(terms(state).map((t) => t.source)).toEqual([
      'Kaelen',
      'Grand Maiden Elder',
      'Ashfall Keep',
    ]);
    expect(terms(state).every((t) => t.target === '')).toBe(true);
  });

  it('seeding twice adds nothing the second time', () => {
    const once = run(loaded(worldCard()), { type: 'glossary.seed' });
    const twice = run(once, { type: 'glossary.seed' });
    expect(terms(twice)).toEqual(terms(once));
  });

  it('lets an AI pass fill a blank translation', () => {
    const state = run(loaded(worldCard()), { type: 'glossary.seed' }, {
      type: 'glossary.merge',
      terms: [createTerm({ source: 'Ashfall Keep', target: '燼落堡', origin: 'ai' })],
    });

    expect(terms(state).find((t) => t.source === 'Ashfall Keep')?.target).toBe('燼落堡');
  });

  it('does not let an AI pass overwrite a translation somebody typed', () => {
    const state = run(
      loaded(worldCard()),
      { type: 'glossary.seed' },
      { type: 'glossary.patchTerm', index: 1, patch: { target: '聖女長老' } },
      {
        type: 'glossary.merge',
        terms: [createTerm({ source: 'Grand Maiden Elder', target: '大女長老', origin: 'ai' })],
      },
    );

    expect(terms(state)[1].target).toBe('聖女長老');
  });
});

describe('editing terms', () => {
  const seeded = () => run(loaded(worldCard()), { type: 'glossary.seed' });

  it('marks a translation somebody typed as theirs', () => {
    // Seeds arrive as `lore-key`; without this the next AI pass could outrank
    // a person's own wording.
    const state = run(seeded(), { type: 'glossary.patchTerm', index: 1, patch: { target: '聖女長老' } });
    expect(terms(state)[1].origin).toBe('manual');
  });

  it('does the same for a decision to keep the original', () => {
    const state = run(seeded(), {
      type: 'glossary.patchTerm',
      index: 0,
      patch: { keepOriginal: true },
    });
    expect(terms(state)[0].origin).toBe('manual');
  });

  it('leaves the origin alone for edits that are not decisions', () => {
    const state = run(seeded(), { type: 'glossary.patchTerm', index: 1, patch: { kind: 'title' } });
    expect(terms(state)[1].origin).toBe('lore-key');
    expect(terms(state)[1].kind).toBe('title');
  });

  it('respects an origin the caller gave explicitly', () => {
    const state = run(seeded(), {
      type: 'glossary.patchTerm',
      index: 1,
      patch: { target: '聖女長老', origin: 'import' },
    });
    expect(terms(state)[1].origin).toBe('import');
  });

  it('removes a term', () => {
    const state = run(seeded(), { type: 'glossary.removeTerm', index: 0 });
    expect(terms(state).map((t) => t.source)).toEqual(['Grand Maiden Elder', 'Ashfall Keep']);
  });

  it('keeps who is who on the card, and what is being typed as it is typed', () => {
    const state = run(loaded(), { type: 'glossary.setCast', cast: 'Mira：女。\n' });
    expect(onCard(state)?.cast).toBe('Mira：女。');
    expect(state.glossary.cast).toBe('Mira：女。\n');
  });

  it('keeps style notes and languages on the card', () => {
    const state = run(
      loaded(),
      { type: 'glossary.setStyleNotes', notes: '第二人稱用「你」。' },
      { type: 'glossary.setLangs', targetLang: '繁體中文' },
    );

    expect(onCard(state)?.styleNotes).toBe('第二人稱用「你」。');
    expect(onCard(state)?.targetLang).toBe('繁體中文');
  });
});

describe('lore.addKeyList', () => {
  const withEntry = () => loaded(worldCard());

  it('appends translated keys without replacing the originals', () => {
    const state = run(withEntry(), {
      type: 'lore.addKeyList',
      id: 'lore#0',
      field: 'keys',
      keys: ['聖女長老'],
    });

    expect(state.model.fields.character_book!.entries[0].keys).toEqual([
      'Grand Maiden Elder',
      '聖女長老',
    ]);
  });

  it('does not split on commas, which a translated term may contain', () => {
    const state = run(withEntry(), {
      type: 'lore.addKeyList',
      id: 'lore#0',
      field: 'keys',
      keys: ['長老, 大人'],
    });
    expect(state.model.fields.character_book!.entries[0].keys).toContain('長老, 大人');
  });

  it('skips keys the entry already has, and blank ones', () => {
    const state = run(withEntry(), {
      type: 'lore.addKeyList',
      id: 'lore#0',
      field: 'keys',
      keys: ['Grand Maiden Elder', '  ', '聖女長老'],
    });
    expect(state.model.fields.character_book!.entries[0].keys).toEqual([
      'Grand Maiden Elder',
      '聖女長老',
    ]);
  });

  it('adds one key however many times the list repeats it', () => {
    // What a real entry produced: keyed on `7 yo`, `7 year-old`, `7 years old`
    // and `age: 7`, every one of which translates to 七歲, and all four landed
    // because "not already present" was measured against the original keys only.
    const state = run(withEntry(), {
      type: 'lore.addKeyList',
      id: 'lore#0',
      field: 'keys',
      keys: ['七歲', '七歲', ' 七歲 ', '八歲'],
    });

    expect(state.model.fields.character_book!.entries[0].keys).toEqual([
      'Grand Maiden Elder',
      '七歲',
      '八歲',
    ]);
  });

  it('treats a key that differs only in case as one it already has', () => {
    const state = run(withEntry(), {
      type: 'lore.addKeyList',
      id: 'lore#0',
      field: 'keys',
      keys: ['grand maiden elder', 'Elder', 'elder'],
    });

    expect(state.model.fields.character_book!.entries[0].keys).toEqual([
      'Grand Maiden Elder',
      'Elder',
    ]);
  });

  it('still splits a raw string for the manual input box', () => {
    const state = run(withEntry(), {
      type: 'lore.addKeys',
      index: 1,
      field: 'secondary_keys',
      raw: '燼落堡, 灰堡',
    });
    expect(state.model.fields.character_book!.entries[1].secondary_keys).toEqual([
      '燼落堡',
      '灰堡',
    ]);
  });
});

/** The raw box under 進階. It holds on to old text for as long as somebody is typing in it. */
describe('editing the extensions by hand', () => {
  const start = () => {
    const model = createEmptyCard();
    model.fields.extensions = { talkativeness: '0.5', fav: true };
    return loaded(model);
  };
  const edit = (from: CardState, to: Record<string, unknown>): CardAction => ({
    type: 'extensions.edit',
    from: from.model.fields.extensions,
    to,
  });

  it('changes, adds and removes', () => {
    const before = start();
    const state = run(before, edit(before, { talkativeness: '0.9', world: 'Elsewhere' }));
    expect(state.model.fields.extensions).toEqual({ talkativeness: '0.9', world: 'Elsewhere' });
  });

  it('leaves alone whatever else changed in the meantime', () => {
    const before = start();
    const state = run(
      before,
      { type: 'glossary.addTerm', term: createTerm({ source: 'Elder', target: '長老' }) },
      edit(before, { talkativeness: '0.9', fav: true }),
    );
    expect(state.model.fields.extensions.talkativeness).toBe('0.9');
    expect(terms(state).map((term) => term.target)).toEqual(['長老']);
    expect(onCard(state)?.glossary).toEqual(terms(state));
  });

  it('is no edit when nothing in it was changed', () => {
    const before = start();
    expect(run(before, edit(before, { talkativeness: '0.5', fav: true }))).toBe(before);
  });

  it('can change the glossary too', () => {
    const before = run(start(), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Elder', target: '長老' }),
    });
    const state = run(before, edit(before, { talkativeness: '0.5', fav: true }));
    expect(terms(state)).toEqual([]);
  });
});

describe('what leaving the card would lose', () => {
  const typed: CardAction = { type: 'setField', key: 'description', value: 'A mage.' };
  const landed: CardAction = {
    type: 'section.landed',
    id: 'description',
    over: 'A mage.',
    source: 'A mage.',
    text: '一名法師。',
  };

  it('is nothing on a card that was only looked at', () => {
    expect(lostByLeaving(loaded())).toBeNull();
  });

  it('is the work, until it has been exported, and again once it is changed after that', () => {
    const state = run(loaded(), typed);
    expect(lostByLeaving(state)).toBe('work');

    const exported = run(state, { type: 'exported' });
    expect(lostByLeaving(exported)).toBeNull();
    expect(lostByLeaving(run(exported, { ...typed, value: 'A witch.' }))).toBe('work');
    expect(lostByLeaving(run(exported, { type: 'replaceImage', bytes: new Uint8Array() }))).toBe('work');
  });

  it('is the originals on a translated card, which no export carries', () => {
    const exported = run(loaded(), typed, landed, { type: 'exported' });
    expect(lostByLeaving(exported)).toBe('originals');
  });

  it('is still known when the draft is picked up again', () => {
    const { model, ids, texts, exported } = run(loaded(), typed, landed, { type: 'exported' });
    const sections = { ids, texts };
    expect(lostByLeaving(reopenDraft({ model, sections, exported }))).toBe('originals');
    expect(lostByLeaving(reopenDraft({ model, sections }))).toBe('work');
  });
});

describe('the store', () => {
  it('can be read the moment it changes, and stays quiet when nothing did', () => {
    const store = createCardStore(loaded());
    const seen: string[] = [];
    const off = store.subscribe(() => void seen.push(store.getState().model.fields.name));

    store.dispatch({ type: 'greeting.move', index: 0, direction: 1 });
    expect(seen).toEqual([]);

    store.dispatch({ type: 'setField', key: 'name', value: 'Iris' });
    expect(seen).toEqual(['Iris']);

    off();
    store.dispatch({ type: 'setField', key: 'name', value: 'Kael' });
    expect(seen).toHaveLength(1);
  });

  it('holds one card, so what comes late for the last never reaches the next', () => {
    const model = createEmptyCard();
    const [last, next] = [createCardStore(openCard({ model })), createCardStore(openCard({ model }))];
    expect(last.id).not.toBe(next.id);

    last.dispatch({ type: 'replaceImage', bytes: new Uint8Array([1]) });
    last.dispatch({ type: 'glossary.addTerm', term: createTerm({ source: 'Elder' }) });
    expect(next.getState()).toEqual(openCard({ model }));
  });
});

/**
 * Typing a new name into the card is how a character gets renamed. The prose
 * spells the old one out, so the new one is put in the glossary, where every
 * pass already looks.
 */
describe('renaming the character', () => {
  const named = (name: string): CardModel => {
    const model = createEmptyCard();
    model.fields.name = name;
    return model;
  };
  const type = (state: CardState, ...values: string[]) =>
    run(state, ...values.map((value): CardAction => ({ type: 'setField', key: 'name', value })));
  const names = (state: CardState) =>
    terms(state).map(({ source, target, keepOriginal }) => [source, keepOriginal ? '=' : target]);

  it('settles what the old name becomes, on the card as well', () => {
    const state = type(loaded(named('Kassia')), '凱茜');
    expect(terms(state)).toMatchObject([
      { source: 'Kassia', target: '凱茜', kind: 'person', origin: 'manual' },
    ]);
    expect(onCard(state)!.glossary).toEqual(terms(state));
    expect(renamedFrom(state)).toBe('Kassia');
  });

  it('goes by the name the card came with, however it is typed', () => {
    expect(names(type(loaded(named('Kassia')), 'Kass', '', '凱', '凱茜'))).toEqual([['Kassia', '凱茜']]);
  });

  it('keeps the aliases while the box is empty', () => {
    const start = run(loaded(named('Kassia')), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Kassia', target: '克茲雅', aliases: ['Kass'], origin: 'ai' }),
    });
    const [term] = terms(type(start, '凱茜', '', '凱西'));
    expect(term).toMatchObject({ target: '凱西', aliases: ['Kass'], origin: 'manual' });
  });

  it('takes it back when the old name is put back', () => {
    for (const steps of [['凱茜', 'Kassia'], ['凱茜', '', 'Kassia']]) {
      const state = type(loaded(named('Kassia')), ...steps);
      expect(terms(state).filter((term) => term.target !== '')).toEqual([]);
      expect(renamedFrom(state)).toBeNull();
    }
  });

  it('is not what adding to the name means', () => {
    expect(terms(type(loaded(named('Kassia')), 'Kassia v2'))).toEqual([]);
  });

  it('leaves a decision that has nothing to do with it alone', () => {
    const start = run(loaded(named('Kassia')), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Kassia', target: '克茲雅' }),
    });
    expect(names(type(start, 'Kassia v2', 'Kassia'))).toEqual([['Kassia', '克茲雅']]);
  });

  it('does not touch a locked term', () => {
    const start = run(loaded(named('Kassia')), {
      type: 'glossary.addTerm',
      term: createTerm({ source: 'Kassia', target: '克茲雅', locked: true }),
    });
    expect(names(type(start, '凱茜'))).toEqual([['Kassia', '克茲雅']]);
  });

  it('still has the way back in a draft whose glossary no longer has the name', () => {
    const renamed = type(loaded(named('Kassia')), '凱茜');
    expect(names(renamed)).toEqual([['Kassia', '凱茜']]);
    const { model, ids, texts } = run(renamed, { type: 'glossary.removeTerm', index: 0 });

    const restored = reopenDraft({ model: model!, sections: { ids, texts } });
    expect(restored.texts.name).toEqual({ source: 'Kassia' });
    expect(run(restored, { type: 'section.revert', id: 'name' }).model!.fields.name).toBe('Kassia');
    expect(names(type(restored, '凱西'))).toEqual([['Kassia', '凱西']]);
  });

  it('knows the old name again when the card or its draft is reopened', () => {
    const { model } = type(loaded(named('Kassia')), '凱茜');
    const restored = reopenDraft({ model });
    for (const state of [loaded(model!), restored]) {
      expect(renamedFrom(state)).toBe('Kassia');
      expect(names(type(state, '凱西'))).toEqual([['Kassia', '凱西']]);
    }
  });

  it('can be reverted, and put back, taking the glossary with it', () => {
    const renamed = type(loaded(named('Kassia')), '凱茜');
    const back = run(renamed, { type: 'section.revert', id: 'name' });
    expect(back.model.fields.name).toBe('Kassia');
    expect(terms(back)).toEqual([]);

    const again = run(back, { type: 'section.revert', id: 'name' });
    expect(again.model.fields.name).toBe('凱茜');
    expect(names(again)).toEqual([['Kassia', '凱茜']]);
  });

  it('offers no way back once the old name has been typed in again', () => {
    expect(type(loaded(named('Kassia')), '凱茜', 'Kassia').texts).toEqual({});
  });

  it('offers the way back on a card that was renamed before it was opened', () => {
    const { model } = type(loaded(named('Kassia')), '凱茜');
    const back = run(loaded(model!), { type: 'section.revert', id: 'name' });
    expect(back.model.fields.name).toBe('Kassia');
  });

  describe('by translating it', () => {
    const landing = (over: string, text: string): CardAction => ({
      type: 'section.landed', id: 'name', over, source: 'Kassia', text,
    });

    it('settles the old name just the same, as the choice of a model', () => {
      const state = run(loaded(named('Kassia')), landing('Kassia', '克茲雅'));
      expect(terms(state)).toMatchObject([{ source: 'Kassia', target: '克茲雅', origin: 'ai' }]);

      const redone = run(state, landing('克茲雅', '凱西亞'));
      expect(names(redone)).toEqual([['Kassia', '凱西亞']]);
    });

    it('does not overrule what somebody put in the glossary', () => {
      const start = run(loaded(named('Kassia')), {
        type: 'glossary.addTerm',
        term: createTerm({ source: 'Kassia', target: '凱茜' }),
      });
      expect(names(run(start, landing('Kassia', '克茲雅')))).toEqual([['Kassia', '凱茜']]);
    });
  });

  it('seeds the old name, not the new one', () => {
    const state = run(type(loaded(named('Kassia')), '凱茜'), { type: 'glossary.seed' });
    expect(names(state)).toEqual([['Kassia', '凱茜']]);
  });

  it('says nothing about a card that is being written from scratch', () => {
    expect(terms(type(loaded(), 'K', 'Ke', '凱茜'))).toEqual([]);
  });
});
