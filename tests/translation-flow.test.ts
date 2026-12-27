/**
 * The translation flow, from asking for a section to its translation being on
 * the card.
 *
 * It runs against the same card store the editor uses, and against a model that
 * answers only when a test tells it to. Most of what can go wrong here is about
 * one thing happening while another is still on its way, so every test says
 * exactly which came first.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage, Provider, ProviderError } from '../src/ai';
import { CardModel, createEmptyCard, createEmptyLorebookEntry } from '../src/card';
import { GlossaryTerm, createTerm } from '../src/glossary';
import { createCardStore, openCard } from '../src/state/cardStore';
import { SectionId, idAt } from '../src/state/sections';
import { FlowSettings, createTranslationFlow } from '../src/state/translationFlow';

interface Request {
  /** The section text it carries, or null for a request to settle names. */
  text: string | null;
  /** The words it asks names for. */
  asks: string[];
  prompt: string;
  aborted: boolean;
  answer(reply?: string): Promise<void>;
  fail(error: Error): Promise<void>;
}

/** Long enough for everything already resolved to have run its course. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

/** What the model calls things, unless a test says otherwise. */
const NAMES: Record<string, string> = { church: '教會', grail: '聖杯', blade: '魔刃' };

function model() {
  const requests: Request[] = [];

  const provider: Provider = {
    id: 'openai',
    listModels: async () => [],
    chat: (messages: ChatMessage[], options = {}) =>
      new Promise<string>((resolve, reject) => {
        const user = messages.at(-1)!.content;
        const text = user.match(/"""\n([\s\S]*)\n"""/)?.[1] ?? null;
        const asks = text === null ? [...user.matchAll(/^\d+\. (.+?)（/gm)].map((m) => m[1]) : [];
        const usual =
          text === null
            ? JSON.stringify({ terms: asks.map((s) => ({ s, t: NAMES[s] ?? '某物' })) })
            : `譯〔${text}〕`;

        const request: Request = {
          text,
          asks,
          prompt: messages.map((m) => m.content).join('\n'),
          aborted: false,
          answer: (reply = usual) => (resolve(reply), settle()),
          fail: (error) => (reject(error), settle()),
        };
        options.signal?.addEventListener('abort', () => {
          request.aborted = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
        requests.push(request);
      }),
  };

  return {
    provider,
    requests,
    /** The request carrying this text, or the one naming this word. */
    of: (what: string) =>
      [...requests].reverse().find((r) => r.text === what || r.asks.includes(what)) ??
      expect.fail(`nothing was sent for ${what}`),
    /** Texts sent, in order, with a naming request shown by the words it asks. */
    sent: () => requests.map((r) => r.text ?? `定名:${r.asks.join()}`),
    /** Answer everything, and whatever that sets off, until nothing is left. */
    async rest() {
      for (let at = 0; at < requests.length; at++) await requests[at].answer();
    },
  };
}

function card(fields: Partial<CardModel['fields']> = {}): CardModel {
  const empty = createEmptyCard();
  return { ...empty, fields: { ...empty.fields, ...fields } };
}

const greetings = (...texts: string[]) => card({ alternate_greetings: texts });

const lore = (...entries: { keys: string[]; content: string }[]): Partial<CardModel['fields']> => ({
  character_book: {
    name: '',
    extensions: {},
    entries: entries.map((entry, i) => ({ ...createEmptyLorebookEntry(i), ...entry })),
  },
});

function open(on: CardModel, settings: Partial<FlowSettings> = {}, terms: GlossaryTerm[] = []) {
  const store = createCardStore(openCard({ model: on }));
  if (terms.length > 0) store.dispatch({ type: 'glossary.merge', terms });

  const ai = model();
  const current: FlowSettings = {
    provider: ai.provider,
    targetLang: '繁體中文',
    concurrency: 3,
    ...settings,
  };
  const flow = createTranslationFlow(store, () => current);
  const state = () => store.getState();

  return {
    ai,
    flow,
    store,
    settings: current,
    id: (path: string): SectionId => idAt(state().ids, path)!,
    start: (...paths: string[]) => (flow.start(paths.map((path) => idAt(state().ids, path)!)), settle()),
    greetings: () => state().model.fields.alternate_greetings,
    entry: (index: number) => state().model.fields.character_book!.entries[index],
    terms: () => Object.fromEntries(state().glossary.glossary.map((t) => [t.source, t.target])),
    /** `done`, `failed:filtered`… for one section. */
    outcome(id: SectionId) {
      const outcome = flow.snapshot().results[id];
      return outcome && 'reason' in outcome ? `${outcome.kind}:${outcome.reason}` : outcome?.kind;
    },
    busy: () => Object.keys(flow.snapshot().sections).length > 0,
  };
}

const CHURCH = { keys: ['church'], content: 'The church stands.' };
const blocked = () => new ProviderError('擋下', { filtered: true });
const badKey = () => new ProviderError('金鑰無效', { status: 400 });

describe('names first', () => {
  it('goes by the name typed into the card, and never asks for another', async () => {
    const kassia = { keys: ['Kassia'], content: 'Kassia lives here.' };
    const { ai, start, store, entry } = open(card({ name: 'Kassia', ...lore(kassia) }));
    store.dispatch({ type: 'setField', key: 'name', value: '凱茜' });

    await start('lore:0');
    expect(ai.sent()).toEqual(['Kassia lives here.']);
    expect(ai.of('Kassia lives here.').prompt).toContain('Kassia => 凱茜');
    await ai.rest();
    expect(entry(0).keys).toEqual(['Kassia', '凱茜']);
  });

  it('settles the keys, pins them into the prose, then puts them on the entry', async () => {
    const { ai, start, entry, terms } = open(card(lore(CHURCH)));
    await start('lore:0');
    expect(ai.sent()).toEqual(['定名:church']);

    await ai.of('church').answer();
    expect(terms()).toEqual({ church: '教會' });
    expect(ai.of('The church stands.').prompt).toContain('church => 教會');
    // Nothing on the card reads in the new language yet, so no key does either.
    expect(entry(0).keys).toEqual(['church']);

    await ai.of('The church stands.').answer('教會屹立。');
    expect(entry(0)).toMatchObject({ content: '教會屹立。', keys: ['church', '教會'] });
  });

  it('shows the model what a key is, not just the word', async () => {
    const { ai, start } = open(card(lore(CHURCH)));
    await start('lore:0');
    expect(ai.of('church').prompt).toContain('The church stands.');
  });

  it('holds back every section that uses a name, and no other', async () => {
    const { ai, start } = open(
      card({ ...lore(CHURCH), alternate_greetings: ['By the church.', 'Hello.'] }),
    );
    await start('greeting:0', 'greeting:1', 'lore:0');
    expect(ai.sent()).toEqual(['定名:church', 'Hello.']);

    await ai.of('church').answer();
    expect(ai.of('By the church.').prompt).toContain('church => 教會');
  });

  it('makes a section that joins late wait for names of its own', async () => {
    const { ai, start } = open(card({ ...lore(CHURCH), alternate_greetings: ['One.', 'Two.'] }));
    await start('greeting:0', 'greeting:1');
    await start('lore:0');
    expect(ai.sent()).toEqual(['One.', 'Two.', '定名:church']);

    await ai.of('church').answer();
    expect(ai.of('The church stands.').prompt).toContain('church => 教會');
  });

  it('does not ask twice for a name already on its way', async () => {
    const { ai, start } = open(
      card(lore(CHURCH, { keys: ['church'], content: 'Another church.' })),
    );
    await start('lore:0');
    await start('lore:1');
    await ai.of('church').answer();

    expect(ai.sent()).toEqual(['定名:church', 'The church stands.', 'Another church.']);
  });

  it('settles one lot at a time, so that the next can agree with it', async () => {
    const { ai, start } = open(card(lore(CHURCH, { keys: ['grail'], content: 'The grail.' })));
    await start('lore:0');
    await start('lore:1');
    expect(ai.sent()).toEqual(['定名:church']);

    await ai.of('church').answer();
    expect(ai.of('grail').prompt).toContain('church => 教會');
  });

  it('quotes a name from the original, not from a translation of it', async () => {
    const { ai, start } = open(
      card({ description: 'Her grail glows.', ...lore({ keys: ['grail'], content: 'x' }) }),
    );
    await start('description');
    await ai.of('Her grail glows.').answer('她的杯子發光。');
    await start('lore:0');
    expect(ai.of('grail').prompt).toContain('Her grail glows.');
  });

  it('settles a term nobody decided when a section uses it', async () => {
    const { ai, start } = open(greetings('The grail glows.', 'The blade hums.'), {}, [
      createTerm({ source: 'grail' }),
      createTerm({ source: 'blade' }),
    ]);
    await start('greeting:0');
    // Only what this run needs. The other one is not worth a word of prompt yet.
    expect(ai.sent()).toEqual(['定名:grail']);
  });

  it('leaves 保留原文, locked terms and other spellings of a known one alone', async () => {
    const { ai, start, terms } = open(
      card(lore({ keys: ['church', 'grail', 'the blade', '/x.*/', '{{char}}', '42'], content: 'x y' })),
      {},
      [
        createTerm({ source: 'church', keepOriginal: true }),
        createTerm({ source: 'grail', locked: true }),
        createTerm({ source: 'blade', target: '魔刃', aliases: ['the blade'] }),
      ],
    );
    const before = terms();
    await start('lore:0');

    expect(ai.sent().filter((sent) => /church|grail|blade|char|42/.test(sent))).toEqual([]);
    await ai.rest();
    expect(terms()).toMatchObject(before);
  });

  it('takes the name somebody typed while it was being decided', async () => {
    const { ai, start, store, terms, entry } = open(card(lore(CHURCH)));
    await start('lore:0');
    store.dispatch({
      type: 'glossary.addTerm',
      term: createTerm({ source: 'church', target: '教堂', origin: 'manual' }),
    });
    await ai.rest();

    expect(terms()).toEqual({ church: '教堂' });
    expect(ai.of('The church stands.').prompt).toContain('church => 教堂');
    expect(entry(0).keys).toEqual(['church', '教堂']);
  });

  it('translates without the names when settling them fails, and says so', async () => {
    const { ai, start, flow, entry, outcome, id } = open(card(lore(CHURCH)));
    await start('lore:0');
    await ai.of('church').fail(badKey());
    expect(ai.sent()).toEqual(['定名:church', 'The church stands.']);

    await ai.rest();
    expect(outcome(id('lore:0'))).toBe('done');
    expect(flow.snapshot().namingFailed).toBe('金鑰無效');
    expect(entry(0).keys).toEqual(['church']);
  });

  it('does not wait forever for a name the model left out', async () => {
    const { ai, start } = open(card(lore(CHURCH)));
    await start('lore:0');
    await ai.of('church').answer('{"terms":[]}');
    expect(ai.sent()).toEqual(['定名:church', 'The church stands.']);
  });
});

describe('names, when there are more than one request can carry', () => {
  const words = (prefix: string) => Array.from({ length: 40 }, (_, i) => `${prefix}${i}`);
  const two = () =>
    card(lore({ keys: words('early'), content: 'First.' }, { keys: words('later'), content: 'Second.' }));

  it('lets a section go as soon as its own are settled', async () => {
    const { ai, start, terms } = open(two());
    await start('lore:0', 'lore:1');
    await ai.of('early0').answer();

    expect(terms()).toMatchObject({ early0: '某物', early39: '某物' });
    expect(ai.requests.map((r) => r.text ?? r.asks[0])).toEqual(['early0', 'First.', 'later0']);
  });

  it('keeps what the first one settled when the second fails', async () => {
    const { ai, start, terms, flow } = open(two());
    await start('lore:0', 'lore:1');
    await ai.of('early0').answer();
    await ai.of('later0').fail(badKey());

    expect(Object.keys(terms())).toEqual(words('early'));
    expect(flow.snapshot().namingFailed).toBe('金鑰無效');
    expect(ai.sent()).toContain('Second.');
  });
});

describe('a name shared between sections', () => {
  const shared = () => card({ ...lore(CHURCH), alternate_greetings: ['A', 'By the church.'] });

  it('is waited for by one already in line when the entry joins', async () => {
    const { ai, start } = open(shared(), { concurrency: 2 });
    await start('greeting:0', 'greeting:1');
    // Both are out by now, so this one has to be put back in line to matter.
    expect(ai.sent()).toEqual(['A', 'By the church.']);

    const queued = open(shared(), { concurrency: 1 });
    await queued.start('greeting:0', 'greeting:1');
    await queued.start('lore:0');
    await queued.ai.of('A').answer('甲');
    expect(queued.ai.sent()).toEqual(['A', '定名:church']);
    await queued.ai.of('church').answer();
    expect(queued.ai.of('By the church.').prompt).toContain('church => 教會');
  });

  it('is still settled when the entry that brought it is called off', async () => {
    const { ai, start, flow, id } = open(shared());
    await start('greeting:1', 'lore:0');
    flow.cancel(id('lore:0'));
    expect(ai.of('church').aborted).toBe(false);

    await ai.of('church').answer();
    expect(ai.of('By the church.').prompt).toContain('church => 教會');
  });
});

describe('writing', () => {
  it('writes each section as it arrives', async () => {
    const { ai, start, greetings: now, busy } = open(greetings('A', 'B'));
    await start('greeting:0', 'greeting:1');
    await ai.of('B').answer('乙');

    expect(now()).toEqual(['A', '乙']);
    expect(busy()).toBe(true);
  });

  it('leaves the card alone when the original comes back', async () => {
    const text = 'The Elder rules from the keep without mercy.';
    const { ai, start, greetings: now, outcome, id } = open(greetings(text));
    await start('greeting:0');
    await ai.of(text).answer(text);

    expect(now()).toEqual([text]);
    expect(outcome(id('greeting:0'))).toBe('echoed');
  });

  it('retranslates from the original, however many times', async () => {
    const { ai, start, store, id } = open(greetings('Hello.'));
    for (const reply of ['一', '二', '三']) {
      await start('greeting:0');
      await ai.of('Hello.').answer(reply);
    }

    expect(ai.sent()).toEqual(['Hello.', 'Hello.', 'Hello.']);
    expect(store.getState().texts[id('greeting:0')]).toMatchObject({
      source: 'Hello.',
      written: '三',
      previous: { text: '二' },
    });
  });

  it('translates what is on the card when told to, and keeps that as the original', async () => {
    const { ai, start, flow, store, id } = open(greetings('Hello.'));
    await start('greeting:0');
    await ai.rest();
    store.dispatch({ type: 'greeting.set', index: 0, value: 'Brand new.' });

    flow.start([id('greeting:0')], 'current');
    await settle();
    await ai.of('Brand new.').answer('全新。');
    expect(store.getState().texts[id('greeting:0')].source).toBe('Brand new.');
  });

  it('describes the card in its own language, however much is already translated', async () => {
    // Sections land one at a time. Read off the card as it stands, the summary
    // would switch language halfway through a run.
    const { ai, start } = open(
      card({ name: 'Iris', description: 'A quiet mage.', alternate_greetings: ['Hello.'] }),
      { concurrency: 1 },
    );
    await start('description', 'greeting:0');
    await ai.of('A quiet mage.').answer('安靜的法師。');

    expect(ai.of('Hello.').prompt).toContain('設定摘要：A quiet mage.');
  });
});

describe('terms the translation left out', () => {
  const grail = [createTerm({ source: 'grail', target: '聖杯', origin: 'manual' })];

  it('are listed until every section that dropped one is put right', async () => {
    const { ai, start, flow } = open(greetings('The grail.', 'A grail.'), {}, grail);
    await start('greeting:0', 'greeting:1');
    await ai.of('The grail.').answer('杯子。');
    // Another section honouring it does not make up for the first.
    await ai.of('A grail.').answer('一個聖杯。');
    expect(flow.snapshot().unapplied).toEqual(['grail']);

    await start('greeting:0');
    await ai.of('The grail.').answer('聖杯。');
    expect(flow.snapshot().unapplied).toEqual([]);
  });

  it('go with the section', async () => {
    const { ai, start, flow, store } = open(greetings('The grail.'), {}, grail);
    await start('greeting:0');
    await ai.of('The grail.').answer('杯子。');
    store.dispatch({ type: 'greeting.remove', index: 0 });
    expect(flow.snapshot().unapplied).toEqual([]);
  });
});

describe('translated keys', () => {
  const three = card(
    lore(CHURCH, { keys: ['grail'], content: 'The grail.' }, { keys: ['blade'], content: 'x' }),
  );

  it('go to every entry in the run once anything is written, whatever became of it', async () => {
    const { ai, start, entry, outcome, id } = open(three);
    await start('lore:0', 'lore:1');
    await ai.of('church').answer();
    await ai.of('The grail.').fail(blocked());
    expect(entry(1).keys).toEqual(['grail']);

    await ai.of('The church stands.').answer('教會屹立。');
    expect(outcome(id('lore:1'))).toBe('failed:filtered');
    expect([entry(0).keys, entry(1).keys]).toEqual([['church', '教會'], ['grail', '聖杯']]);
    // Not part of this run, so nobody has said what it is called.
    expect(entry(2).keys).toEqual(['blade']);
  });

  it('go nowhere when nothing was written', async () => {
    const { ai, start, entry } = open(three);
    await start('lore:0');
    await ai.of('church').answer();
    await ai.of('The church stands.').fail(blocked());
    expect(entry(0).keys).toEqual(['church']);
  });

  it('are not owed to an entry because an earlier run wrote something', async () => {
    const { ai, start, entry } = open(card({ ...lore(CHURCH), alternate_greetings: ['A'] }));
    await start('greeting:0');
    await ai.of('A').answer('甲');
    await start('lore:0');
    await ai.of('church').answer();
    await ai.of('The church stands.').fail(blocked());
    expect(entry(0).keys).toEqual(['church']);
  });

  it('reach an entry that joins after the first section has landed', async () => {
    const { ai, start, entry } = open(card({ ...lore(CHURCH), alternate_greetings: ['A', 'B'] }));
    await start('greeting:0', 'greeting:1');
    await ai.of('A').answer('甲');
    await start('lore:0');
    await ai.of('church').answer();
    expect(entry(0).keys).toEqual(['church', '教會']);
  });

  it('reach an entry whose own translation was called off', async () => {
    const { ai, start, flow, entry } = open(
      card({ ...lore({ keys: ['blade', 'church'], content: 'x' }), alternate_greetings: ['A'] }),
      {},
      [createTerm({ source: 'blade', target: '魔刃', origin: 'manual' })],
    );
    await start('greeting:0', 'lore:0');
    await ai.of('A').answer('甲');
    expect(entry(0).keys).toEqual(['blade', 'church']);

    // What it is called is already known, even though the other name never came.
    flow.cancel();
    expect(entry(0).keys).toEqual(['blade', 'church', '魔刃']);
  });

  it('are not put back once somebody has removed one', async () => {
    const { ai, start, store, entry } = open(card({ ...lore(CHURCH), alternate_greetings: ['A'] }));
    await start('lore:0', 'greeting:0');
    await ai.of('church').answer();
    await ai.of('The church stands.').answer('教會屹立。');
    store.dispatch({ type: 'lore.removeKey', index: 0, field: 'keys', keyIndex: 1 });
    await ai.of('A').answer('甲');
    expect(entry(0).keys).toEqual(['church']);
  });
});

describe('the user goes first', () => {
  it('stops for a deleted section and nothing else', async () => {
    const { ai, start, store, greetings: now, flow, id } = open(greetings('A', 'B', 'C'));
    const a = id('greeting:0');
    await start('greeting:0', 'greeting:1', 'greeting:2');
    store.dispatch({ type: 'greeting.remove', index: 0 });
    expect(ai.of('A').aborted).toBe(true);

    await ai.of('B').answer('乙');
    await ai.of('C').answer('丙');
    expect(now()).toEqual(['乙', '丙']);
    expect(flow.snapshot().results).not.toHaveProperty(a);
  });

  it('forgets the result of a section deleted afterwards', async () => {
    const { ai, start, store, flow } = open(greetings('A', 'B'));
    await start('greeting:0', 'greeting:1');
    await ai.of('A').answer('甲');
    store.dispatch({ type: 'greeting.remove', index: 0 });
    expect(flow.snapshot().results).toEqual({});
  });

  it('follows a section that moves', async () => {
    const { ai, start, store, greetings: now } = open(greetings('A', 'B'));
    await start('greeting:0');
    store.dispatch({ type: 'greeting.move', index: 0, direction: 1 });
    await ai.of('A').answer('甲');
    expect(now()).toEqual(['B', '甲']);
  });

  it('keeps what was typed into a section being translated', async () => {
    const { ai, start, store, greetings: now, outcome, id } = open(greetings('A'));
    await start('greeting:0');
    store.dispatch({ type: 'greeting.set', index: 0, value: 'mine' });

    expect(ai.of('A').aborted).toBe(true);
    expect(outcome(id('greeting:0'))).toBe('unreached:edited');
    await settle();
    expect(now()).toEqual(['mine']);
  });

  it('sends what was typed into a section still waiting', async () => {
    const { ai, start, store } = open(greetings('A', 'B'), { concurrency: 1 });
    await start('greeting:0', 'greeting:1');
    store.dispatch({ type: 'greeting.set', index: 1, value: 'B, but better' });
    await ai.of('A').answer('甲');
    expect(ai.sent()).toEqual(['A', 'B, but better']);
  });

  it('leaves a translation alone when it is polished while waiting to be redone', async () => {
    const { ai, start, store, greetings: now, outcome, id } = open(greetings('A', 'B'), {
      concurrency: 1,
    });
    await start('greeting:1');
    await ai.of('B').answer('乙');

    await start('greeting:0', 'greeting:1');
    store.dispatch({ type: 'greeting.set', index: 1, value: '潤過的乙' });
    await ai.of('A').answer('甲');

    expect(ai.sent()).toEqual(['B', 'A']);
    expect(now()).toEqual(['甲', '潤過的乙']);
    expect(outcome(id('greeting:1'))).toBe('unreached:edited');
  });

  it('takes 還原 for an answer while the section is being redone', async () => {
    const { ai, start, store, greetings: now, outcome, id } = open(greetings('A'));
    await start('greeting:0');
    await ai.of('A').answer('甲');
    await start('greeting:0');
    store.dispatch({ type: 'section.revert', id: id('greeting:0') });
    await settle();

    expect(ai.of('A').aborted).toBe(true);
    expect(now()).toEqual(['A']);
    expect(outcome(id('greeting:0'))).toBe('unreached:edited');
  });

  it('does not send a section emptied while it waited', async () => {
    const { ai, start, store, busy, flow, id } = open(greetings('A', 'B'), { concurrency: 1 });
    await start('greeting:0', 'greeting:1');
    store.dispatch({ type: 'greeting.set', index: 1, value: '' });
    await ai.of('A').answer('甲');

    expect(ai.sent()).toEqual(['A']);
    expect(busy()).toBe(false);
    expect(Object.keys(flow.snapshot().results)).toEqual([id('greeting:0')]);
  });

  it('does not send a section twice, and lets another one join', async () => {
    const { ai, start } = open(greetings('A', 'B', 'C'));
    await start('greeting:0', 'greeting:1');
    await start('greeting:0');
    await start('greeting:2');
    expect(ai.sent()).toEqual(['A', 'B', 'C']);
  });
});

describe('cancelling', () => {
  it('stops one section and leaves the others', async () => {
    const { ai, start, flow, greetings: now, outcome, id } = open(greetings('A', 'B'));
    await start('greeting:0', 'greeting:1');
    flow.cancel(id('greeting:0'));
    expect(ai.of('A').aborted).toBe(true);
    expect(outcome(id('greeting:0'))).toBe('unreached:cancelled');

    await ai.of('B').answer('乙');
    expect(now()).toEqual(['A', '乙']);
  });

  it('stops everything at once, keeping what was already written', async () => {
    const { ai, start, flow, greetings: now, outcome, id, busy } = open(greetings('A', 'B', 'C'), {
      concurrency: 2,
    });
    await start('greeting:0', 'greeting:1', 'greeting:2');
    await ai.of('A').answer('甲');
    flow.cancel();
    expect(busy()).toBe(false);
    await settle();

    expect(ai.requests.slice(1).every((request) => request.aborted)).toBe(true);
    expect(now()).toEqual(['甲', 'B', 'C']);
    expect([0, 1, 2].map((i) => outcome(id(`greeting:${i}`)))).toEqual([
      'done', 'unreached:cancelled', 'unreached:cancelled',
    ]);
  });

  it('stops while names are being settled, without sending any prose', async () => {
    const { ai, start, flow, terms, outcome, id } = open(card(lore(CHURCH)));
    await start('lore:0');
    flow.cancel();
    await settle();

    expect(ai.of('church').aborted).toBe(true);
    expect(ai.sent()).toEqual(['定名:church']);
    expect(terms()).toEqual({});
    expect(flow.snapshot()).toMatchObject({ naming: false, namingFailed: undefined });
    expect(outcome(id('lore:0'))).toBe('unreached:cancelled');
  });

  it('stops settling names once nobody is waiting for them', async () => {
    const { ai, start, flow, id } = open(card({ ...lore(CHURCH), alternate_greetings: ['A'] }));
    await start('greeting:0', 'lore:0');
    flow.cancel(id('lore:0'));
    expect(ai.of('church').aborted).toBe(true);
    expect(ai.of('A').aborted).toBe(false);
  });

  it('can be started again straight away', async () => {
    const { ai, start, flow, greetings: now } = open(greetings('A'));
    await start('greeting:0');
    flow.cancel();
    await start('greeting:0');
    await ai.of('A').answer('甲');
    expect(now()).toEqual(['甲']);
  });
});

describe('when requests fail', () => {
  const five = greetings('A', 'B', 'C', 'D', 'E');
  const all = [0, 1, 2, 3, 4].map((i) => `greeting:${i}`);

  it('stops after two that would happen to every section', async () => {
    const { ai, start, outcome, id, busy } = open(five, { concurrency: 1 });
    await start(...all);
    await ai.of('A').fail(badKey());
    await ai.of('B').fail(badKey());

    expect(ai.sent()).toEqual(['A', 'B']);
    expect(busy()).toBe(false);
    expect(all.map((path) => outcome(id(path)))).toEqual([
      'failed:error', 'failed:error', ...Array(3).fill('unreached:stopped'),
    ]);
  });

  it.each([
    ['filtered', { filtered: true }, 1],
    ['tooLong', { tooLong: true }, 1],
    // A free tier measured by the minute throttles a long card halfway through.
    // Asked five times rather than three: that earns more patience than a hiccup.
    ['throttled', { status: 429, retryable: true, retryAfterMs: 0 }, 5],
  ])('goes on after any number that were %s', async (reason, why, attempts) => {
    const { ai, start, outcome, id } = open(five, { concurrency: 1 });
    await start(...all);
    for (const text of ['A', 'B', 'C', 'D', 'E']) {
      for (let i = 0; i < attempts; i++) {
        await ai.of(text).fail(new ProviderError('不行', why));
        // The wait before asking again, which is short here but still a wait.
        await settle();
      }
    }

    expect(ai.requests).toHaveLength(5 * attempts);
    expect(all.map((path) => outcome(id(path)))).toEqual(Array(5).fill(`failed:${reason}`));
  });

  it('puts up with a single one', async () => {
    const { ai, start, outcome, id } = open(five, { concurrency: 1 });
    await start(...all);
    await ai.of('A').fail(badKey());
    for (const text of ['B', 'C', 'D', 'E']) await ai.of(text).answer();
    expect(all.map((path) => outcome(id(path)))).toEqual(['failed:error', ...Array(4).fill('done')]);
  });

  it('starts counting afresh on the next run', async () => {
    const { ai, start, flow, id, outcome } = open(five, { concurrency: 1 });
    await start(...all);
    await ai.of('A').fail(badKey());
    await ai.of('B').fail(badKey());

    await start('greeting:2', 'greeting:3');
    // The last run's results went with it.
    expect(Object.keys(flow.snapshot().results)).toEqual([]);
    await ai.of('C').fail(badKey());
    await ai.of('D').answer('丁');
    expect(outcome(id('greeting:3'))).toBe('done');
  });
});

describe('one run, one set of answers', () => {
  it('keeps the settings and the names it began with', async () => {
    const { ai, start, store, settings } = open(greetings('The grail.', 'A grail.'), {
      concurrency: 1,
    }, [createTerm({ source: 'grail', target: '聖杯', origin: 'manual' })]);

    store.dispatch({ type: 'glossary.setStyleNotes', notes: '文言文' });
    await start('greeting:0', 'greeting:1');
    store.dispatch({ type: 'glossary.setStyleNotes', notes: '白話文' });
    settings.targetLang = 'English';
    store.dispatch({ type: 'glossary.patchTerm', index: 0, patch: { target: '聖盃' } });
    await ai.of('The grail.').answer('聖杯。');

    expect(ai.of('A grail.').prompt).toContain('grail => 聖杯');
    expect(ai.of('A grail.').prompt).toContain('翻譯成繁體中文');
    expect(ai.of('A grail.').prompt).toContain('文言文');

    await ai.of('A grail.').answer('一個聖杯。');
    await start('greeting:1');
    expect(ai.of('A grail.').prompt).toContain('grail => 聖盃');
    expect(ai.of('A grail.').prompt).toContain('翻譯成English');
    expect(ai.of('A grail.').prompt).toContain('白話文');
  });

  it('never has more requests out than it was allowed, names included', async () => {
    const { ai, start } = open(
      card({ ...lore(CHURCH), alternate_greetings: ['A', 'B', 'C'] }),
      { concurrency: 2 },
    );
    await start('greeting:0', 'greeting:1', 'greeting:2', 'lore:0');
    expect(ai.sent()).toEqual(['定名:church', 'A']);
    await ai.of('A').answer('甲');
    expect(ai.sent()).toEqual(['定名:church', 'A', 'B']);
  });

  it('ignores sections with nothing in them', async () => {
    const { ai, start, flow, busy } = open(greetings('A', '', '  '));
    await start('greeting:0');
    await ai.of('A').answer('甲');
    const before = flow.snapshot();

    await start('greeting:1', 'greeting:2');
    expect(ai.sent()).toEqual(['A']);
    expect(busy()).toBe(false);
    // Not a run at all, so what the last one had to say still stands.
    expect(flow.snapshot()).toBe(before);
  });
});

describe('closing the card', () => {
  it('ends the flow, and forgets what it had to say', async () => {
    const { ai, start, flow, greetings: now } = open(greetings('A', 'B'));
    await start('greeting:0', 'greeting:1');
    await ai.of('A').answer('甲');

    flow.close();
    expect(ai.of('B').aborted).toBe(true);
    expect(flow.snapshot()).toMatchObject({ sections: {}, results: {}, naming: false });

    await start('greeting:1');
    expect(ai.sent()).toEqual(['A', 'B']);
    expect(now()).toEqual(['甲', 'B']);
  });
});

describe('who is who', () => {
  it('goes along with every section, as it stood when they were started', async () => {
    const { ai, start, store } = open(greetings('A', 'B', 'C'), { concurrency: 1 });
    store.dispatch({ type: 'glossary.setCast', cast: 'Mira：女，Kaelen 的姐姐。' });
    await start('greeting:0', 'greeting:1');
    store.dispatch({ type: 'glossary.setCast', cast: 'Mira：女，Kaelen 的妹妹。' });
    await ai.rest();
    for (const text of ['A', 'B']) expect(ai.of(text).prompt).toContain('Kaelen 的姐姐');

    await start('greeting:2');
    expect(ai.of('C').prompt).toContain('Kaelen 的妹妹');
  });
});

describe('a translation that goes against who is who', () => {
  afterEach(() => void vi.useRealTimers());

  it('is asked for again, and says so in the report when that did not help', async () => {
    const text = 'His sister waits.';
    const { ai, start, flow, store, id } = open(greetings(text));
    store.dispatch({ type: 'glossary.setCast', cast: 'Mira：女，Kaelen 的姐姐。' });
    // Between one attempt and the next there is a wait.
    vi.useFakeTimers();
    void start('greeting:0');
    await vi.runAllTimersAsync();
    for (let attempt = 0; attempt < 3; attempt++) {
      void ai.of(text).answer('他的妹妹在等。');
      await vi.runAllTimersAsync();
    }

    expect(ai.requests).toHaveLength(3);
    expect(flow.snapshot().results[id('greeting:0')]).toMatchObject({
      kind: 'doubtful',
      issues: [{ kind: 'kin' }],
    });
  });
});

describe('watching it', () => {
  it('says what every section is doing', async () => {
    const { ai, start, flow, id } = open(card({ ...lore(CHURCH), alternate_greetings: ['A'] }));
    await start('greeting:0', 'lore:0');
    expect(flow.snapshot()).toMatchObject({
      naming: true,
      sections: { [id('greeting:0')]: 'running', [id('lore:0')]: 'queued' },
    });

    await ai.of('church').answer();
    expect(flow.snapshot()).toMatchObject({
      naming: false,
      sections: { [id('greeting:0')]: 'running', [id('lore:0')]: 'running' },
    });
  });

  it('hands out the same snapshot until something changes', async () => {
    const { ai, start, flow, store } = open(greetings('A', 'B'));
    let told = 0;
    const off = flow.subscribe(() => void told++);
    await start('greeting:0');

    const before = flow.snapshot();
    const heard = told;
    // Typing somewhere else is none of the flow's business.
    store.dispatch({ type: 'greeting.set', index: 1, value: 'B!' });
    expect(flow.snapshot()).toBe(before);
    expect(told).toBe(heard);

    await ai.of('A').answer('甲');
    expect(flow.snapshot()).not.toBe(before);
    expect(told).toBeGreaterThan(heard);

    off();
    const last = told;
    await start('greeting:0');
    expect(told).toBe(last);
  });
});
