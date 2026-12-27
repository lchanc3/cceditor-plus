/**
 * What the glossary knows how to do, as pure functions over a card.
 *
 * `storage.ts` owns the shape and where it lives; this owns the operations —
 * seeding, finding where terms occur, merging two glossaries, and checking a
 * translation actually used the names it agreed to use.
 *
 * The section paths produced here (`description`, `greeting:2`, `lore:0`) say
 * where a section sits right now, which is what the viewer needs to link a term
 * to the field it appears in. Which section it *is* lives in `state/sections`.
 */

import { CardFields, LorebookEntry, depthPromptOf } from '../card';
import type { GlossaryTerm, TermOrigin } from './storage';
import { toTraditional, wantsTraditional } from './traditional';

export interface CardSection {
  /** Where it sits, which changes when the card is rearranged. See `state/sections`. */
  path: string;
  label: string;
  text: string;
}

export interface TermUsage {
  term: GlossaryTerm;
  hits: { path: string; label: string; count: number }[];
  total: number;
  /**
   * The context the naming and review passes are given about this term, so the
   * person deciding whether to trust a 譯名 is reading what the model read.
   * Without them a row says `lore:13 ×4`, and judging `parasite => 寄生體`
   * against `parasite => 寄生蟲` needs the card in your head; with them the
   * entry is named and the line beside it settles which one the word is.
   */
  entryTitle?: string;
  snippet?: string;
}

const PLAIN_FIELDS = [
  { key: 'name', label: '名稱' },
  // Seeded as a term since the beginning, but never a section — so it could
  // never be translated, and the term it seeded reported zero occurrences
  // forever because the only place it appears was not being read.
  { key: 'nickname', label: '暱稱' },
  { key: 'description', label: '角色描述' },
  { key: 'personality', label: '性格設定' },
  { key: 'scenario', label: '場景' },
  { key: 'first_mes', label: '開場白' },
  { key: 'mes_example', label: '對話範例' },
  { key: 'creator_notes', label: '作者備註' },
  { key: 'system_prompt', label: '系統提示' },
  { key: 'post_history_instructions', label: '歷史後指示' },
] as const satisfies readonly { key: keyof CardFields; label: string }[];

/** The card fields a section can name. Every one of them holds a plain string. */
export type TextFieldKey = (typeof PLAIN_FIELDS)[number]['key'];

/** What a section path points at, once resolved. */
export type SectionTarget =
  | { kind: 'field'; key: TextFieldKey }
  /** The depth prompt, which has no field of its own. See `card/depthPrompt`. */
  | { kind: 'depth' }
  | { kind: 'greeting'; index: number }
  | { kind: 'lore'; index: number };

const FIELD_PATHS = new Set<string>(PLAIN_FIELDS.map((field) => field.key));

/**
 * The inverse of the paths `cardSections` hands out.
 *
 * It lives next to the producer so the two halves of the path grammar cannot
 * drift apart, and returns `null` for anything it does not recognise — a path
 * can outlive the entry it named.
 */
export function parseSectionPath(path: string): SectionTarget | null {
  if (FIELD_PATHS.has(path)) return { kind: 'field', key: path as TextFieldKey };

  if (path === 'depth_prompt') return { kind: 'depth' };

  const match = /^(greeting|lore):(\d+)$/.exec(path);
  if (!match) return null;

  const index = Number(match[2]);
  return match[1] === 'lore' ? { kind: 'lore', index } : { kind: 'greeting', index };
}

const fold = (text: string): string => text.toLowerCase();

/** Macros are instructions to the engine, never terms to be translated. */
const isMacro = (text: string): boolean => /^\{\{.*\}\}$/.test(text.trim());

/** `<START>` and the like, which mark a card's text up and are not part of it. */
const isTag = (text: string): boolean => /^<[^<>]*>$/.test(text.trim());

/** A key with no letters — an id, an index, stray punctuation — is not a term. */
const hasLetters = (text: string): boolean => /\p{L}/u.test(text);

