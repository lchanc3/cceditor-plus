/**
 * Deterministic checks on a finished translation.
 *
 * Every one of these ran against a real translated card and caught something a
 * person would otherwise have shipped: a macro the model invented, a simplified
 * character in a 繁體中文 translation, and a translator's note written into the
 * character's description.
 *
 * They share the timing constraint with `unappliedTerms`: answering any of them
 * needs the source and the translation side by side, and translating in place
 * destroys the source. So they run as a translation lands, never afterwards.
 *
 * All of them report rather than repair. Rewriting finished prose to satisfy a
 * heuristic is how a translation acquires a broken sentence. The one repair that
 * is made, 轉繁, lives in `traditional.ts` and is reported on from here.
 */

import type { CharacterChange, Conversion, HeldCharacter } from './traditional';

export type IssueKind = 'untranslated' | 'macro' | 'structure' | 'script' | 'encoding' | 'note';

export interface TranslationIssue {
  kind: IssueKind;
  message: string;
  /** A short excerpt of the offending text, where there is one to show. */
  excerpt?: string;
}

/**
 * Anything the engine substitutes at runtime, which a translation must carry
 * through unchanged and in the same number.
 */
const MACRO = /\{\{[^{}\n]{1,40}\}\}|<START>/gi;

/** What a decoder leaves behind when the bytes for a character never arrived. */
const REPLACEMENT = '\uFFFD';

