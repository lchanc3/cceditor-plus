import { useSyncExternalStore } from 'react';

import {
  CardFields,
  CardModel,
  CardOrigin,
  Lorebook,
  LorebookEntry,
  createEmptyLorebookEntry,
} from '../card';
import {
  GLOSSARY_NAMESPACE,
  GlossaryTerm,
  TermOrigin,
  TranslationMeta,
  createTerm,
  createTranslationMeta,
  isDecided,
  mergeTerms,
  readTranslationMeta,
  seedTerms,
  translatedKeysFor,
  writeTranslationMeta,
} from '../glossary';
import {
  SectionId,
  SectionIds,
  Swap,
  TextsById,
  afterLanding,
  entryAt,
  identify,
  originals,
  pathOf,
  readSection,
  restoreSections,
  swapPrevious,
  swapSource,
  swapped,
  withNew,
  without,
  writeSection,
} from './sections';
import type { Draft } from '../lib/draft';

export interface CardState {
  model: CardModel;
  /** Original PNG bytes, reused verbatim when exporting so artwork is untouched. */
  imageBytes: Uint8Array | null;
  /** What it was read out of. Null for a blank card, and for one back from a draft. */
  origin: CardOrigin | null;
  warnings: string[];
  /** Edited since it was opened, so there is a draft of it. */
  dirty: boolean;
  /** There is a file of it as it stands. */
  exported: boolean;
  /**
   * What `model.fields.extensions` carries, as it is being typed.
   *
   * The card is what a draft and every export take the glossary from, and it
   * holds it trimmed and stripped of defaults. Reading that back at every
   * keystroke would eat the space somebody just typed, hence the second copy.
   * `withFields` keeps the two in step, whichever way the card was changed.
   */
  glossary: TranslationMeta;
  /** Which section is which, however they are moved. In step with the card's lists. */
  ids: SectionIds;
  /** What each translated section keeps besides the text on the card. */
  texts: TextsById;
  /** What the character was called before anybody renamed it. Empty on a new card. */
  originalName: string;
}

export type KeyField = 'keys' | 'secondary_keys';

/**
 * The fields that can be replaced whole. The two lists cannot: every greeting
 * and entry has an identity, and swapping the array out from under them would
 * leave the identities describing a card that is no longer there.
 */
export type EditableField = Exclude<keyof CardFields, 'alternate_greetings' | 'character_book'>;

type Extensions = CardFields['extensions'];

export type CardAction =
  | { type: 'setField'; key: EditableField; value: CardFields[EditableField] }
  /**
   * A translation of `source`, arriving for a section that read `over` when it
   * was sent. Dropped if the section is gone or reads differently by now: what
   * somebody typed in the meantime outranks it.
   */
  | { type: 'section.landed'; id: SectionId; over: string; source: string; text: string }
  /** Between the original and the translation. */
  | { type: 'section.revert'; id: SectionId }
  /** Between the translation and the one the last run replaced. */
  | { type: 'section.previous'; id: SectionId }
  /**
   * The raw extensions, edited by hand from how they read when the editing began.
   * Only what was changed is taken over: the glossary lives in there too, and a
   * translation may have added to it meanwhile.
   */
  | { type: 'extensions.edit'; from: Extensions; to: Extensions }
  | { type: 'greeting.set'; index: number; value: string }
  | { type: 'greeting.add' }
  | { type: 'greeting.remove'; index: number }
  | { type: 'greeting.move'; index: number; direction: -1 | 1 }
  | { type: 'lore.add' }
  | { type: 'lore.remove'; index: number }
  | { type: 'lore.patch'; index: number; patch: Partial<LorebookEntry> }
  | { type: 'lore.addKeys'; index: number; field: KeyField; raw: string }
  /**
   * Appends already-split keys — translated terms may contain a comma. By
   * identity, because they are worked out for an entry that may have moved.
   */
  | { type: 'lore.addKeyList'; id: SectionId; field: KeyField; keys: string[] }
  | { type: 'lore.removeKey'; index: number; field: KeyField; keyIndex: number }
  | { type: 'lore.patchBook'; patch: Partial<Omit<Lorebook, 'entries'>> }
  | { type: 'glossary.merge'; terms: GlossaryTerm[] }
  | { type: 'glossary.seed' }
  | { type: 'glossary.addTerm'; term: GlossaryTerm }
  | { type: 'glossary.patchTerm'; index: number; patch: Partial<GlossaryTerm> }
  | { type: 'glossary.removeTerm'; index: number }
  | { type: 'glossary.setStyleNotes'; notes: string }
  | { type: 'glossary.setCast'; cast: string }
  | { type: 'glossary.setLangs'; sourceLang?: string; targetLang?: string }
  | { type: 'glossary.clear' }
  | { type: 'replaceImage'; bytes: Uint8Array }
  | { type: 'exported' }
  | { type: 'dismissWarnings' };

