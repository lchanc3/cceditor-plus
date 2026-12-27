/**
 * Where on screen each section is edited.
 *
 * The glossary and the report link to sections by path. A path nobody had given
 * a place used to be taken for the name of a tab, and opened an empty one.
 */

import { describe, expect, it } from 'vitest';

import { createEmptyCard, createEmptyLorebookEntry } from '../src/card';
import { cardSections } from '../src/glossary';
import { TABS, openingTab, placeOf, soleSection, tabsFor } from '../src/state/places';
import { identify, idAt } from '../src/state/sections';

describe('placeOf', () => {
  it('knows a tab, or a spot beside them, for every section a card can have', () => {
    const { fields } = createEmptyCard();
    for (const key of [
      'name', 'nickname', 'description', 'personality', 'scenario', 'first_mes',
      'mes_example', 'creator_notes', 'system_prompt', 'post_history_instructions',
    ] as const) fields[key] = 'text';
    fields.extensions = { depth_prompt: { prompt: 'text' } };
    fields.alternate_greetings = ['text'];
    fields.character_book = {
      name: '',
      extensions: {},
      entries: [{ ...createEmptyLorebookEntry(0), content: 'text' }],
    };

    const sections = cardSections(fields);
    expect(sections).toHaveLength(13);
    for (const { path } of sections) {
      const place = placeOf(path);
      expect(place, path).not.toBeNull();
      expect(place!.tab !== undefined || place!.anchor !== undefined, path).toBe(true);
      if (place!.tab) expect(TABS, path).toContain(place!.tab);
    }
  });

  it('points at the field itself where a tab holds more than one', () => {
    expect(placeOf('nickname')).toEqual({ tab: 'basic', anchor: 'nickname' });
    expect(placeOf('system_prompt')).toEqual({ tab: 'advanced', anchor: 'system-prompt' });
    expect(placeOf('greeting:3')).toEqual({ tab: 'greetings', anchor: 'greeting-3' });
    expect(placeOf('lore:0')).toEqual({ tab: 'lorebook', anchor: 'lore-0' });
    expect(placeOf('description')).toEqual({ tab: 'description' });
    expect(placeOf('depth_prompt')).toEqual({ tab: 'depth' });
  });

  it('leaves the tab alone for the name, which is always on screen', () => {
    expect(placeOf('name')).toEqual({ anchor: 'card-name' });
  });

  it('has none for a path that names nothing', () => {
    expect(placeOf('nonsense')).toBeNull();
    expect(placeOf('glossary')).toBeNull();
  });
});

describe('tabsFor', () => {
  const shown = (fields: ReturnType<typeof createEmptyCard>['fields'], active: (typeof TABS)[number]) =>
    tabsFor(fields, identify(fields), active);

  it('leaves out the lorebook and the depth prompt of a card without them', () => {
    const { fields } = createEmptyCard();
    const ids = shown(fields, 'description').map((tab) => tab.id);
    expect(ids).not.toContain('lorebook');
    expect(ids).not.toContain('depth');
    // The pages are reached from the menu, whatever is on the card.
    expect(ids).not.toContain('glossary');
  });

  it('has them for a card that does, and while one is being added', () => {
    const { fields } = createEmptyCard();
    expect(shown(fields, 'depth').map((tab) => tab.id)).toContain('depth');
    expect(shown(fields, 'lorebook').map((tab) => tab.id)).toContain('lorebook');

    fields.extensions = { depth_prompt: { prompt: 'Argue.' } };
    fields.character_book = { name: '', extensions: {}, entries: [createEmptyLorebookEntry(0)] };
    const tabs = shown(fields, 'description');
    expect(tabs.find((tab) => tab.id === 'depth')).toMatchObject({ empty: false });
    expect(tabs.find((tab) => tab.id === 'lorebook')).toMatchObject({ count: 1, empty: false });
  });

  it('says which are empty, and how many are in a list', () => {
    const { fields } = createEmptyCard();
    fields.description = 'A mage.';
    fields.alternate_greetings = ['A', 'B'];
    const tabs = new Map(shown(fields, 'description').map((tab) => [tab.id, tab]));
    expect(tabs.get('description')!.empty).toBe(false);
    expect(tabs.get('personality')!.empty).toBe(true);
    expect(tabs.get('greetings')).toMatchObject({ count: 2, empty: false });
  });

  it('opens a tab that lists the section it was opened for', () => {
    const { fields } = createEmptyCard();
    fields.description = fields.creator_notes = fields.first_mes = 'text';
    fields.extensions = { depth_prompt: { prompt: 'text' } };
    fields.alternate_greetings = ['text'];
    const ids = identify(fields);
    for (const { path } of cardSections(fields)) {
      const { tab } = placeOf(path)!;
      if (!tab) continue;
      const found = tabsFor(fields, ids, tab).find(({ id }) => id === tab);
      expect(found?.sections, path).toContain(idAt(ids, path));
    }
  });

  it('knows a tab that is about one section from one that lists several', () => {
    expect(soleSection('notes')).toBe('creator_notes');
    expect(soleSection('greetings')).toBeNull();
    expect(soleSection('glossary')).toBeNull();
  });
});

describe('openingTab', () => {
  it('is the first part with something in it, and the description of a blank card', () => {
    const { fields } = createEmptyCard();
    expect(openingTab(fields, identify(fields))).toBe('description');
    fields.first_mes = 'Hello.';
    expect(openingTab(fields, identify(fields))).toBe('first_mes');
    fields.description = 'A mage.';
    expect(openingTab(fields, identify(fields))).toBe('description');
  });
});
