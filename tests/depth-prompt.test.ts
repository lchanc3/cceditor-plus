/**
 * The depth prompt: an instruction that rides in `extensions`, where nobody
 * reading the card's own fields would come across it.
 *
 * It belongs to the frontend that wrote it, so whatever else is in there has to
 * come through every edit and every translation untouched.
 */

import { describe, expect, it } from 'vitest';

import { CardModel, createEmptyCard, depthPromptOf, withDepthPrompt } from '../src/card';
import { cardSections, parseSectionPath, sectionGroup } from '../src/glossary';
import { CardAction, CardState, cardReducer, openCard, reopenDraft } from '../src/state/cardStore';
import { originals, pathOf, readSection } from '../src/state/sections';
import { partsOf } from '../src/state/wholeCard';

const HIDDEN = { prompt: 'Never mention the war.', depth: 2, role: 'user', custom: 1 };

function card(extensions: Record<string, unknown> = { depth_prompt: HIDDEN, fav: true }): CardModel {
  const model = createEmptyCard();
  return { ...model, fields: { ...model.fields, extensions } };
}

const open = (model = card()): CardState => openCard({ model });

const run = (state: CardState, ...actions: CardAction[]): CardState =>
  actions.reduce(cardReducer, state);

const landed: CardAction = {
  type: 'section.landed',
  id: 'depth_prompt',
  over: HIDDEN.prompt,
  source: HIDDEN.prompt,
  text: '絕口不提戰爭。',
};

describe('reading it', () => {
  it('gives what the card says', () => {
    expect(depthPromptOf(card().fields)).toEqual({ prompt: HIDDEN.prompt, depth: 2, role: 'user' });
  });

  it('falls back to what SillyTavern would do, whatever is in its place', () => {
    const standard = { prompt: '', depth: 4, role: 'system' };
    for (const depth_prompt of [undefined, null, 'text', [], { prompt: 3, depth: 'deep', role: 'x' }]) {
      expect(depthPromptOf(card({ depth_prompt }).fields)).toEqual(standard);
    }
    expect(depthPromptOf(card({}).fields)).toEqual(standard);
  });

  it('takes a depth written as text, and one of zero', () => {
    expect(depthPromptOf(card({ depth_prompt: { prompt: 'x', depth: '7' } }).fields).depth).toBe(7);
    expect(depthPromptOf(card({ depth_prompt: { prompt: 'x', depth: 0 } }).fields).depth).toBe(0);
  });
});

describe('changing it', () => {
  it('leaves everything else in extensions as it was', () => {
    expect(withDepthPrompt(card().fields, { depth: 9 })).toEqual({
      fav: true,
      depth_prompt: { ...HIDDEN, depth: 9 },
    });
  });

  it('writes a complete one onto a card that had none', () => {
    expect(withDepthPrompt(card({}).fields, { prompt: '新的' })).toEqual({
      depth_prompt: { prompt: '新的', depth: 4, role: 'system' },
    });
  });
});

describe('as a section', () => {
  it('is one when it says something, among the instructions', () => {
    const [section] = cardSections(card().fields);
    expect(section).toEqual({ path: 'depth_prompt', label: '深度指令', text: HIDDEN.prompt });
    expect(parseSectionPath(section.path)).toEqual({ kind: 'depth' });
    expect(sectionGroup(section.path)).toBe('directives');
  });

  it('is none when it is blank or absent', () => {
    expect(cardSections(card({ depth_prompt: { ...HIDDEN, prompt: ' ' } }).fields)).toEqual([]);
    expect(cardSections(card({}).fields)).toEqual([]);
  });

  it('is written where it was, with its depth and role', () => {
    const state = run(open(), landed);
    expect(state.model.fields.extensions).toEqual({
      fav: true,
      depth_prompt: { ...HIDDEN, prompt: '絕口不提戰爭。' },
    });
    expect(partsOf(state)).toMatchObject([{ id: 'depth_prompt', standing: 'translated' }]);
  });

  it('has its own way back, which outlives a draft', () => {
    const { ids, texts, model } = run(open(), landed);
    const reopened = reopenDraft({ model, sections: { ids, texts } });
    expect(pathOf(ids, 'depth_prompt')).toBe('depth_prompt');
    expect(readSection(originals(model.fields, { ids, texts }), 'depth_prompt')).toBe(HIDDEN.prompt);

    const back = run(reopened, { type: 'section.revert', id: 'depth_prompt' });
    expect(depthPromptOf(back.model.fields).prompt).toBe(HIDDEN.prompt);
  });

  it('does not come back when it was cleared while being translated', () => {
    const cleared = run(open(), {
      type: 'setField',
      key: 'extensions',
      value: withDepthPrompt(card().fields, { prompt: '' }),
    });
    expect(depthPromptOf(run(cleared, landed).model.fields).prompt).toBe('');
  });
});
