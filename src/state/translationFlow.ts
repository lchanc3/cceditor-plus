/**
 * The translation flow: from asking for a section to its translation being on
 * the card.
 *
 * One card has one flow, for as long as it is open. Translating a section, the
 * whole card, or whatever failed last time are all `start` with different ids,
 * so there is one order of doing things and one place that knows it:
 *
 *     settle the names → translate → judge → write → add the translated keys
 *
 * Whatever the user does meanwhile goes first. Editing, deleting or moving a
 * section never needs a word said to the flow: it watches the card, and gives way.
 */

import {
  Outcome,
  Provider,
  TranslateOptions,
  UnreachedReason,
  cardContext,
  decideTranslations,
  describeError,
  failure,
  judge,
  landedText,
  sectionContext,
  translateText,
} from '../ai';
import {
  GlossaryTerm,
  isDecided,
  namesToSettle,
  termsInText,
  unappliedTerms,
} from '../glossary';
import { CardState, CardStore, addTermKeys } from './cardStore';
import {
  SectionId,
  entryAt,
  isReverted,
  originals,
  pathOf,
  readSection,
  sourceFor,
} from './sections';

export interface FlowSettings extends Pick<TranslateOptions, 'targetLang' | 'temperature' | 'gate'> {
  provider: Provider;
  /** Requests out at once, those settling names included. */
  concurrency: number;
}

/** `source`: from the original. `current`: from what the card says now, which becomes the original. */
export type TranslateFrom = 'source' | 'current';

export interface FlowSnapshot {
  /** Sections still being worked on. Empty means the flow is idle. */
  sections: Readonly<Record<SectionId, 'queued' | 'running'>>;
  /** What became of the others, since the flow was last idle. */
  results: Readonly<Record<SectionId, Outcome>>;
  naming: boolean;
  /** Why some names were not settled. The sections went ahead without them. */
  namingFailed: string | undefined;
  /** Terms that the latest translation of some section did not honour. */
  unapplied: readonly string[];
}

export interface TranslationFlow {
  /** Sections already in the flow are left to finish, and blank ones are ignored. */
  start(ids: SectionId[], from?: TranslateFrom): void;
  /** One section, or everything. Whatever is already on the card stays. */
  cancel(id?: SectionId): void;
  /** For good, along with the card. */
  close(): void;
  /** The same object until something changes. */
  snapshot(): FlowSnapshot;
  subscribe(listener: () => void): () => void;
}

/**
 * What one `start` goes by, fixed at that moment.
 *
 * A name or a setting changed halfway takes effect on the next start. Applied at
 * once it would leave one card translated two ways, with nothing to show where
 * the line falls.
 */
interface Terms {
  settings: FlowSettings;
  styleNotes: string;
  cast: string;
  glossary: GlossaryTerm[];
}

interface Job {
  id: SectionId;
  from: TranslateFrom;
  terms: Terms;
  state: 'queued' | 'running';
  /** What the card says. While running, the only text the translation may replace. */
  onCard: string;
  /** Names it is waiting for. */
  needs: GlossaryTerm[];
  /** The text `needs` was worked out from. */
  checked?: string;
  controller: AbortController;
}

/**
 * How many failures that are not about the text end the run.
 *
 * A blocked section says nothing about the others — character cards trip
 * content filters routinely. Nor does a rate limit: a free tier measured in
 * requests per minute will throttle a long card halfway through, and stopping
 * there would throw away the half that had not run yet.
 *
 * Anything else — a bad key, a wrong model name, an unreachable endpoint —
 * fails every section identically, and has already been retried by the time it
 * lands here. Two is enough to tell that apart without spending twenty requests
 * to learn the key is wrong, while still tolerating one unlucky section.
 */
const FATAL_FAILURE_LIMIT = 2;

const nameOf = (term: GlossaryTerm): string => term.source.toLowerCase();

