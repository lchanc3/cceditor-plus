/**
 * Which section is which, and the texts each one keeps.
 *
 * A path like `greeting:1` says where a section sits, not which one it is. Used
 * as a name it is wrong the moment a neighbour is deleted or moved: a way back
 * recorded for one greeting gets offered on the next, and a translation still in
 * flight is written over whatever took its place. So anything that has to stay
 * with a section — its texts, its task status, a result on its way back — is
 * held by identity, and a path is looked up only at the moment of touching the
 * card.
 *
 * Identities live beside the card and never on it. They ride in the draft,
 * because the texts do; they are not exported.
 */

import { CardFields, LorebookEntry, depthPromptOf, withDepthPrompt } from '../card';
import { parseSectionPath } from '../glossary';

/** A plain field is its own identity, since there is only ever one of it. So is the depth prompt. */
export type SectionId = string;

/** One identity per greeting and per lorebook entry, in the card's own order. */
export interface SectionIds {
  greetings: SectionId[];
  lore: SectionId[];
  /** Counts up and never back, so a deleted section's identity is not reissued. */
  next: number;
}

const NO_SECTIONS: SectionIds = { greetings: [], lore: [], next: 0 };

const LISTS = { greeting: 'greetings', lore: 'lore' } as const;
type ListKind = keyof typeof LISTS;

/** Identities for a card that has just been opened. */
export function identify(fields: CardFields): SectionIds {
  let ids = NO_SECTIONS;
  for (const _ of fields.alternate_greetings) ids = withNew(ids, 'greeting');
  for (const _ of fields.character_book?.entries ?? []) ids = withNew(ids, 'lore');
  return ids;
}

export function withNew(ids: SectionIds, kind: ListKind): SectionIds {
  const list = LISTS[kind];
  return { ...ids, [list]: [...ids[list], `${kind}#${ids.next}`], next: ids.next + 1 };
}

export function without(ids: SectionIds, kind: ListKind, index: number): SectionIds {
  const list = LISTS[kind];
  return { ...ids, [list]: ids[list].filter((_, i) => i !== index) };
}

export function swapped(ids: SectionIds, kind: ListKind, a: number, b: number): SectionIds {
  const list = LISTS[kind];
  const next = [...ids[list]];
  [next[a], next[b]] = [next[b], next[a]];
  return { ...ids, [list]: next };
}

export function idAt(ids: SectionIds, path: string): SectionId | null {
  const target = parseSectionPath(path);
  if (!target) return null;
  if (target.kind === 'field' || target.kind === 'depth') return path;
  return ids[LISTS[target.kind]][target.index] ?? null;
}

/** Where a section sits now, or null once it is gone. */
export function pathOf(ids: SectionIds, id: SectionId): string | null {
  for (const kind of ['greeting', 'lore'] as const) {
    const index = ids[LISTS[kind]].indexOf(id);
    if (index >= 0) return `${kind}:${index}`;
  }
  const kind = parseSectionPath(id)?.kind;
  return kind === 'field' || kind === 'depth' ? id : null;
}

/** One section's text, or null when the path names nothing on this card. */
export function readSection(fields: CardFields, path: string): string | null {
  const target = parseSectionPath(path);
  if (!target) return null;

  if (target.kind === 'field') {
    const value = fields[target.key];
    return typeof value === 'string' ? value : null;
  }
  if (target.kind === 'depth') return depthPromptOf(fields).prompt;
  if (target.kind === 'greeting') return fields.alternate_greetings[target.index] ?? null;
  return fields.character_book?.entries[target.index]?.content ?? null;
}

/** The lorebook entry a path names, or undefined when it names something else. */
export function entryAt(fields: CardFields, path: string): LorebookEntry | undefined {
  const target = parseSectionPath(path);
  return target?.kind === 'lore' ? fields.character_book?.entries[target.index] : undefined;
}

/**
 * The card with one section's text replaced.
 *
 * The same resolution as `readSection`, so the two cannot disagree about what a
 * path points at. A path that names nothing leaves the card exactly as it was,
 * rather than growing a sparse array.
 */
export function writeSection(fields: CardFields, path: string, text: string): CardFields {
  const target = parseSectionPath(path);
  if (!target) return fields;

  if (target.kind === 'field') return { ...fields, [target.key]: text };
  if (target.kind === 'depth') return { ...fields, extensions: withDepthPrompt(fields, { prompt: text }) };
  if (readSection(fields, path) === null) return fields;

  if (target.kind === 'greeting') {
    return {
      ...fields,
      alternate_greetings: fields.alternate_greetings.map((old, i) => (i === target.index ? text : old)),
    };
  }

  const book = fields.character_book!;
  return {
    ...fields,
    character_book: {
      ...book,
      entries: book.entries.map((entry, i) =>
        i === target.index ? { ...entry, content: text } : entry,
      ),
    },
  };
}

// ---------------------------------------------------------------------------
// The texts
// ---------------------------------------------------------------------------

/** A translation, and what it said before anybody edited it. */
interface Version {
  text: string;
  /** As the model wrote it. Differing from `text` is what "edited by hand" means. */
  written: string;
}

/**
 * What a translated section keeps besides the text on the card.
 *
 * The text on the card is not repeated here, because typing changes it without
 * coming anywhere near this record.
 */
