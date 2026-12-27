/**
 * Which sections translating the whole card takes in.
 *
 * What it must never do by default is spend a request on something already
 * translated, or write over something somebody worked on.
 */

import { describe, expect, it } from 'vitest';

import { createEmptyCard, createEmptyLorebookEntry } from '../src/card';
import type { SectionGroup } from '../src/glossary';
import { CardStore, createCardStore, openCard } from '../src/state/cardStore';
import { idAt } from '../src/state/sections';
import { aboutPeople, choose, partsOf, underWay, waiting } from '../src/state/wholeCard';

const EVERY: Record<SectionGroup, boolean> = {
  name: true, core: true, notes: true, directives: true, greetings: true, lore: true,
};
const ONLY_NEW = { groups: EVERY, translated: false, touched: false };

function open(): CardStore {
  const model = createEmptyCard();
  model.fields.name = 'Iris';
  model.fields.description = 'A mage.';
  model.fields.alternate_greetings = ['A', 'B', 'C', ''];
  model.fields.character_book = {
    name: '',
    extensions: {},
    entries: [{ ...createEmptyLorebookEntry(0), keys: ['church'], content: 'The church.' }],
  };
  return createCardStore(openCard({ model }));
}

const id = (store: CardStore, path: string) => idAt(store.getState().ids, path)!;

function translated(store: CardStore, path: string, source: string, text: string) {
  store.dispatch({ type: 'section.landed', id: id(store, path), over: source, source, text });
}

const standings = (store: CardStore) =>
  Object.fromEntries(partsOf(store.getState()).map((part) => [part.id, part.standing]));

describe('the parts of a card', () => {
  it('are the sections with something in them, each in its group', () => {
    const store = open();
    expect(partsOf(store.getState()).map((part) => part.group)).toEqual([
      'name', 'core', 'greetings', 'greetings', 'greetings', 'lore',
    ]);
  });

  it('stand as untranslated, translated, or touched by hand', () => {
    const store = open();
    translated(store, 'description', 'A mage.', '法師。');
    for (const [index, source] of ['A', 'B'].entries()) {
      translated(store, `greeting:${index}`, source, `譯${source}`);
    }
    store.dispatch({ type: 'greeting.set', index: 0, value: '潤過的譯文' });
    // Putting the original back is a decision too, and not one to undo quietly.
    store.dispatch({ type: 'section.revert', id: id(store, 'greeting:1') });

    expect(standings(store)).toEqual({
      name: 'untranslated',
      description: 'translated',
      [id(store, 'greeting:0')]: 'touched',
      [id(store, 'greeting:1')]: 'touched',
      [id(store, 'greeting:2')]: 'untranslated',
      [id(store, 'lore:0')]: 'untranslated',
    });
  });

  it('do not turn translated because an untranslated one was edited', () => {
    const store = open();
    store.dispatch({ type: 'greeting.set', index: 0, value: 'A, but better' });
    expect(standings(store)[id(store, 'greeting:0')]).toBe('untranslated');
  });
});

describe('choosing', () => {
  it('passes over a name typed in by hand, which is what the character is to be called', () => {
    const store = open();
    expect(standings(store).name).toBe('untranslated');

    store.dispatch({ type: 'setField', key: 'name', value: '艾莉絲' });
    expect(choose(partsOf(store.getState()), ONLY_NEW)).not.toContain('name');
    expect(standings(store).name).toBe('touched');
  });

  function worked() {
    const store = open();
    translated(store, 'greeting:0', 'A', '甲');
    translated(store, 'greeting:1', 'B', '乙');
    store.dispatch({ type: 'greeting.set', index: 1, value: '潤過的乙' });
    return { parts: partsOf(store.getState()), at: (path: string) => id(store, path) };
  }

  it('carries on with what has no translation yet', () => {
    const { parts, at } = worked();
    expect(choose(parts, ONLY_NEW)).toEqual(['name', 'description', at('greeting:2'), at('lore:0')]);
  });

  it('takes in the finished ones and the touched ones only when each is asked for', () => {
    const { parts, at } = worked();
    const redo = choose(parts, { ...ONLY_NEW, translated: true });
    expect(redo).toContain(at('greeting:0'));
    expect(redo).not.toContain(at('greeting:1'));

    const over = choose(parts, { ...ONLY_NEW, touched: true });
    expect(over).toContain(at('greeting:1'));
    expect(over).not.toContain(at('greeting:0'));
  });

  it('keeps to the groups that are on', () => {
    const { parts, at } = worked();
    const groups = { ...EVERY, name: false, core: false, greetings: false };
    expect(choose(parts, { groups, translated: true, touched: true })).toEqual([at('lore:0')]);
  });
});

describe('what has people in it', () => {
  it('is anything but the name and the notes about the card', () => {
    const store = open();
    store.dispatch({ type: 'setField', key: 'creator_notes', value: 'My first card.' });
    const parts = partsOf(store.getState());
    const about = (...paths: string[]) => aboutPeople(parts, paths.map((path) => id(store, path)));

    expect(about('name', 'creator_notes')).toBe(false);
    for (const path of ['description', 'greeting:0', 'lore:0']) {
      expect(about('name', path)).toBe(true);
    }
  });
});

describe('how far along the card is', () => {
  it('waits for everything translated by default, and for nothing else', () => {
    const store = open();
    const left = () => waiting(partsOf(store.getState()));
    expect(left()).toEqual([
      'description', id(store, 'greeting:0'), id(store, 'greeting:1'), id(store, 'greeting:2'), id(store, 'lore:0'),
    ]);

    translated(store, 'description', 'A mage.', '法師。');
    expect(left()).not.toContain('description');
    expect(left()).toHaveLength(4);
  });

  it('is under way once a part of it is translated, which a new name is not', () => {
    const store = open();
    const parts = () => partsOf(store.getState());
    expect(underWay(parts())).toBe(false);

    store.dispatch({ type: 'setField', key: 'name', value: '艾莉絲' });
    expect(underWay(parts())).toBe(false);

    translated(store, 'greeting:0', 'A', '甲');
    expect(underWay(parts())).toBe(true);
  });
});