/** Splitting on both ASCII and full-width separators; card authors use either. */
export function splitKeys(raw: string): string[] {
  return raw
    .split(/[,、，;；]/)
    .map((key) => key.trim())
    .filter((key) => key !== '');
}

/**
 * The card with some fields replaced. Everything that changes a field ends up here.
 *
 * The glossary is one of them, so whoever replaces the extensions, for whatever
 * reason, may have replaced it: the working copy is then read from the card again.
 */
function withFields(state: CardState, fields: Partial<CardFields>): CardState {
  const model = { ...state.model, fields: { ...state.model.fields, ...fields } };
  const block = ({ extensions }: CardFields) => extensions[GLOSSARY_NAMESPACE];
  const same = block(model.fields) === block(state.model.fields);
  return {
    ...state,
    model,
    glossary: same ? state.glossary : hydrate(model),
    dirty: true,
    exported: false,
  };
}

function emptyBook(): Lorebook {
  return { name: '', extensions: {}, entries: [] };
}

function withEntries(state: CardState, update: (entries: LorebookEntry[]) => LorebookEntry[]): CardState {
  const book = state.model.fields.character_book ?? emptyBook();
  return withFields(state, { character_book: { ...book, entries: update(book.entries) } });
}

/**
 * Append the keys this entry does not already carry.
 *
 * The list being added is checked against itself as it goes, not only against
 * the keys already there. A batch of translated keys routinely repeats itself,
 * because several spellings of one thing translate to one word: an entry keyed
 * on `7 yo`, `7 year-old`, `7 years old` and `age: 7` gets four identical 7歲
 * back, and a fixed "not already present" test lets all four through.
 *
 * Case is ignored, which is what an entry does by default. A key that differs
 * from an existing one only in case is not a second trigger worth carrying —
 * and nothing appended here is ever a deliberate case variant, since it comes
 * from the glossary or from a translator.
 */
function appendKeys(entry: LorebookEntry, field: KeyField, keys: string[]): LorebookEntry {
  const current = entry[field] ?? [];
  const seen = new Set(current.map((key) => key.trim().toLowerCase()));
  const added: string[] = [];

  for (const raw of keys) {
    const key = raw.trim();
    const folded = key.toLowerCase();
    if (key === '' || seen.has(folded)) continue;
    seen.add(folded);
    added.push(key);
  }

  return added.length === 0 ? entry : { ...entry, [field]: [...current, ...added] };
}

/** Drop what a section kept, once the section itself is gone. */
function withoutTexts(texts: TextsById, id: SectionId): TextsById {
  if (!(id in texts)) return texts;
  const { [id]: _, ...rest } = texts;
  return rest;
}

/** Put a swap's text on the card and its record beside it. */
function withSwap(
  state: CardState,
  id: SectionId,
  swap: (texts: TextsById[string], onCard: string) => Swap | null,
): CardState {
  const texts = state.texts[id];
  const path = pathOf(state.ids, id);
  if (!texts || path === null) return state;

  const onCard = readSection(state.model.fields, path);
  const result = onCard === null ? null : swap(texts, onCard);
  if (!result) return state;

  return {
    ...withSection(state, path, result.onCard),
    texts: { ...state.texts, [id]: result.texts },
  };
}

/** The card with one section's text replaced, and whatever hangs on that text along with it. */
const withSection = (
  state: CardState,
  path: string,
  text: string,
  by?: NameChosenBy,
): CardState =>
  path === 'name'
    ? withName(state, text, by)
    : withFields(state, writeSection(state.model.fields, path, text));

/** The glossary as it was typed or decided, and its stored form on the card. */
function withGlossary(state: CardState, meta: TranslationMeta): CardState {
  return {
    ...withFields(state, { extensions: writeTranslationMeta(state.model.fields, meta) }),
    glossary: meta,
  };
}