export interface SectionTexts {
  /**
   * What was translated. Retranslating reads this and not the card, so a second
   * run is not a translation of a translation — and it is still here after any
   * number of them.
   */
  source: string;
  /**
   * The translation on the card, as the model wrote it. Absent while `parked` is
   * set, and for a character renamed by hand, where no model wrote anything.
   */
  written?: string;
  /** The translation, set aside while the card shows the original. */
  parked?: Version;
  /** The translation the last run replaced. One, not a history. */
  previous?: Version;
}

export type TextsById = Record<SectionId, SectionTexts>;

/** Whether the card is showing the original rather than the translation. */
export const isReverted = (texts: SectionTexts | undefined): boolean => texts?.parked !== undefined;

const showing = (texts: SectionTexts, onCard: string): Version =>
  ({ text: onCard, written: texts.written ?? onCard });

/** The record after a translation of `source` has replaced `onCard`. */
export function afterLanding(
  texts: SectionTexts | undefined,
  onCard: string,
  source: string,
  text: string,
): SectionTexts {
  const replaced = texts && (texts.parked ?? showing(texts, onCard));
  // Text that has just become the original is not an earlier translation of it,
  // and a result identical to the last one leaves nothing to go back to.
  const previous =
    replaced && replaced.text !== source && replaced.text !== text ? replaced : texts?.previous;
  return { source, written: text, ...(previous ? { previous } : {}) };
}

export interface Swap {
  texts: SectionTexts;
  /** What the card should show now. */
  onCard: string;
}

/**
 * Between the original and the translation.
 *
 * Whatever is on the card is what the next press returns to, in both
 * directions, so an edit made on either side is never lost by pressing this.
 */
export function swapSource(texts: SectionTexts, onCard: string): Swap {
  const previous = texts.previous ? { previous: texts.previous } : {};

  if (texts.parked) {
    return {
      onCard: texts.parked.text,
      texts: { source: onCard, written: texts.parked.written, ...previous },
    };
  }
  return {
    onCard: texts.source,
    texts: { source: texts.source, parked: showing(texts, onCard), ...previous },
  };
}

/** Between the translation and the one before it, or null where there is none. */
export function swapPrevious(texts: SectionTexts, onCard: string): Swap | null {
  if (!texts.previous || texts.parked) return null;
  return {
    onCard: texts.previous.text,
    texts: {
      source: texts.source,
      written: texts.previous.written,
      previous: showing(texts, onCard),
    },
  };
}

/**
 * What translating this section should send.
 *
 * `edited` means the translation on the card has been changed by hand. Polishing
 * the wording and pasting in a new original look identical from here, and the
 * two want opposite things sent, so the caller has to ask.
 */
export function sourceFor(
  texts: SectionTexts | undefined,
  onCard: string,
): { source: string; edited: boolean } {
  if (!texts || texts.parked) return { source: onCard, edited: false };
  return { source: texts.source, edited: onCard !== texts.written };
}

/** `touched`: the translation was edited by hand, or the original put back. */
export type Standing = 'untranslated' | 'translated' | 'touched';

/** How far along a section is, which decides whether the whole card takes it in. */
export function standingOf(texts: SectionTexts | undefined, onCard: string): Standing {
  if (!texts) return 'untranslated';
  return isReverted(texts) || sourceFor(texts, onCard).edited ? 'touched' : 'translated';
}

/**
 * The card as it read before any of it was translated.
 *
 * Sections are written one at a time, so halfway through a run the card is in
 * two languages. Anything that describes it to the model reads this instead.
 */
export function originals(fields: CardFields, { ids, texts }: SavedSections): CardFields {
  let before = fields;
  for (const [id, kept] of Object.entries(texts)) {
    const path = pathOf(ids, id);
    if (path !== null && !isReverted(kept)) before = writeSection(before, path, kept.source);
  }
  return before;
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

/** What a draft carries so that the texts can find their sections again. */
export interface SavedSections {
  ids: SectionIds;
  texts: TextsById;
}

/** How drafts recorded the way back before sections had identities: by path. */
export type LegacyReverts = Record<string, { other: string; reverted: boolean }>;

/**
 * Pick up where a draft left off.
 *
 * Records that do not fit the card are dropped rather than lined up by position.
 * Losing a way back is a loss; offering somebody else's is the bug this file is
 * here to end.
 */
export function restoreSections(
  fields: CardFields,
  saved?: SavedSections,
  legacy?: LegacyReverts,
): SavedSections {
  const fits =
    saved &&
    saved.ids.greetings.length === fields.alternate_greetings.length &&
    saved.ids.lore.length === (fields.character_book?.entries.length ?? 0);
  if (fits) return { ids: saved.ids, texts: saved.texts };

  const ids = identify(fields);
  const texts: TextsById = {};

  for (const [path, { other, reverted }] of Object.entries(legacy ?? {})) {
    const id = idAt(ids, path);
    const onCard = readSection(fields, path);
    if (id === null || onCard === null) continue;
    // Whether the translation had been edited was never recorded, so it is taken
    // as the model's own.
    texts[id] = reverted
      ? { source: onCard, parked: { text: other, written: other } }
      : { source: other, written: onCard };
  }

  return { ids, texts };
}
