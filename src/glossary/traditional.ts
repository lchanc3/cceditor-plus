/**
 * 轉繁: putting back the traditional form of the simplified characters a model
 * lets slip into a 繁體中文 translation.
 *
 * The one thing here that rewrites finished prose, which `checks.ts` refuses to
 * do on principle. It earns the exception by only ever swapping a character for
 * its own other spelling: no word changes, no sentence is touched. Where that
 * stops being true — the character was two words in traditional, or it might be
 * a name — it says so instead of being quietly confident.
 */

import { ARCHAIC, BY_NEIGHBOUR, CORRECT_WORDS, TRADITIONAL_FOR } from './simplified';
import type { GlossaryTerm } from './storage';

/** Traditional Chinese under any of the names the settings offer. */
export const wantsTraditional = (targetLang: string): boolean =>
  /繁體|繁体|zh-?(?:tw|hant|hk)/i.test(targetLang);

export interface CharacterChange {
  /** Where it is, which is the same place before and after. */
  at: number;
  had: string;
  wanted: string;
  /**
   * `sure`: it has one traditional form and is never anything but simplified.
   * `guessed`: it has several, and the characters around it chose.
   * `archaic`: it is also an old character somebody might write on purpose.
   */
  certainty: 'sure' | 'guessed' | 'archaic';
}

/** A simplified character that was seen and left. */
export interface HeldCharacter {
  had: string;
  wanted: string;
  /**
   * `source`: the original has the same character, so it may be meant.
   * `markup`: it sits in a macro, a tag or code the model wrote.
   * `glossary`: it is part of a 譯名 the glossary holds.
   */
  why: 'source' | 'markup' | 'glossary';
}

export interface Conversion {
  text: string;
  changed: CharacterChange[];
  /** Each character once, however often it occurs. */
  held: HeldCharacter[];
  /** So much of the text was simplified that it cannot have been a few slips. */
  wholesale: boolean;
}

/** What is read by something other than a person: code, macros (one level nested), tags. */
const MARKUP =
  /```[\s\S]*?(?:```|$)|`[^`\n]+`|\{\{(?:[^{}]|\{\{[^{}]*\}\})*\}\}|<\/?[\p{L}!][^<>]{0,300}>/gu;

const KANA = /[\u3041-\u3096\u30a1-\u30fa]/;
const HAN = /\p{Script=Han}/gu;

/**
 * What separates a text written in simplified from a traditional one with slips
 * in it. The gap is wide: a real card carried one such character in 1,737, and
 * the same card written in simplified throughout would carry 28 in every 100.
 */
const WHOLESALE_SHARE = 0.1;
const WHOLESALE_MIN = 5;

const isWholesale = (text: string, simplified: number): boolean =>
  simplified >= WHOLESALE_MIN && simplified > (text.match(HAN) ?? []).length * WHOLESALE_SHARE;

/** A simplified original says nothing by containing a simplified character. */
const writtenInSimplified = (text: string): boolean =>
  isWholesale(text, [...text].filter((char) => TRADITIONAL_FOR.has(char)).length);

function formOf(text: string, at: number): Pick<CharacterChange, 'wanted' | 'certainty'> | null {
  const char = text[at];
  const only = TRADITIONAL_FOR.get(char);
  if (only !== undefined) return { wanted: only, certainty: 'sure' };
  const old = ARCHAIC.get(char);
  if (old !== undefined) return { wanted: old, certainty: 'archaic' };
  if (!Object.hasOwn(BY_NEIGHBOUR, char)) return null;

  const before = text[at - 1];
  const after = text[at + 1];
  const reading = BY_NEIGHBOUR[char].find(
    (r) =>
      (r.before === undefined && r.after === undefined) ||
      (before !== undefined && r.before?.includes(before)) ||
      (after !== undefined && r.after?.includes(after)),
  );
  return reading ? { wanted: reading.to, certainty: 'guessed' } : null;
}

export function toTraditional(
  text: string,
  { source = '', glossary = [] }: { source?: string; glossary?: GlossaryTerm[] } = {},
): Conversion {
  /** Why each position is off limits. `null` is off limits with nothing to say. */
  const off = new Map<number, HeldCharacter['why'] | null>();
  const mark = (from: number, length: number, why: HeldCharacter['why'] | null) => {
    for (let at = from; at < from + length; at++) off.set(at, why);
  };
  const markAll = (word: string, why: HeldCharacter['why'] | null) => {
    if (word === '') return;
    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) {
      mark(at, word.length, why);
    }
  };

  // Later marks win, so these run from the loosest claim to the firmest.
  for (const term of glossary) {
    if (!term.keepOriginal) markAll(term.target.trim(), 'glossary');
  }
  for (const word of CORRECT_WORDS) markAll(word, null);
  for (const term of glossary) if (term.keepOriginal) markAll(term.source.trim(), null);
  for (const match of text.matchAll(MARKUP)) {
    // Markup the card itself came with is not the model's doing.
    mark(match.index, match[0].length, source.includes(match[0]) ? null : 'markup');
  }

  const japanese = KANA.test(source);
  const deliberate = !writtenInSimplified(source);
  const changed: CharacterChange[] = [];
  const held = new Map<string, HeldCharacter>();
  const out = text.split('');

  for (let at = 0; at < text.length; at++) {
    const form = formOf(text, at);
    if (!form) continue;

    const had = text[at];
    let why = off.get(at);
    if (
      why === undefined &&
      (japanese || (form.certainty === 'archaic' && deliberate)) &&
      source.includes(had)
    ) {
      why = 'source';
    }

    if (why === undefined) {
      out[at] = form.wanted;
      changed.push({ at, had, ...form });
    } else if (why !== null) {
      held.set(had + why, { had, wanted: form.wanted, why });
    }
  }

  return {
    text: out.join(''),
    changed,
    held: [...held.values()],
    wholesale: isWholesale(text, changed.length),
  };
}

/**
 * A name a model chose, spelled the way the glossary wants it.
 *
 * Done before the name is stored rather than reported afterwards: a term is
 * pinned into every prompt that uses it and becomes a lorebook key, so one slip
 * here is repeated across the whole card. An archaic character stays, because a
 * name is where it would be meant; `simplifiedTargets` points it out instead.
 */
export function traditionalName(name: string, targetLang: string): string {
  if (!wantsTraditional(targetLang)) return name;
  const out = name.split('');
  for (const change of toTraditional(name).changed) {
    if (change.certainty !== 'archaic') out[change.at] = change.wanted;
  }
  return out.join('');
}

/** Exposed so a test can hold the table to its own rules. */
export const simplifiedTable = (): ReadonlyMap<string, string> => TRADITIONAL_FOR;