/** Change the term list, leaving the rest of the metadata alone. */
function withTerms(state: CardState, update: (terms: GlossaryTerm[]) => GlossaryTerm[]): CardState {
  return withGlossary(state, { ...state.glossary, glossary: update(state.glossary.glossary) });
}

/** What the card already carries, or an empty glossary if it carries nothing. */
const hydrate = (model: CardModel): TranslationMeta =>
  readTranslationMeta(model.fields) ?? createTranslationMeta();

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the name on this card was translated from, or the name itself. */
function nameBefore(model: CardModel): string {
  const name = model.fields.name.trim();
  const renamed = hydrate(model).glossary.find(
    (term) => name !== '' && !term.keepOriginal && sameName(term.target, name),
  );
  return renamed?.source ?? name;
}

type NameChosenBy = Extract<TermOrigin, 'manual' | 'ai'>;

/**
 * The card under a new name.
 *
 * Typing one in is how a character gets renamed, and `{{char}}` follows by
 * itself. Prose that spells the old name out does not, and a model left to
 * itself may well transliterate it into a third. So the new name goes into the
 * glossary as what the old one becomes, and every pass takes it from there.
 *
 * This runs on every keystroke: whatever it wrote for the previous one is its
 * own to change or take back. A name a model chose does no more than that, so it
 * cannot overrule what somebody put in the glossary.
 */
function withName(state: CardState, name: string, by: NameChosenBy = 'manual'): CardState {
  const was = state.originalName;
  const next = { ...withFields(state, { name }), texts: withOldName(state.texts, was, name) };
  if (was === '') return next;

  const now = name.trim();
  const term = state.glossary.glossary.find(({ source }) => sameName(source, was));
  if (term?.locked) return next;
  const own = !term || (!term.keepOriginal && sameName(term.target, state.model.fields.name));

  // `Kassia v2` is a label on the same name, not another one.
  if (now !== '' && !now.toLowerCase().includes(was.toLowerCase())) {
    if (by === 'ai' && term && isDecided(term) && !own) return next;
    const settled: GlossaryTerm = {
      ...(term ?? createTerm({ source: was, kind: 'person' })),
      target: now,
      keepOriginal: false,
      origin: by,
    };
    return withTerms(next, (terms) =>
      term ? terms.map((old) => (old === term ? settled : old)) : [...terms, settled],
    );
  }

  if (!term || !own) return next;
  // An emptied box is usually on its way to another name, so the aliases stay.
  const keep = now === '' || term.aliases.length > 0;
  return withTerms(next, (terms) =>
    terms.flatMap((old) => (old !== term ? [old] : keep ? [{ ...old, target: '' }] : [])),
  );
}

/**
 * The way back to the old name.
 *
 * Every other section gets one by being translated. A character is as often
 * renamed by hand, and that is as much a translation of the name as any.
 */
function withOldName(texts: TextsById, was: string, name: string): TextsById {
  const { name: kept } = texts;
  const same = name.trim() === was;
  if (!kept) return same || was === '' ? texts : { ...texts, name: { source: was } };
  const nothingElse = !kept.written && !kept.parked && !kept.previous;
  return same && nothingElse ? withoutTexts(texts, 'name') : texts;
}

/** What the character was called before it was renamed, or null if it was not. */
export function renamedFrom({ model, glossary, originalName }: CardState): string | null {
  const { name } = model.fields;
  const renamed = glossary.glossary.some(
    (term) =>
      !term.keepOriginal && sameName(term.source, originalName) && sameName(term.target, name),
  );
  return renamed && name.trim() !== '' && !sameName(name, originalName) ? originalName : null;
}

/** A card as it was read from a file, or a new one. */
export function openCard({
  model,
  imageBytes,
  origin = null,
  warnings = [],
}: Pick<CardState, 'model'> &
  Partial<Pick<CardState, 'origin' | 'warnings'>> & { imageBytes?: Uint8Array }): CardState {
  const originalName = nameBefore(model);
  return {
    model,
    imageBytes: imageBytes ?? null,
    origin,
    warnings,
    dirty: false,
    exported: false,
    // Reading the glossary back off the card is what stops the names drifting
    // between one editing session and the next.
    glossary: hydrate(model),
    ids: identify(model.fields),
    texts: withOldName({}, originalName, model.fields.name),
    originalName,
  };
}

