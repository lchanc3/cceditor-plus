/**
 * What is said about a translation run: beside each button while it goes, and
 * in the report once it is over.
 */

import { describe, expect, it } from 'vitest';

import type { Outcome } from '../src/ai';
import { createEmptyCard } from '../src/card';
import { CardStore, createCardStore, openCard } from '../src/state/cardStore';
import {
  RunReport,
  describeReport,
  doubtsAfter,
  issuesOf,
  reportAfter,
  sectionStatuses,
} from '../src/state/report';
import { idAt } from '../src/state/sections';

const done: Outcome = { kind: 'done', text: '譯', converted: 0 };
const doubtful: Outcome = { kind: 'doubtful', text: '譯', converted: 0, issues: [] };
const echoed: Outcome = { kind: 'echoed' };
const failed: Outcome = { kind: 'failed', reason: 'filtered', message: '擋下' };
const cancelled: Outcome = { kind: 'unreached', reason: 'cancelled' };
const edited: Outcome = { kind: 'unreached', reason: 'edited' };

const run = (results: Record<string, Outcome>, namingFailed?: string): RunReport => ({
  results,
  namingFailed,
});

describe('beside each section', () => {
  it('shows where it is in the run, then how it went', () => {
    const { status, errors } = sectionStatuses({
      sections: { a: 'queued', b: 'running' },
      results: { c: done, d: doubtful, e: failed, f: echoed, g: cancelled, h: edited },
    });

    expect(status).toEqual({
      a: 'queued', b: 'running', c: 'done', d: 'done', e: 'error', f: 'error', g: 'idle', h: 'idle',
    });
    expect(errors.e).toBe('擋下');
    expect(errors.f).toContain('沒翻到');
    expect(Object.keys(errors)).toEqual(['e', 'f']);
  });
});

describe('when a run is over', () => {
  it('reports on a whole card however it went', () => {
    expect(reportAfter(null, run({ a: done }), true)).toEqual(run({ a: done }));
  });

  it('says nothing of one section that simply worked, failed or was called off', () => {
    // The button beside it already shows a tick, or the reason why not.
    for (const outcome of [done, failed, echoed, cancelled]) {
      expect(reportAfter(null, run({ a: outcome }), false)).toBeNull();
    }
  });

  it('speaks up when one section wants looking at', () => {
    expect(reportAfter(null, run({ a: doubtful }), false)).not.toBeNull();
    expect(reportAfter(null, run({ a: edited }), false)).not.toBeNull();
    // Translated, but with the source-language keys it had.
    expect(reportAfter(null, run({ a: done }, '金鑰無效'), false)).not.toBeNull();
    expect(reportAfter(null, run({ a: failed }, '金鑰無效'), false)).toBeNull();
  });

  it('leaves the open report alone when there is nothing to add', () => {
    const before = run({ a: done, b: failed });
    expect(reportAfter(before, run({}), true)).toBe(before);
    expect(reportAfter(before, run({ z: done }), false)).toBe(before);
  });

  it('brings the open report up to date when its own sections are tried again', () => {
    // Replaced by a report on the retry alone, the other failures would be gone
    // from the only place that lists them.
    const before = run({ a: done, b: failed, c: failed });
    expect(reportAfter(before, run({ b: done }), false)).toEqual(run({ a: done, b: done, c: failed }));
    expect(reportAfter(before, run({ b: done, c: echoed }), true)).toEqual(
      run({ a: done, b: done, c: echoed }),
    );
  });

  it('does not take back a translation that is still on the card', () => {
    const before = run({ a: done, b: failed });
    expect(reportAfter(before, run({ a: cancelled }), false)).toEqual(before);
    expect(reportAfter(before, run({ a: doubtful }), false)).toEqual(run({ a: doubtful, b: failed }));
  });

  it('starts a new one for sections the last did not cover', () => {
    const before = run({ a: failed });
    expect(reportAfter(before, run({ a: done, b: done }), true)).toEqual(run({ a: done, b: done }));
  });
});

