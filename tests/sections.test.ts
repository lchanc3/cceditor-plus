/**
 * Which section is which, and the texts each one keeps.
 *
 * Every rule here is one a person loses work to when it breaks:
 *
 * - a section is itself wherever it sits, so deleting or moving its neighbour
 *   cannot hand its text, or its way back, to somebody else;
 * - the original survives any number of retranslations;
 * - a translation is only ever written over the text it was made from.
 */

import { describe, expect, it } from 'vitest';

import { CardModel, createEmptyCard, createEmptyLorebookEntry } from '../src/card';
import { CardAction, CardState, cardReducer, openCard, reopenDraft } from '../src/state/cardStore';
import { SectionId, idAt, isReverted, pathOf, sourceFor } from '../src/state/sections';

const run = (state: CardState, ...actions: CardAction[]): CardState =>
  actions.reduce(cardReducer, state);

function card(): CardModel {
  const model = createEmptyCard();
  model.fields.description = 'Description original.';
  model.fields.alternate_greetings = ['Greeting A', 'Greeting B', 'Greeting C'];
  model.fields.character_book = {
    name: '',
    extensions: {},
    entries: ['Lore A', 'Lore B', 'Lore C'].map((content, i) => ({
      ...createEmptyLorebookEntry(i),
      keys: [`key ${i}`],
      content,
    })),
  };
  return model;
}

const open = (model = card()): CardState => openCard({ model });

const id = (state: CardState, path: string): SectionId => idAt(state.ids, path)!;
const greetings = (state: CardState) => state.model.fields.alternate_greetings;
const lore = (state: CardState) => state.model.fields.character_book!.entries.map((e) => e.content);
const description = (state: CardState) => state.model.fields.description;

/** A translation arriving for text that is still on the card. */
const landing = (section: SectionId, over: string, text: string, source = over): CardAction => ({
  type: 'section.landed',
  id: section,
  over,
  source,
  text,
});

describe('a section is itself wherever it sits', () => {
  it('reverts the greeting that was translated after the one before it is deleted', () => {
    const start = open();
    const b = id(start, 'greeting:1');
    const state = run(
      start,
      landing(b, 'Greeting B', '譯文 B'),
      { type: 'greeting.remove', index: 0 },
      { type: 'section.revert', id: b },
    );

    expect(greetings(state)).toEqual(['Greeting B', 'Greeting C']);
  });

  it('reverts the lorebook entry that was translated after the one before it is deleted', () => {
    const start = open();
    const b = id(start, 'lore:1');
    const state = run(
      start,
      landing(b, 'Lore B', '譯文 B'),
      { type: 'lore.remove', index: 0 },
      { type: 'section.revert', id: b },
    );

    expect(lore(state)).toEqual(['Lore B', 'Lore C']);
  });

  it('follows a greeting that moves', () => {
    const start = open();
    const a = id(start, 'greeting:0');
    const state = run(
      start,
      landing(a, 'Greeting A', '譯文 A'),
      { type: 'greeting.move', index: 0, direction: 1 },
      { type: 'section.revert', id: a },
    );

    expect(greetings(state)).toEqual(['Greeting B', 'Greeting A', 'Greeting C']);
    expect(pathOf(state.ids, a)).toBe('greeting:1');
  });

  it('writes a late translation to its own section, not to whoever took its place', () => {
    // The run that found this deleted the first of three greetings with the
    // rest in flight: the third was overwritten and the deleted one came back.
    const start = open();
    const [a, b, c] = ['greeting:0', 'greeting:1', 'greeting:2'].map((path) => id(start, path));
    const state = run(
      start,
      { type: 'greeting.remove', index: 0 },
      landing(a, 'Greeting A', '譯文 A'),
      landing(b, 'Greeting B', '譯文 B'),
      landing(c, 'Greeting C', '譯文 C'),
    );

    expect(greetings(state)).toEqual(['譯文 B', '譯文 C']);
  });

  it('adds keys to the entry they were worked out for', () => {
    const start = open();
    const b = id(start, 'lore:1');
    const state = run(
      start,
      { type: 'lore.remove', index: 0 },
      { type: 'lore.addKeyList', id: b, field: 'keys', keys: ['譯詞'] },
    );

    expect(state.model.fields.character_book!.entries.map((e) => e.keys)).toEqual([
      ['key 1', '譯詞'],
      ['key 2'],
    ]);
  });

  it('never reuses the identity of a deleted section', () => {
    const start = open();
    const c = id(start, 'greeting:2');
    const state = run(
      start,
      landing(c, 'Greeting C', '譯文 C'),
      { type: 'greeting.remove', index: 2 },
      { type: 'greeting.add' },
    );

    expect(id(state, 'greeting:2')).not.toBe(c);
    expect(state.texts).toEqual({});
  });

  it('is not written onto the card', () => {
    const state = run(open(), landing(id(open(), 'greeting:1'), 'Greeting B', '譯文 B'));
    expect(state.model.fields).toEqual({
      ...card().fields,
      alternate_greetings: ['Greeting A', '譯文 B', 'Greeting C'],
    });
  });
});