/**
 * Whether a key actually uses regex syntax.
 *
 * The `use_regex` flag is not enough on its own: a real card had it set on all
 * twenty of its entries while every key was an ordinary word — `silver compass`,
 * `observatory`, `keepers`. Skipping on the flag alone threw away nineteen
 * entries' worth of free seeding. So the key's own shape decides.
 *
 * `.` is deliberately not a metacharacter here, since plain names contain it.
 */
const looksLikeRegex = (key: string): boolean =>
  isSlashed(key) || /[\\^$*+?()[\]{}|]/.test(key);

/** `/like this/i` is a pattern on any entry; SillyTavern reads it as one without the flag. */
const isSlashed = (key: string): boolean => /^\/.+\/[gimsuy]*$/.test(key.trim());

/**
 * Scripts that write with spaces need word boundaries, or `Kael` matches inside
 * `Kaelen`. CJK writes without them, where the same rule would match nothing, so
 * those go by plain substring.
 */
const needsBoundaries = (term: string): boolean =>
  !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(term);

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matcher(term: string, ending = ''): RegExp {
  const escaped = escapeRegex(term);
  const pattern = needsBoundaries(term)
    ? `(?<![\\p{L}\\p{N}])${escaped}${ending}(?![\\p{L}\\p{N}])`
    : escaped;
  return new RegExp(pattern, 'giu');
}

/**
 * `Tamsin & Rook` is two people, and either name on its own is one of them. A
 * comma alone does not make a list, or `Tokyo, Japan` would be two places.
 */
const PAIRED = /[&＆+/×、]|\sand\s/;
const isHalfOf = (word: string, pair: string): boolean =>
  PAIRED.test(fold(pair)) &&
  fold(pair)
    .split(/[&＆+/×、,，]|\sand\s/)
    .some((name) => name.trim() === fold(word.trim()));

const sourcesOf = (terms: GlossaryTerm[]): Set<string> =>
  new Set(terms.map((term) => fold(term.source.trim())));

/**
 * Every form that should resolve to this term. A word `taken` as the source of a
 * term of its own is that one, whoever else lists it as an alias.
 */
const formsOf = (term: GlossaryTerm, taken?: Set<string>): string[] =>
  [
    term.source,
    ...term.aliases.filter(
      (alias) => !taken?.has(fold(alias.trim())) && !isHalfOf(alias, term.source),
    ),
  ].filter((form) => form.trim() !== '');

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

/**
 * Every stretch of translatable prose on the card, in the order the tabs show
 * them. Lorebook *keys* are deliberately excluded: they are where terms come
 * from, so counting them as occurrences would inflate every seeded term.
 */
export function cardSections(fields: CardFields): CardSection[] {
  const sections: CardSection[] = [];

  for (const { key, label } of PLAIN_FIELDS) {
    // `nickname` is optional on the card, unlike every other plain field.
    const text = fields[key] ?? '';
    if (text.trim() !== '') sections.push({ path: key, label, text });
  }

  const { prompt } = depthPromptOf(fields);
  if (prompt.trim() !== '') sections.push({ path: 'depth_prompt', label: '深度指令', text: prompt });

  fields.alternate_greetings.forEach((text, index) => {
    if (text.trim() !== '') {
      sections.push({ path: `greeting:${index}`, label: `其他開場白 #${index + 1}`, text });
    }
  });

  fields.character_book?.entries.forEach((entry, index) => {
    if (entry.content.trim() !== '') {
      const name = entry.comment?.trim() || entry.keys[0] || '';
      sections.push({
        path: `lore:${index}`,
        label: `世界書 #${index + 1}${name ? `（${name}）` : ''}`,
        text: entry.content,
      });
    }
  });

  return sections;
}

/**
 * Which sections belong together when choosing what to translate.
 *
 * `name` and `directives` are separate from the prose for good reasons.
 * `name` is where `{{char}}` expands from, so translating it changes every
 * macro on the card; `system_prompt`, `post_history_instructions` and the depth
 * prompt are instructions written for the model rather than text for the reader,
 * and translating an instruction is a good way to stop it working.
 */
export type SectionGroup = 'name' | 'core' | 'notes' | 'directives' | 'greetings' | 'lore';

const DIRECTIVES = new Set(['system_prompt', 'post_history_instructions', 'depth_prompt']);