describe('reading it against the card', () => {
  function open(...greetings: string[]) {
    const model = createEmptyCard();
    model.fields.description = 'A mage.';
    model.fields.alternate_greetings = greetings;
    return createCardStore(openCard({ model }));
  }
  const id = (store: CardStore, path: string) => idAt(store.getState().ids, path)!;

  it('lists sections in the order of the card, under the names they go by now', () => {
    const store = open('A', 'B');
    const [a, b] = [id(store, 'greeting:0'), id(store, 'greeting:1')];
    const report = run({ [b]: failed, [a]: done, description: done });
    store.dispatch({ type: 'greeting.move', index: 0, direction: 1 });

    expect(describeReport(report, store.getState()).sections.map((s) => [s.id, s.label])).toEqual([
      ['description', '角色描述'],
      [b, '其他開場白 #1'],
      [a, '其他開場白 #2'],
    ]);
  });

  it('drops a section that has since been deleted', () => {
    const store = open('A', 'B');
    const report = run({ [id(store, 'greeting:0')]: failed, [id(store, 'greeting:1')]: failed });
    store.dispatch({ type: 'greeting.remove', index: 0 });
    const { sections, retryable } = describeReport(report, store.getState());
    expect(sections).toHaveLength(1);
    expect(retryable).toEqual([id(store, 'greeting:0')]);
  });

  it('offers to retry whatever has no translation to show for the run', () => {
    const store = open('A', 'B', 'C', 'D', 'E');
    const ids = [0, 1, 2, 3, 4].map((i) => id(store, `greeting:${i}`));
    const outcomes = [done, doubtful, echoed, failed, cancelled];
    const report = run(Object.fromEntries(ids.map((each, i) => [each, outcomes[i]])));
    expect(describeReport(report, store.getState()).retryable).toEqual(ids.slice(2));
  });

  it('does not offer to write over a translation that was being polished', () => {
    const store = open('A', 'B');
    const [a, b] = [id(store, 'greeting:0'), id(store, 'greeting:1')];
    store.dispatch({ type: 'section.landed', id: a, over: 'A', source: 'A', text: '甲' });
    store.dispatch({ type: 'greeting.set', index: 0, value: '潤過的甲' });
    store.dispatch({ type: 'greeting.set', index: 1, value: 'B, but better' });

    // One is a finished translation in somebody's own words. The other is still
    // an original, only a newer one.
    expect(describeReport(run({ [a]: edited, [b]: edited }), store.getState()).retryable).toEqual([b]);
  });
});

describe('what is still to be looked at', () => {
  const issues = [{ kind: 'script' as const, message: '一個字' }];
  const raised: Outcome = { kind: 'doubtful', text: '譯', converted: 1, issues };

  const doubt = { text: '譯', issues };

  it('outlives the run that raised it', () => {
    const first = doubtsAfter({}, run({ a: raised, b: done }));
    expect(first).toEqual({ a: doubt });
    expect(doubtsAfter(first, run({ b: done }))).toEqual({ a: doubt });
  });

  it('goes when the section is translated again without trouble', () => {
    expect(doubtsAfter({ a: doubt }, run({ a: done }))).toEqual({});
  });

  it('stays while the translation it was about is still on the card', () => {
    for (const outcome of [echoed, failed, cancelled, edited]) {
      expect(doubtsAfter({ a: doubt }, run({ a: outcome }))).toEqual({ a: doubt });
    }
  });

  it('is only shown for the version it is about', () => {
    expect(issuesOf(doubt, { source: 'x', written: '譯' })).toEqual(issues);
    expect(issuesOf(doubt, { source: 'x', written: '上一版' })).toEqual([]);
    expect(issuesOf(doubt, undefined)).toEqual([]);
    expect(issuesOf(undefined, { source: 'x', written: '譯' })).toEqual([]);
  });
});