describe('a translation only lands on the text it was made from', () => {
  it('replaces the text and nothing else about the section', () => {
    const start = open();
    const state = run(start, landing(id(start, 'lore:0'), 'Lore A', '譯文 A'));
    const [entry, ...rest] = state.model.fields.character_book!.entries;

    expect(entry).toEqual({ ...start.model.fields.character_book!.entries[0], content: '譯文 A' });
    expect(rest).toEqual(start.model.fields.character_book!.entries.slice(1));
    expect(state.dirty).toBe(true);
  });

  it('leaves an edit made while it was being translated alone', () => {
    const state = run(
      open(),
      { type: 'setField', key: 'description', value: 'Rewritten by hand.' },
      landing('description', 'Description original.', '譯文'),
    );

    expect(description(state)).toBe('Rewritten by hand.');
    expect(state.texts).toEqual({});
  });

  it('ignores a section that names nothing on this card', () => {
    const start = open();
    expect(run(start, landing('greeting#99', 'x', 'y'))).toBe(start);
    expect(run(start, landing('tags', 'x', 'y'))).toBe(start);
    expect(run(start, { type: 'section.revert', id: 'greeting#99' })).toBe(start);
  });
});

describe('the original', () => {
  const twice = () =>
    run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      landing('description', '譯文一', '譯文二', 'Description original.'),
    );

  it('survives being translated twice', () => {
    const state = cardReducer(twice(), { type: 'section.revert', id: 'description' });
    expect(description(state)).toBe('Description original.');
  });

  it('is what a second translation reads', () => {
    const state = twice();
    expect(sourceFor(state.texts.description, description(state))).toEqual({
      edited: false,
      source: 'Description original.',
    });
  });

  it('is whatever is on the card when nothing has been translated', () => {
    expect(sourceFor(undefined, 'Description original.')).toEqual({
      edited: false,
      source: 'Description original.',
    });
  });

  it('becomes the rewritten text when it is rewritten while showing', () => {
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文'),
      { type: 'section.revert', id: 'description' },
      { type: 'setField', key: 'description', value: 'Better original.' },
    );
    expect(sourceFor(state.texts.description, description(state))).toEqual({
      edited: false,
      source: 'Better original.',
    });

    // And it is kept when the translation is put back.
    const back = run(
      state,
      { type: 'section.revert', id: 'description' },
      { type: 'section.revert', id: 'description' },
    );
    expect(description(back)).toBe('Better original.');
  });

  it('is in doubt once somebody has edited the translation', () => {
    // Polishing the wording and pasting in a new original look the same from
    // here, so it is a question for the person and not a guess.
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文'),
      { type: 'setField', key: 'description', value: '潤過的譯文' },
    );
    expect(sourceFor(state.texts.description, description(state))).toEqual({
      edited: true,
      source: 'Description original.',
    });
  });
});

describe('reverting', () => {
  const translated = () => run(open(), landing('description', 'Description original.', '譯文'));

  it('swaps, so pressing it twice changes nothing', () => {
    const reverted = cardReducer(translated(), { type: 'section.revert', id: 'description' });
    expect(description(reverted)).toBe('Description original.');
    expect(isReverted(reverted.texts.description)).toBe(true);

    const back = cardReducer(reverted, { type: 'section.revert', id: 'description' });
    expect(description(back)).toBe('譯文');
    expect(back.texts).toEqual(translated().texts);
  });

  it('keeps an edit made after the translation', () => {
    const state = run(
      translated(),
      { type: 'setField', key: 'description', value: '潤過的譯文' },
      { type: 'section.revert', id: 'description' },
      { type: 'section.revert', id: 'description' },
    );
    expect(description(state)).toBe('潤過的譯文');
    // Still known to be edited, or the next translation would not ask.
    expect(sourceFor(state.texts.description, description(state)).edited).toBe(true);
  });

  it('is offered only for what a translation wrote', () => {
    const typed = run(open(), { type: 'setField', key: 'description', value: 'typed' });
    expect(typed.texts).toEqual({});
    expect(cardReducer(typed, { type: 'section.revert', id: 'description' })).toBe(typed);
  });
});