export function sectionGroup(path: string): SectionGroup {
  if (path === 'name') return 'name';
  if (path === 'creator_notes') return 'notes';
  if (DIRECTIVES.has(path)) return 'directives';
  if (path.startsWith('greeting:')) return 'greetings';
  if (path.startsWith('lore:')) return 'lore';
  return 'core';
}

/**
 * Somebody, or some pass, has said what to do with this term.
 *
 * 保留原文 is a decision like any other. Asked about in several places and
 * answered from the translation alone in one of them, it kept being undone.
 */
export const isDecided = (term: GlossaryTerm): boolean =>
  term.keepOriginal || term.target.trim() !== '';

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

function seed(source: string, origin: TermOrigin, kind: GlossaryTerm['kind']): GlossaryTerm {
  return { source, target: '', aliases: [], kind, origin, locked: false, keepOriginal: false };
}

/**
 * The proper nouns already on the card, for free.
 *
 * Lorebook keys are the author's own list of terms worth reacting to, which
 * makes them a far better starting point than anything a model would guess —
 * and they cost nothing. Entries matching by regex are skipped: their keys are
 * patterns, not names.
 *
 * `tags` are excluded on purpose. They classify the card (`fantasy`, `NSFW`),
 * they are not part of its world.
 */
export function seedTerms(fields: CardFields): GlossaryTerm[] {
  const names = [fields.name, fields.nickname ?? '']
    .filter(isName)
    .map((name) => seed(name.trim(), 'name', 'person'));
  return distinct([...names, ...(fields.character_book?.entries ?? []).flatMap(seedEntry)]);
}

/** What one lorebook entry contributes: its keys, except the ones that are patterns. */
export function seedEntry(entry: LorebookEntry): GlossaryTerm[] {
  const keys = [...entry.keys, ...(entry.secondary_keys ?? [])]
    // Only a key that is genuinely a pattern is skipped, not every key on an
    // entry whose regex flag happens to be set.
    .filter((key) => isName(key) && !isSlashed(key) && !(entry.use_regex && looksLikeRegex(key)))
    .map((key) => seed(key.trim(), 'lore-key', 'other'));
  return distinct(keys);
}

/** Whether a word can name something, as against an instruction to the engine or a bare number. */
export const isName = (text: string): boolean =>
  text.trim() !== '' && !isMacro(text) && !isTag(text) && hasLetters(text);

/** The first of each source, in order. */
function distinct(terms: GlossaryTerm[]): GlossaryTerm[] {
  const bySource = new Map<string, GlossaryTerm>();
  for (const term of terms) {
    if (!bySource.has(fold(term.source))) bySource.set(fold(term.source), term);
  }
  return [...bySource.values()];
}

// ---------------------------------------------------------------------------
// Occurrences
// ---------------------------------------------------------------------------

function countIn(text: string, forms: string[]): number {
  let count = 0;
  for (const form of forms) {
    count += text.match(matcher(form))?.length ?? 0;
  }
  return count;
}

/** How much text either side of a term is enough to tell what it means. */
const SNIPPET_WIDTH = 70;

/**
 * Which lorebook entry a term keys, by the entry's own name.
 *
 * This is the single most useful thing that can be said about a seeded term
 * and it was being thrown away. Every key `seedTerms` takes arrives with kind
 * `other`, so the listing said nothing but the word itself and seventy
 * characters of surrounding prose — and a bare `clocks` was duly translated as
 * the objects on a card whose entry is called *Guild of the Patient Clocks*.
 * Naming the entry settles what the word is before any rule has to.
 */
export function entryTitles(fields: CardFields): Map<string, string> {
  const seen = new Map<string, string | null>();

  for (const entry of fields.character_book?.entries ?? []) {
    const title = entry.comment?.trim();
    if (!title) continue;
    for (const key of [...entry.keys, ...(entry.secondary_keys ?? [])]) {
      const folded = fold(key.trim());
      if (folded === '') continue;
      // A key on several entries names none of them, so it is dropped rather
      // than attributed to whichever happened to come first. Real cards do
      // key a group and the building it meets in with the same word.
      const first = seen.get(folded);
      seen.set(folded, first === undefined || first === title ? title : null);
    }
  }

  const titles = new Map<string, string>();
  for (const [key, title] of seen) if (title !== null) titles.set(key, title);
  return titles;
}