/** A card picked up where its draft left off. */
export function reopenDraft({
  model,
  imageBytes,
  sections,
  reverts,
  exported = false,
}: Omit<Draft, 'savedAt'>): CardState {
  const card = openCard({ model, imageBytes });
  // Carried through the draft, so closing the tab after a bad run is not itself
  // the thing that makes it permanent.
  const { ids, texts } = restoreSections(model.fields, sections, reverts);
  // The draft wrote the old name down. A bare card only has its glossary to work
  // it out from, and that stops knowing once somebody deletes the term.
  const originalName = texts.name?.source.trim() || card.originalName;
  return {
    ...card,
    ids,
    texts: withOldName(texts, originalName, model.fields.name),
    originalName,
    dirty: true,
    exported,
  };
}

/**
 * What closing this card would lose for good. An export carries the card, and its
 * glossary unless that was left out on purpose, but never the originals: those
 * only live in the draft.
 */
export function lostByLeaving({ dirty, exported, texts }: CardState): 'work' | 'originals' | null {
  if (!dirty) return null;
  if (!exported) return 'work';
  return Object.keys(texts).length > 0 ? 'originals' : null;
}

export function cardReducer(state: CardState, action: CardAction): CardState {
  switch (action.type) {
    case 'setField':
      if (action.key === 'name') return withName(state, action.value as string);
      return withFields(state, { [action.key]: action.value } as Partial<CardFields>);

    case 'section.landed': {
      const path = pathOf(state.ids, action.id);
      if (path === null) return state;
      if (readSection(state.model.fields, path) !== action.over) return state;

      return {
        ...withSection(state, path, action.text, 'ai'),
        texts: {
          ...state.texts,
          [action.id]: afterLanding(
            state.texts[action.id],
            action.over,
            action.source,
            action.text,
          ),
        },
      };
    }

    case 'section.revert':
      return withSwap(state, action.id, swapSource);

    case 'section.previous':
      return withSwap(state, action.id, swapPrevious);

    case 'extensions.edit': {
      const { from, to } = action;
      const same = (key: string) => JSON.stringify(from[key]) === JSON.stringify(to[key]);
      const changed = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter(
        (key) => !same(key),
      );
      if (changed.length === 0) return state;

      const extensions = { ...state.model.fields.extensions };
      for (const key of changed) {
        if (key in to) extensions[key] = to[key];
        else delete extensions[key];
      }
      return withFields(state, { extensions });
    }

    case 'greeting.set': {
      const next = [...state.model.fields.alternate_greetings];
      next[action.index] = action.value;
      return withFields(state, { alternate_greetings: next });
    }

    case 'greeting.add':
      return {
        ...withFields(state, {
          alternate_greetings: [...state.model.fields.alternate_greetings, ''],
        }),
        ids: withNew(state.ids, 'greeting'),
      };

    case 'greeting.remove':
      return {
        ...withFields(state, {
          alternate_greetings: state.model.fields.alternate_greetings.filter(
            (_, i) => i !== action.index,
          ),
        }),
        ids: without(state.ids, 'greeting', action.index),
        texts: withoutTexts(state.texts, state.ids.greetings[action.index]),
      };

    case 'greeting.move': {
      const next = [...state.model.fields.alternate_greetings];
      const target = action.index + action.direction;
      if (target < 0 || target >= next.length) return state;
      [next[action.index], next[target]] = [next[target], next[action.index]];
      return {
        ...withFields(state, { alternate_greetings: next }),
        ids: swapped(state.ids, 'greeting', action.index, target),
      };
    }

    case 'lore.add':
      return {
        ...withEntries(state, (entries) => [...entries, createEmptyLorebookEntry(entries.length)]),
        ids: withNew(state.ids, 'lore'),
      };

    case 'lore.remove':
      return {
        ...withEntries(state, (entries) => entries.filter((_, i) => i !== action.index)),
        ids: without(state.ids, 'lore', action.index),
        texts: withoutTexts(state.texts, state.ids.lore[action.index]),
      };

    case 'lore.patch':
      return withEntries(state, (entries) =>
        entries.map((entry, i) => (i === action.index ? { ...entry, ...action.patch } : entry)),
      );

    case 'lore.addKeys':
      return withEntries(state, (entries) =>
        entries.map((entry, i) =>
          i === action.index ? appendKeys(entry, action.field, splitKeys(action.raw)) : entry,
        ),
      );

    case 'lore.addKeyList': {
      const index = state.ids.lore.indexOf(action.id);
      if (index < 0) return state;
      return withEntries(state, (entries) =>
        entries.map((entry, i) =>
          i === index ? appendKeys(entry, action.field, action.keys) : entry,
        ),
      );
    }

    case 'lore.removeKey':
      return withEntries(state, (entries) =>
        entries.map((entry, i) => {
          if (i !== action.index) return entry;
          const current = entry[action.field] ?? [];
          return { ...entry, [action.field]: current.filter((_, k) => k !== action.keyIndex) };
        }),
      );

    case 'lore.patchBook': {
      const book = state.model.fields.character_book ?? emptyBook();
      return withFields(state, { character_book: { ...book, ...action.patch } });
    }

    case 'glossary.merge':
      // `mergeTerms` decides what wins, so an AI pass fills blanks without
      // overwriting anything a person settled.
      return withTerms(state, (terms) => mergeTerms(terms, action.terms));

    case 'glossary.seed': {
      // Names are taken as they were written, whatever has been translated since.
      const seeds = seedTerms(originals(state.model.fields, state));
      return withTerms(state, (terms) => mergeTerms(terms, seeds));
    }

    case 'glossary.addTerm':
      return withTerms(state, (terms) => [...terms, action.term]);

    case 'glossary.patchTerm':
      return withTerms(state, (terms) =>
        terms.map((term, i) => {
          if (i !== action.index) return term;
          const patched = { ...term, ...action.patch };
          // This action is the UI's, so a changed translation is a person's
          // decision and has to outrank the next AI pass. Setting it here means
          // no call site can forget.
          const decided =
            action.patch.target !== undefined || action.patch.keepOriginal !== undefined;
          return decided && action.patch.origin === undefined
            ? { ...patched, origin: 'manual' as const }
            : patched;
        }),
      );

    case 'glossary.removeTerm':
      return withTerms(state, (terms) => terms.filter((_, i) => i !== action.index));

    case 'glossary.setStyleNotes':
      return withGlossary(state, { ...state.glossary, styleNotes: action.notes });

    case 'glossary.setCast':
      return withGlossary(state, { ...state.glossary, cast: action.cast });

    case 'glossary.setLangs':
      return withGlossary(state, {
        ...state.glossary,
        ...(action.sourceLang !== undefined ? { sourceLang: action.sourceLang } : {}),
        ...(action.targetLang !== undefined ? { targetLang: action.targetLang } : {}),
      });

    case 'glossary.clear':
      return withGlossary(state, createTranslationMeta());

    case 'replaceImage':
      // Only the artwork changes. The previous build routed this through the
      // full import path, which reparsed the file and wiped every edit.
      return { ...state, imageBytes: action.bytes, dirty: true, exported: false };

    case 'exported':
      return { ...state, exported: true };

    case 'dismissWarnings':
      return { ...state, warnings: [] };
  }
}