const NOTE_PATTERNS: { re: RegExp; message: string }[] = [
  {
    // The real case: 「（puntualmente 應為 punctually 的筆誤，此處譯為「準時」）」
    re: /[（(][^）)]{0,80}(?:應為|应为|譯為|译为|譯註|译注|譯者註|原文為|原文是)[^）)]{0,80}[）)]/,
    message: '譯文裡有夾註，看起來是模型自己加的翻譯說明。',
  },
  {
    re: /(?:譯註|譯者註|译注|translator['’]s note)\s*[:：]/i,
    message: '譯文裡有標明的譯註。',
  },
];

function countMacros(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const match of text.match(MACRO) ?? []) {
    const key = match.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

const countOf = (text: string, char: string): number => text.split(char).length - 1;

/** A little context around the first occurrence, flattened onto one line. */
function excerptAround(text: string, index: number, width = 20): string {
  const start = Math.max(0, index - width);
  const end = Math.min(text.length, index + width);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

/**
 * A target language written in Han characters, where a section that came back
 * in the source language is visible by script alone.
 */
const wantsHan = (targetLang: string): boolean =>
  /中文|漢語|汉语|國語|国语|粵語|粤语|華語|华语|zh/i.test(targetLang);

const HAN = /\p{Script=Han}/gu;
const LATIN = /[A-Za-z]/g;

/** Below this share of the letters, a 中文 translation did not happen. */
const HAN_SHARE_FLOOR = 0.15;

/**
 * Under this many letters of prose there was nothing to translate, so a section
 * that came back identical is not evidence of anything.
 */
const MIN_PROSE_LETTERS = 20;

/**
 * What the share needs before it is worth reading, being the fuzzier of the
 * two. A heading or a stat block can sit under any share honestly; on the card
 * this was measured against, every echoed entry ran past a thousand characters
 * and the lowest real translation still came in at 65% Han.
 */
const MIN_SHARE_LETTERS = 120;

/** Macros are substituted rather than translated, so they are not prose. */
function proseLetters(source: string): number {
  const prose = source.replace(MACRO, ' ');
  return (prose.match(LATIN) ?? []).length + (prose.match(HAN) ?? []).length;
}

/**
 * The model handed the original back instead of translating it.
 *
 * The one every check in this file is blind to: the macros match, the newlines
 * match, there is no U+FFFD and no note. A real card came back with ten of its
 * seventeen lorebook entries echoed byte for byte — 987 characters in, 987 out
 * — and the report called all twenty-four sections a success.
 *
 * Only where there was something to translate. A stat line or a bare macro comes
 * back identical because that is the correct translation of it.
 */
export const isEcho = (source: string, translated: string): boolean =>
  source.trim() === translated.trim() && proseLetters(source) >= MIN_PROSE_LETTERS;

/** A few characters either side, enough to recognise the word. */
const wordAround = (text: string, at: number): string =>
  text.slice(Math.max(0, at - 2), at + 3).replace(/\s+/g, ' ').trim();

const listed = (parts: string[], limit = 8): string =>
  parts.slice(0, limit).join('、') + (parts.length > limit ? `…等 ${parts.length} 處` : '');

const HELD_BECAUSE: Record<HeldCharacter['why'], string> = {
  source: '原文裡也有這些字，可能是名字或刻意的寫法，所以沒有轉成繁體',
  markup: '巨集、標籤或程式碼裡有簡體字，沒有自動轉換',
  glossary: '術語表的譯名裡有簡體字，譯文照著用了',
};

/**
 * What the reader should look at after 轉繁.
 *
 * A character with one traditional form is not here: it was put right and there
 * is nothing left to judge.
 */
export function checkConversion(conversion: Conversion): TranslationIssue[] {
  const { text, changed, held, wholesale } = conversion;
  const issues: TranslationIssue[] = [];

  if (wholesale) {
    issues.push({
      kind: 'script',
      message:
        '模型整段用簡體回覆，已轉成繁體。用詞可能仍是大陸習慣，「后、里、只、干」這類本身也是繁體的字也沒有動，建議讀過一遍或重翻。',
    });
  }

  const say = (certainty: CharacterChange['certainty'], message: string) => {
    const words = changed
      .filter((change) => change.certainty === certainty)
      .map((c) => `${c.had}→${c.wanted}（${wordAround(text, c.at)}）`);
    if (words.length === 0) return;
    issues.push({ kind: 'script', message: `${message}：${listed([...new Set(words)])}` });
  };

  say('guessed', '這些簡體字對應不只一個繁體字，是看前後文轉的，請確認');
  // In a text written in simplified throughout, none of them was meant.
  if (!wholesale) say('archaic', '這些字多半是簡體，已轉成繁體；如果是刻意用的古字，請改回來');

  for (const why of Object.keys(HELD_BECAUSE) as HeldCharacter['why'][]) {
    const kept = held.filter((character) => character.why === why);
    if (kept.length === 0) continue;
    issues.push({
      kind: 'script',
      message: `${HELD_BECAUSE[why]}：${listed(kept.map((c) => `${c.had}（繁體是 ${c.wanted}）`))}`,
    });
  }

  return issues;
}

export function checkTranslation(
  source: string,
  translated: string,
  options: { targetLang?: string } = {},
): TranslationIssue[] {
  const issues: TranslationIssue[] = [];
  if (translated.trim() === '') return issues;

  // --- untranslated ---------------------------------------------------------
  //
  // The echo that is not the whole thing: one entry came back with its heading
  // translated and its body untouched, another with its category labels
  // translated and the list untouched. The share is what catches those, and it
  // only holds where the target language is written in Han: an English section
  // returned in English is invisible to this file, and saying so is cheaper
  // than a rule that pretends otherwise. A section handed back whole never gets
  // this far — see `isEcho`.
  if (proseLetters(source) >= MIN_SHARE_LETTERS && wantsHan(options.targetLang ?? '')) {
    const han = (translated.match(HAN) ?? []).length;
    const latin = (translated.match(LATIN) ?? []).length;
    const share = han + latin === 0 ? 1 : han / (han + latin);

    if (share < HAN_SHARE_FLOOR) {
      issues.push({
        kind: 'untranslated',
        message: `譯文只有 ${Math.round(share * 100)}% 是中文，其餘仍是原文——這一段大概只有標題被翻到。`,
        excerpt: excerptAround(translated, 0, 30),
      });
    }
  }

  // --- macros ---------------------------------------------------------------
  const before = countMacros(source);
  const after = countMacros(translated);
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(key) ?? 0;
    const to = after.get(key) ?? 0;
    if (from === to) continue;
    issues.push({
      kind: 'macro',
      message:
        to === 0
          ? `${key} 在譯文中消失了（原文有 ${from} 個）。`
          : `${key} 的數量從 ${from} 變成 ${to}，模型${to > from ? '多加了' : '漏掉了'}。`,
    });
  }

  // --- structure ------------------------------------------------------------
  //
  // Both sides are trimmed first. `cleanOutput` strips surrounding whitespace
  // from every translation, so a source ending in a newline always came back
  // exactly one short — which flagged seventeen of eighteen lorebook entries on
  // a real card while telling the reader nothing. Only breaks *inside* the text
  // are structure.
  const sourceLines = countOf(source.trim(), '\n');
  const translatedLines = countOf(translated.replace(/\r\n/g, '\n').trim(), '\n');
  if (sourceLines !== translatedLines) {
    issues.push({
      kind: 'structure',
      message: `換行數量從 ${sourceLines} 變成 ${translatedLines}，段落結構可能被改動。`,
    });
  }

  // --- encoding -------------------------------------------------------------
  //
  // The cheapest check in this file and the one that has caught the most. A
  // single card came back carrying forty-nine replacement characters — one per
  // 370 — spread through the greetings, the lorebook and the description, while
  // every other check passed all thirty-six of its sections.
  //
  // Nothing here produced them: `http.ts` reads a response with one
  // `response.text()`, so there is no chunk boundary for a multi-byte character
  // to be split on. They arrive from the model, or from whatever sits between.
  //
  // There is nothing to weigh here, which is why this one has no exceptions
  // list: U+FFFD is never a character anybody meant to write, so a
  // hit is never a false alarm. What it replaced can only be recovered from the
  // source, which is why this reports rather than repairs — and why the source's
  // own are subtracted, so a card that arrived damaged is not blamed on the
  // translation.
  const lostBefore = countOf(source, REPLACEMENT);
  const lostAfter = countOf(translated, REPLACEMENT);
  if (lostAfter > lostBefore) {
    issues.push({
      kind: 'encoding',
      message: `譯文裡有 ${lostAfter - lostBefore} 個無法辨識的字元（U+FFFD），模型或端點把字吐壞了。原字已經不在譯文裡，要對照原文才補得回來。`,
      excerpt: excerptAround(translated, translated.indexOf(REPLACEMENT)),
    });
  }

  // --- translator's notes ---------------------------------------------------
  for (const { re, message } of NOTE_PATTERNS) {
    const match = re.exec(translated);
    // A note that was already in the source is the author's, not the model's.
    if (!match || re.test(source)) continue;
    issues.push({ kind: 'note', message, excerpt: excerptAround(translated, match.index, 30) });
    break;
  }

  return issues;
}