/**
 * Which section a term keys, for quoting the term from the entry it belongs to.
 *
 * Same rule as `entryTitles`: a key on two entries points at neither.
 */
export function entryPaths(fields: CardFields): Map<string, string> {
  const seen = new Map<string, string | null>();

  (fields.character_book?.entries ?? []).forEach((entry, index) => {
    const path = `lore:${index}`;
    for (const key of [...entry.keys, ...(entry.secondary_keys ?? [])]) {
      const folded = fold(key.trim());
      if (folded === '') continue;
      const first = seen.get(folded);
      seen.set(folded, first === undefined || first === path ? path : null);
    }
  });

  const paths = new Map<string, string>();
  for (const [key, path] of seen) if (path !== null) paths.set(key, path);
  return paths;
}

/**
 * A place the term is used, with enough text either side to tell what it means.
 *
 * `preferPath` is the entry the term keys, and it is tried first because the
 * first occurrence is not reliably the telling one. On a real card a term
 * appeared first inside a status listing that named the word without using it,
 * which settles nothing, while the entry it keys says what the word is in its
 * opening line. Falls back to the first occurrence, since a term need not key
 * anything.
 *
 * A word of its own comes before a part of one, or `Kael` is explained by a line
 * about `Kaelen`. A plural is still the word: `parasite` is as often as not told
 * of in an entry that only says `parasites`.
 */
export function snippetFor(
  sections: CardSection[],
  term: GlossaryTerm,
  preferPath?: string,
): string {
  const preferred = sections.find((section) => section.path === preferPath);
  const ordered = preferred ? [preferred, ...sections.filter((s) => s !== preferred)] : sections;
  const word = formsOf(term).map((form) => matcher(form, '(?:e?s)?'));
  const part = [new RegExp(escapeRegex(term.source), 'giu')];

  for (const looks of [word, part]) {
    for (const { text } of ordered) {
      const [found] = looks.flatMap((look) => [...text.matchAll(look)].slice(0, 1));
      if (found) return around(text, found.index, found[0].length);
    }
  }
  return '';
}