export function createTranslationFlow(
  store: CardStore,
  settings: () => FlowSettings,
): TranslationFlow {
  const listeners = new Set<() => void>();
  let closed = false;
  let view: FlowSnapshot | null = null;

  const jobs = new Map<SectionId, Job>();
  /** The one request settling names. Two at once could not agree with each other. */
  let asking: { names: Set<string>; controller: AbortController } | null = null;
  /** Terms each section's translation left out. Kept between runs, until it is redone. */
  const missed = new Map<SectionId, string[]>();

  // Since the flow was last idle.
  let results: Record<SectionId, Outcome> = {};
  let namingFailed: string | undefined;
  let failures = 0;
  let written = false;
  const inUse = new Set<Terms>();
  /** Entries still to be given their translated keys. */
  const entries = new Map<SectionId, Terms>();

  const queued = (): Job[] => [...jobs.values()].filter((job) => job.state === 'queued');

  const requestsOut = (): number =>
    [...jobs.values()].filter((job) => job.state === 'running').length + (asking ? 1 : 0);

  function read(state: CardState, id: SectionId): string | null {
    const path = pathOf(state.ids, id);
    return path !== null ? readSection(state.model.fields, path) : null;
  }

  const contentOf = (state: CardState, { id, from, onCard }: Pick<Job, 'id' | 'from' | 'onCard'>) =>
    from === 'current' ? onCard : sourceFor(state.texts[id], onCard).source;

  function tell(): void {
    view = null;
    for (const listener of [...listeners]) listener();
  }

  function stop(job: Job, reason: UnreachedReason): void {
    job.controller.abort();
    jobs.delete(job.id);
    results[job.id] = { kind: 'unreached', reason };
  }

  /** Do whatever can be done now. Called after every change, and it is the only thing that is. */
  function advance(): void {
    if (closed) return;
    findNames();
    askForNames();
    for (const job of queued()) {
      if (job.needs.length > 0) continue;
      if (requestsOut() >= job.terms.settings.concurrency) break;
      void translate(job);
    }
    addKeys();
    tell();
  }

  // ---- names ---------------------------------------------------------------

  /** Work out which names each waiting section needs settled first. */
  function findNames(): void {
    const state = store.getState();
    const waiting = queued();
    const fresh = waiting.filter((job) => job.checked !== contentOf(state, job));
    if (fresh.length === 0) return;

    for (const job of fresh) {
      const path = pathOf(state.ids, job.id)!;
      job.checked = contentOf(state, job);
      job.needs = namesToSettle(
        job.checked,
        entryAt(state.model.fields, path),
        job.terms.glossary,
      );
    }

    // A name one section brings in is also waited for by the others that use it.
    const all = [...new Map(waiting.flatMap((job) => job.needs).map((t) => [nameOf(t), t])).values()];
    for (const job of waiting) {
      const known = new Set([...job.terms.glossary.filter(isDecided), ...job.needs].map(nameOf));
      const others = all.filter((term) => !known.has(nameOf(term)));
      job.needs = [...job.needs, ...termsInText(job.checked!, others)];
    }
  }

  function askForNames(): void {
    // Somebody may have answered since the section was looked at.
    settled(store.getState().glossary.glossary.filter(isDecided).map(nameOf));

    const wanted = new Map<string, { term: GlossaryTerm; terms: Terms }>();
    for (const { needs, terms } of queued()) {
      for (const term of needs) {
        if (!wanted.has(nameOf(term))) wanted.set(nameOf(term), { term, terms });
      }
    }

    if (asking) {
      if ([...asking.names].some((name) => wanted.has(name))) return;
      asking.controller.abort();
      asking = null;
    }

    const [first] = wanted.values();
    if (!first || requestsOut() >= first.terms.settings.concurrency) return;
    void settleNames([...wanted.values()].map(({ term }) => term), first.terms.settings);
  }

  async function settleNames(names: GlossaryTerm[], using: FlowSettings): Promise<void> {
    const request = { names: new Set(names.map(nameOf)), controller: new AbortController() };
    asking = request;

    const state = store.getState();
    const { provider, targetLang, gate } = using;
    let failed: string | undefined;

    try {
      await decideTranslations(
        provider,
        originals(state.model.fields, state),
        [...state.glossary.glossary.filter(isDecided), ...names],
        {
          targetLang,
          gate,
          signal: request.controller.signal,
          onFound: (decided) => {
            if (asking !== request || decided.length === 0) return;
            store.dispatch({ type: 'glossary.setLangs', targetLang });
            store.dispatch({ type: 'glossary.merge', terms: decided });
            // What needs nothing more can go while the rest are being settled.
            advance();
          },
        },
      );
    } catch (error) {
      failed = describeError(error);
    }

    // Called off, in which case nobody is waiting to hear.
    if (asking !== request) return;
    asking = null;
    namingFailed = failed ?? namingFailed;
    // Any name still open is one the model left out or never got to. The text is
    // worth more than the name, so the sections go ahead without it.
    settled(request.names);
    advance();
  }

  /** These names are as decided as they are going to be. Stop waiting for them. */
  function settled(names: Iterable<string>): void {
    const done = new Set(names);
    const decided = store
      .getState()
      .glossary.glossary.filter((term) => isDecided(term) && done.has(nameOf(term)));

    const awaited = new Set<string>();
    for (const job of queued()) {
      for (const term of job.needs) if (done.has(nameOf(term))) awaited.add(nameOf(term));
      job.needs = job.needs.filter((term) => !done.has(nameOf(term)));
    }

    for (const terms of inUse) {
      const own = new Set(terms.glossary.filter(isDecided).map(nameOf));
      const news = decided.filter((term) => awaited.has(nameOf(term)) && !own.has(nameOf(term)));
      if (news.length === 0) continue;
      const replaced = new Set(news.map(nameOf));
      terms.glossary = [...terms.glossary.filter((term) => !replaced.has(nameOf(term))), ...news];
    }
  }

  // ---- text ----------------------------------------------------------------

  async function translate(job: Job): Promise<void> {
    const state = store.getState();
    const { settings: using, styleNotes, cast, glossary } = job.terms;
    const { provider, targetLang, temperature, gate } = using;
    const source = contentOf(state, job);

    // Emptied while it waited.
    if (source.trim() === '') {
      jobs.delete(job.id);
      return;
    }
    job.state = 'running';

    const path = pathOf(state.ids, job.id)!;
    const fields = originals(state.model.fields, state);
    let outcome: Outcome;
    try {
      const answer = await translateText(provider, source, {
        targetLang,
        temperature,
        gate,
        glossary,
        styleNotes,
        cast,
        card: cardContext(fields, path),
        section: sectionContext(fields, path),
        signal: job.controller.signal,
      });
      outcome = judge(source, answer, { targetLang, glossary, cast });
    } catch (error) {
      outcome = failure(error);
    }

    // Stopped, in which case what became of it has already been said.
    if (jobs.get(job.id) !== job) return;
    // Before writing, so that the flow does not take its own hand for the user's.
    jobs.delete(job.id);
    results[job.id] = outcome;

    const text = landedText(outcome);
    if (text !== null) {
      written = true;
      missed.set(job.id, unappliedTerms(source, text, glossary).map((term) => term.source));
      store.dispatch({ type: 'section.landed', id: job.id, over: job.onCard, source, text });
    }

    // Blocked, throttled and over-long are about this one section. Anything
    // else would happen to every section after it as well.
    if (outcome.kind === 'failed' && outcome.reason === 'error') failures++;
    if (failures >= FATAL_FAILURE_LIMIT) for (const other of queued()) stop(other, 'stopped');

    advance();
  }

  /**
   * Give the entries their translated keys, once there is a translation to match.
   *
   * What became of an entry's own text does not matter. A key is matched against
   * what the reader types, and once any of the card reads in the new language
   * the reader types in it too. Each entry gets them once, so a key somebody
   * takes off again stays off.
   */
  function addKeys(): void {
    if (!written) return;
    for (const [id, { glossary }] of [...entries]) {
      if (jobs.get(id)?.needs.length) continue;
      entries.delete(id);
      addTermKeys(store, id, glossary);
    }
  }

  // ---- the card ------------------------------------------------------------

  /** The card changed, and only the user can have changed it. */
  function giveWay(): void {
    const state = store.getState();
    let changed = false;

    for (const job of [...jobs.values()]) {
      const onCard = read(state, job.id);
      if (onCard === job.onCard) continue;

      if (onCard === null) {
        job.controller.abort();
        jobs.delete(job.id);
        changed = true;
        continue;
      }

      const kept = state.texts[job.id];
      const translated = kept !== undefined && !isReverted(kept);
      if (job.state === 'running' || (job.from === 'source' && translated)) {
        // Sent already, or a translation being polished: either way what the
        // flow would write is not what the user is asking for any more.
        stop(job, 'edited');
        changed = true;
      } else {
        // Still waiting, so it simply goes as it now reads.
        job.onCard = onCard;
      }
    }

    for (const id of new Set([...Object.keys(results), ...missed.keys()])) {
      if (pathOf(state.ids, id) !== null) continue;
      delete results[id];
      missed.delete(id);
      changed = true;
    }

    if (changed) advance();
  }

  const unwatch = store.subscribe(giveWay);

  function close(): void {
    if (closed) return;
    closed = true;
    unwatch();
    asking?.controller.abort();
    asking = null;
    for (const job of jobs.values()) job.controller.abort();
    jobs.clear();
    entries.clear();
    missed.clear();
    results = {};
    namingFailed = undefined;
    tell();
  }

  return {
    start(ids, from = 'source') {
      if (closed) return;
      const state = store.getState();
      const terms: Terms = {
        settings: { ...settings() },
        styleNotes: state.glossary.styleNotes,
        cast: state.glossary.cast,
        glossary: state.glossary.glossary,
      };

      const added: Job[] = [];
      for (const id of new Set(ids)) {
        const onCard = read(state, id);
        if (onCard === null || jobs.has(id)) continue;
        if (contentOf(state, { id, from, onCard }).trim() === '') continue;
        added.push({
          id, from, terms, onCard, state: 'queued', needs: [], controller: new AbortController(),
        });
      }
      if (added.length === 0) return;

      if (jobs.size === 0) {
        results = {};
        namingFailed = undefined;
        written = false;
        inUse.clear();
        entries.clear();
      }
      // Asked for by hand, so whatever went wrong before is worth another try.
      failures = 0;
      inUse.add(terms);

      for (const job of added) {
        jobs.set(job.id, job);
        delete results[job.id];
        if (state.ids.lore.includes(job.id)) entries.set(job.id, terms);
      }
      advance();
    },

    cancel(id) {
      const stopping = [...jobs.values()].filter((job) => id === undefined || job.id === id);
      if (stopping.length === 0) return;
      for (const job of stopping) stop(job, 'cancelled');
      advance();
    },

    close,

    snapshot() {
      view ??= {
        sections: Object.fromEntries([...jobs.values()].map((job) => [job.id, job.state])),
        results: { ...results },
        naming: asking !== null,
        namingFailed,
        unapplied: [...new Set([...missed.values()].flat())],
      };
      return view;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