/**
 * One open card, readable the moment it changes.
 *
 * A translation finishes between renders, writes itself onto the card and has to
 * read the result back to know what to do next. State that only exists inside a
 * render cannot answer that, so it lives here and React watches it.
 *
 * The next card gets a store of its own. Closing this one takes everything about
 * it along, and what arrives for it afterwards has nowhere else to go.
 */
export interface CardStore {
  /** Tells one opening from the next, even of the same card. */
  readonly id: number;
  getState(): CardState;
  dispatch(action: CardAction): void;
  subscribe(listener: () => void): () => void;
}

let opened = 0;

export function createCardStore(card: CardState): CardStore {
  let state = card;
  const listeners = new Set<() => void>();

  return {
    id: ++opened,
    getState: () => state,
    dispatch(action) {
      const next = cardReducer(state, action);
      if (next === state) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * Give an entry the translated forms of its own keys. Returns how many it lacked.
 *
 * Added, never swapped in: the original key still has to match for whoever reads
 * the card in the language it was written in.
 */
export function addTermKeys(store: CardStore, id: SectionId, terms: GlossaryTerm[]): number {
  const { model, ids } = store.getState();
  const path = pathOf(ids, id);
  const entry = path !== null ? entryAt(model.fields, path) : undefined;
  if (!entry) return 0;

  let added = 0;
  for (const field of ['keys', 'secondary_keys'] as const) {
    const keys = translatedKeysFor(entry[field] ?? [], terms);
    if (keys.length === 0) continue;
    store.dispatch({ type: 'lore.addKeyList', id, field, keys });
    added += keys.length;
  }
  return added;
}

export const useCardState = (store: CardStore): CardState =>
  useSyncExternalStore(store.subscribe, store.getState);