function around(text: string, at: number, length: number): string {
  const start = Math.max(0, at - SNIPPET_WIDTH);
  const end = Math.min(text.length, at + length + SNIPPET_WIDTH);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

/**
 * Where each term actually appears. Derived on demand rather than stored — the
 * card is edited between sessions, so a saved copy would be wrong by the time
 * anyone read it.
 */
export function scanUsage(fields: CardFields, terms: GlossaryTerm[]): TermUsage[] {
  const sections = cardSections(fields);
  const titles = entryTitles(fields);
  const paths = entryPaths(fields);
  const taken = sourcesOf(terms);

  return terms.map((term) => {
    const forms = formsOf(term, taken);
    const hits: { path: string; label: string; count: number }[] = [];
    let total = 0;
    for (const section of sections) {
      const count = countIn(section.text, forms);
      if (count > 0) {
        hits.push({ path: section.path, label: section.label, count });
        total += count;
      }
    }
    return {
      term,
      hits,
      total,
      entryTitle: titles.get(fold(term.source)),
      snippet: snippetFor(sections, term, paths.get(fold(term.source))) || undefined,
    };
  });
}

/**
 * The terms one stretch of text actually contains.
 *
 * This is what keeps the injected glossary small: a card may carry 200 terms,
 * but a single field usually touches a handful, and listing the rest wastes
 * tokens and gives the model more chances to misapply something.
 */
export function termsInText(text: string, terms: GlossaryTerm[]): GlossaryTerm[] {
  const taken = sourcesOf(terms);
  return terms.filter((term) => formsOf(term, taken).some((form) => matcher(form).test(text)));
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

/**
 * How much authority a translation carries. A person's choice outranks an
 * imported one, which outranks anything the model produced — so a later AI pass
 * fills blanks without ever quietly rewriting a decision somebody made.
 */
const AUTHORITY: Record<TermOrigin, number> = {
  manual: 4,
  import: 3,
  'lore-key': 2,
  name: 2,
  ai: 1,
};

function combine(base: GlossaryTerm, incoming: GlossaryTerm): GlossaryTerm {
  const aliases = [...base.aliases];
  const known = new Set([fold(base.source), ...base.aliases.map(fold)]);
  for (const alias of incoming.aliases) {
    if (!known.has(fold(alias))) {
      known.add(fold(alias));
      aliases.push(alias);
    }
  }

  // A locked term is the whole point of locking: nothing may rewrite it. An
  // undecided one has nothing to protect, so any decision is an improvement —
  // and one nobody has decided is never an improvement on anything.
  const keepBase =
    base.locked ||
    !isDecided(incoming) ||
    (isDecided(base) && AUTHORITY[incoming.origin] <= AUTHORITY[base.origin]);

  const winner = keepBase ? base : incoming;

  return {
    ...winner,
    source: base.source,
    aliases,
    // A specific kind beats the catch-all whichever side it came from.
    kind: winner.kind !== 'other' ? winner.kind : base.kind !== 'other' ? base.kind : incoming.kind,
    locked: base.locked || incoming.locked,
  };
}

/**
 * Fold `incoming` into `base`, matching on the source term case-insensitively.
 * Order is preserved: existing terms stay put, new ones are appended.
 */
export function mergeTerms(base: GlossaryTerm[], incoming: GlossaryTerm[]): GlossaryTerm[] {
  const index = new Map<string, number>();
  const merged = base.map((term, i) => {
    index.set(fold(term.source), i);
    return term;
  });

  for (const found of incoming) {
    if (found.source.trim() === '') continue;
    const at = index.get(fold(found.source));

    // One word, one term. A blank for what is already another way of writing
    // something here adds a row and no information, and so does the reverse.
    const listed = () =>
      merged.some((term) => formsOf(term).some((form) => fold(form) === fold(found.source)));
    if (at === undefined && !isDecided(found) && listed()) continue;
    const term = {
      ...found,
      aliases: found.aliases.filter(
        (alias) => !index.has(fold(alias)) && !isHalfOf(alias, found.source),
      ),
    };

    if (at === undefined) {
      index.set(fold(term.source), merged.length);
      merged.push(term);
    } else {
      merged[at] = combine(merged[at], term);
    }
  }

  return merged;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export interface ScriptSlip {
  source: string;
  target: string;
  /** Each offending character, with the form it should have been. */
  found: { had: string; wanted: string }[];
}

/**
 * Translations somebody typed a simplified character into.
 *
 * The most damaging place for a wrong character to land. A term is pinned into
 * every prompt that touches it and appended to the lorebook keys, so one slip in
 * a 譯名 is reproduced everywhere the term occurs.
 *
 * A name the model chose is put right before it is stored, so what is left here
 * was typed, imported, or decided before that was so. Those are reported and not
 * rewritten: it is somebody's own decision, and 轉繁 leaves it alone in the prose
 * for the same reason. A term kept in the source language is skipped, since
 * whatever it is written in, it is not a translation.
 */
export function simplifiedTargets(terms: GlossaryTerm[], targetLang: string): ScriptSlip[] {
  if (!wantsTraditional(targetLang)) return [];

  const slips: ScriptSlip[] = [];

  for (const term of terms) {
    const target = term.target.trim();
    if (target === '' || term.keepOriginal) continue;

    const found = new Map(toTraditional(target).changed.map((c) => [c.had, c.wanted]));
    if (found.size === 0) continue;
    slips.push({
      source: term.source,
      target,
      found: [...found].map(([had, wanted]) => ({ had, wanted })),
    });
  }

  return slips;
}

/**
 * Terms that were given the same translation. Not always an error — two names
 * can legitimately share one rendering — but it makes the lorebook keys
 * ambiguous, so the viewer should say so.
 */
export function duplicateTargets(terms: GlossaryTerm[]): { target: string; sources: string[] }[] {
  const groups = new Map<string, string[]>();

  for (const term of terms) {
    const target = term.target.trim();
    if (target === '' || term.keepOriginal) continue;
    const key = fold(target);
    groups.set(key, [...(groups.get(key) ?? []), term.source]);
  }

  return [...groups.values()]
    .filter((sources) => sources.length > 1)
    .map((sources) => ({ target: terms.find((t) => t.source === sources[0])!.target, sources }));
}

/**
 * Terms the source text used but the translation did not honour.
 *
 * Reported rather than repaired: replacing a name inside finished prose is how
 * you end up with a broken sentence, so the viewer offers the jump and the
 * decision stays with the person reading it.
 */
export function unappliedTerms(
  sourceText: string,
  translatedText: string,
  terms: GlossaryTerm[],
): GlossaryTerm[] {
  return termsInText(sourceText, terms).filter((term) => {
    // A term kept in the source language should still be there, untouched.
    const expected = term.keepOriginal ? term.source : term.target.trim();
    if (expected === '') return false;
    return !matcher(expected).test(translatedText);
  });
}

// ---------------------------------------------------------------------------
// Lorebook keys
// ---------------------------------------------------------------------------

/**
 * The keys the glossary has no term for at all.
 *
 * Deliberately not "the keys `translatedKeysFor` returned nothing for". A key
 * whose term is marked 保留原文 produced nothing on purpose, and handing that one
 * to a translator anyway would quietly undo the decision. These are the keys
 * nobody has decided anything about — the only ones worth spending a request on
 * when the glossary cannot answer.
 */
export function keysWithoutTerms(keys: string[], terms: GlossaryTerm[]): string[] {
  const known = new Set<string>();
  for (const term of terms) {
    for (const form of formsOf(term)) known.add(fold(form));
  }

  const seen = new Set<string>();
  const orphans: string[] = [];

  for (const key of keys) {
    const trimmed = key.trim();
    const folded = fold(trimmed);
    if (trimmed === '' || known.has(folded) || seen.has(folded)) continue;
    seen.add(folded);
    orphans.push(trimmed);
  }

  return orphans;
}

/**
 * The names to settle before this section can be translated.
 *
 * Two kinds: terms already in the glossary that nobody has decided and this
 * section uses, and keys of its own the glossary has never heard of. Locked
 * terms are left out even when blank, because locking one says hands off.
 */
export function namesToSettle(
  text: string,
  entry: LorebookEntry | undefined,
  terms: GlossaryTerm[],
): GlossaryTerm[] {
  const seeds = entry ? seedEntry(entry) : [];
  const keys = new Set(seeds.map((seeded) => fold(seeded.source)));
  const unknown = new Set(keysWithoutTerms(seeds.map((seeded) => seeded.source), terms));

  const open = terms.filter((term) => !term.locked && !isDecided(term));
  const used = new Set(termsInText(text, terms));
  const taken = sourcesOf(terms);

  return [
    ...open.filter((term) => used.has(term) || formsOf(term, taken).some((form) => keys.has(fold(form)))),
    ...seeds.filter((seeded) => unknown.has(seeded.source)),
  ];
}

/**
 * The translated keys to append to a lorebook entry.
 *
 * This is what the glossary is for. A lorebook key matches against what the
 * user types, so on a translated card the key has to be the term as it appears
 * in the translated text — not an independently translated guess. Taking both
 * from the same glossary is the only thing that guarantees they agree.
 *
 * Original keys are never replaced, only added to: the source-language term
 * still has to match for anyone reading the card in the original.
 */
export function translatedKeysFor(keys: string[], terms: GlossaryTerm[]): string[] {
  const byForm = new Map<string, GlossaryTerm>();
  const taken = sourcesOf(terms);
  for (const term of terms) {
    for (const form of formsOf(term, taken)) byForm.set(fold(form), term);
  }

  const existing = new Set(keys.map((key) => fold(key.trim())));
  const added: string[] = [];

  for (const key of keys) {
    const term = byForm.get(fold(key.trim()));
    if (!term || term.keepOriginal) continue;
    const target = term.target.trim();
    if (target === '' || existing.has(fold(target))) continue;
    existing.add(fold(target));
    added.push(target);
  }

  return added;
}