describe('the version before a retranslation', () => {
  it('can be swapped back in, and swapped out again', () => {
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      landing('description', '譯文一', '譯文二', 'Description original.'),
      { type: 'section.previous', id: 'description' },
    );
    expect(description(state)).toBe('譯文一');
    expect(description(cardReducer(state, { type: 'section.previous', id: 'description' }))).toBe(
      '譯文二',
    );
  });

  it('holds what was edited by hand', () => {
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      { type: 'setField', key: 'description', value: '潤過的譯文' },
      landing('description', '潤過的譯文', '譯文二', 'Description original.'),
      { type: 'section.previous', id: 'description' },
    );
    expect(description(state)).toBe('潤過的譯文');
    expect(sourceFor(state.texts.description, description(state)).edited).toBe(true);
  });

  it('holds the translation that was set aside by reverting', () => {
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      { type: 'section.revert', id: 'description' },
      landing('description', 'Description original.', '譯文二'),
      { type: 'section.previous', id: 'description' },
    );
    expect(description(state)).toBe('譯文一');
  });

  it('does not exist after a first translation', () => {
    const state = run(open(), landing('description', 'Description original.', '譯文'));
    expect(state.texts.description.previous).toBeUndefined();
    expect(cardReducer(state, { type: 'section.previous', id: 'description' })).toBe(state);
  });

  it('is not offered the text that has just become the original', () => {
    // Somebody pasted a new original over the translation and translated that.
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      { type: 'setField', key: 'description', value: 'New original.' },
      landing('description', 'New original.', '新譯文'),
    );
    expect(state.texts.description.source).toBe('New original.');
    expect(state.texts.description.previous).toBeUndefined();
  });

  it('is out of reach while the original is showing', () => {
    const state = run(
      open(),
      landing('description', 'Description original.', '譯文一'),
      landing('description', '譯文一', '譯文二', 'Description original.'),
      { type: 'section.revert', id: 'description' },
    );
    expect(cardReducer(state, { type: 'section.previous', id: 'description' })).toBe(state);
  });
});

describe('a draft', () => {
  const restore = (model: CardModel, rest: object): CardState =>
    reopenDraft({ model, ...rest });

  it('brings every section back with its own texts', () => {
    const start = open();
    const b = id(start, 'greeting:1');
    const saved = run(
      start,
      landing(b, 'Greeting B', '譯文 B'),
      { type: 'greeting.remove', index: 0 },
    );
    const state = run(
      restore(saved.model, { sections: { ids: saved.ids, texts: saved.texts } }),
      { type: 'section.revert', id: b },
      { type: 'greeting.add' },
    );

    expect(greetings(state)).toEqual(['Greeting B', 'Greeting C', '']);
    expect(new Set(state.ids.greetings).size).toBe(3);
  });

  it('reads the records an older version saved', () => {
    const model = card();
    model.fields.description = '譯文';
    model.fields.alternate_greetings[1] = 'Greeting B';
    const state = restore(model, {
      reverts: {
        description: { other: 'Description original.', reverted: false },
        'greeting:1': { other: '譯文 B', reverted: true },
        'lore:9': { other: 'names nothing', reverted: false },
      },
    });

    expect(sourceFor(state.texts.description, '譯文')).toEqual({
      edited: false,
      source: 'Description original.',
    });
    const b = id(state, 'greeting:1');
    expect(isReverted(state.texts[b])).toBe(true);
    expect(greetings(cardReducer(state, { type: 'section.revert', id: b }))[1]).toBe('譯文 B');
    expect(Object.keys(state.texts)).toHaveLength(2);
  });

  it('starts over rather than guess when the records do not fit the card', () => {
    const saved = open();
    const model = card();
    model.fields.alternate_greetings.pop();
    const state = restore(model, {
      sections: {
        ids: saved.ids,
        texts: { [id(saved, 'greeting:0')]: { source: 'somebody else', written: 'x' } },
      },
    });

    expect(state.ids.greetings).toHaveLength(2);
    expect(state.texts).toEqual({});
  });
});
