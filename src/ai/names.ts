/**
 * Settling what things are called: finding the names on a card, deciding on a
 * translation for each, and reading the decisions back for mistakes.
 *
 * The three differ in what they ask and in what they make of an answer.
 * Everything else — going through a card in batches, a filter objecting to one
 * of them, an answer about something nobody asked, an instruction typed in where
 * a name belongs — happens to all of them alike, and is dealt with once, in
 * `askInBatches`, `listOf` and `nameIn`.
 */

import type { CardFields } from '../card';
import {
  CardSection,
  GlossaryTerm,
  TERM_KINDS,
  TermKind,
  cardSections,
  entryPaths,
  entryTitles,
  isDecided,
  isName,
  sectionGroup,
  snippetFor,
  termsInText,
  toTraditional,
  traditionalName,
  wantsTraditional,
} from '../glossary';
import { AskOptions, chatJson } from './ask';
import { CardContext, cardContext, contextBlock, nameRule } from './tasks';
import { Provider, ProviderError } from './types';

/** Reported as a progress step so a multi-request pass can show where it is. */
export type ProgressFn = (done: number, total: number) => void;

export interface NameOptions<Found> extends AskOptions {
  targetLang: string;
  onProgress?: ProgressFn;
  /** Told as each request answers, so a later one failing does not lose it. */
  onFound?: (found: Found[]) => void;
}

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

/** What makes one pass different from another. */
interface Question<Batch, Answer, Found> {
  /** For the message when it goes wrong. */
  doing: string;
  /** What the list in the answer is called. */
  list: 'terms' | 'issues';
  /** What the model is to do, given what the requests before this one came to. */
  instructions(found: Found[]): string;
  /** The batch in full, and then in fewer words for when a filter objects to those. */
  wordings(batch: Batch): string[];
  /** What one answer comes to, or null if it is no use. */
  read(answer: Answer): Found | null;
}

const isFiltered = (error: unknown): error is ProviderError =>
  error instanceof ProviderError && error.filtered;

/**
 * Put a question about one batch after the other, and collect what comes back.
 *
 * One at a time, since each may lean on what the last one settled. Being blocked
 * is about the words in that batch and says nothing of the next, so the rest are
 * still asked, and only then does it fail: a result with a hole in it has to say
 * so. Any other error would meet every batch alike and ends it there. Either
 * way, what had been found by then has been handed over.
 */
async function askInBatches<Batch, Answer, Found extends { source: string }>(
  provider: Provider,
  batches: Batch[],
  { doing, list, instructions, wordings, read }: Question<Batch, Answer, Found>,
  options: NameOptions<Found>,
): Promise<Found[]> {
  const found = new Map<string, Found>();
  const blocked: ProviderError[] = [];

  for (const [index, batch] of batches.entries()) {
    options.signal?.throwIfAborted();
    const system = instructions([...found.values()]);

    const ask = ([content, ...fewer]: string[]): Promise<Answer[]> =>
      chatJson<Answer>(
        provider,
        [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        options,
        list,
        doing,
      ).catch((error) => {
        if (fewer.length === 0 || !isFiltered(error)) throw error;
        return ask(fewer);
      });

    const answers = await ask(wordings(batch)).catch((error) => {
      if (!isFiltered(error)) throw error;
      blocked.push(error);
      return null;
    });
    options.signal?.throwIfAborted();

    if (answers) {
      const news: Found[] = [];
      for (const answer of answers) {
        const item = read(answer);
        if (!item || found.has(fold(item.source))) continue;
        found.set(fold(item.source), item);
        news.push(item);
      }
      options.onFound?.(news);
    }
    options.onProgress?.(index + 1, batches.length);
  }

  const [first] = blocked;
  if (first && blocked.length < batches.length) {
    const missed = `分成 ${batches.length} 次問，有 ${blocked.length} 次被擋下，其他的都處理好了。`;
    throw new ProviderError(`${missed}${first.message}`, first.options);
  }
  if (first) throw first;
  return [...found.values()];
}

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asTextList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(asText).filter((text) => text !== '') : [];

const asKind = (value: unknown): TermKind =>
  TERM_KINDS.includes(value as TermKind) ? (value as TermKind) : 'other';

const fold = (text: string): string => text.toLowerCase();

/** Enough terms that related ones meet, few enough that each gets thought about. */
const TERMS_PER_REQUEST = 40;

/**
 * A list of terms as the model is shown it, and the way back from an answer to
 * the term it is about.
 *
 * Each comes with what it is, the lorebook entry it keys and a place it is used.
 * Without those the model is translating a word, not a name on this card. If a
 * filter objects to one of the quotations, the words alone are a worse question
 * and far better than none.
 */
function listOf(
  fields: CardFields,
  terms: GlossaryTerm[],
  heading: string,
  /** What else to say of a term, before where it is used. */
  note: (term: GlossaryTerm) => string = () => '',
) {
  const sections = cardSections(fields);
  const titles = entryTitles(fields);
  const paths = entryPaths(fields);
  const bySource = new Map(terms.map((term) => [fold(term.source), term]));

  const bare = (term: GlossaryTerm) => `${term.source}（${term.kind}）${note(term)}`;
  const described = (term: GlossaryTerm) => {
    const title = titles.get(fold(term.source));
    const snippet = snippetFor(sections, term, paths.get(fold(term.source)));
    return [
      bare(term),
      title ? `｜世界書條目：${title}` : '',
      snippet ? `｜出現於：${snippet}` : '',
    ].join('');
  };

  return {
    batches: batchTerms(relatedFamilies(terms), TERMS_PER_REQUEST),
    wordings: (batch: GlossaryTerm[]): string[] =>
      [described, bare].map((say) =>
        [heading, ...batch.map((term, i) => `${i + 1}. ${say(term)}`)].join('\n'),
      ),
    /** Undefined for a term nobody asked about, which a model will bring up. */
    termOf: (answer: { s?: unknown }) => bySource.get(fold(asText(answer.s))),
  };
}

/**
 * The pending terms as families, so ones sharing a root travel together.
 *
 * Batches of forty are what let a 130-term card be named at all, but they also
 * mean the model decides each batch blind to the others. A real card came back
 * with `kassia` kept in the source language and `kassia's domain` rendered
 * 凱西亞的領域: the two were never in front of it at the same time, so no
 * instruction could have made them agree. Only being in one request can.
 *
 * A term's family is named by the shortest term contained in it, found with the
 * same word-aware matcher the glossary uses everywhere else — so `Kael` does not
 * claim `Kaelen`, and `sister` does not claim `sisters`. Plurals therefore stay
 * apart, which costs nothing: they are separate words that reach the same
 * translation on their own. It is the possessives and the compounds that drift.
 *
 * Families are emitted in the order their first member had, so everything else
 * keeps the seeded order — which follows the lorebook, and already puts one
 * entry's vocabulary together.
 */
function relatedFamilies(pending: GlossaryTerm[]): GlossaryTerm[][] {
  const rootOf = new Map<GlossaryTerm, string>();

  for (const term of pending) {
    const root = termsInText(term.source, pending).reduce(
      (shortest, inside) => (inside.source.length < shortest.length ? inside.source : shortest),
      term.source,
    );
    rootOf.set(term, fold(root));
  }

  const families = new Map<string, GlossaryTerm[]>();
  for (const term of pending) {
    const key = rootOf.get(term)!;
    families.set(key, [...(families.get(key) ?? []), term]);
  }

  const ordered: GlossaryTerm[][] = [];
  const emitted = new Set<string>();

  for (const term of pending) {
    const key = rootOf.get(term)!;
    if (emitted.has(key)) continue;
    emitted.add(key);
    ordered.push(families.get(key)!);
  }

  return ordered;
}

/**
 * Pack families into requests without splitting one that would fit.
 *
 * A family longer than the limit gets a request to itself rather than being cut
 * in half, for the same reason an oversized section does: the split is the one
 * thing this is trying to avoid.
 */
function batchTerms(families: GlossaryTerm[][], limit: number): GlossaryTerm[][] {
  const batches: GlossaryTerm[][] = [];
  let current: GlossaryTerm[] = [];

  for (const family of families) {
    if (current.length > 0 && current.length + family.length > limit) {
      batches.push(current);
      current = [];
    }
    current.push(...family);
  }

  if (current.length > 0) batches.push(current);
  return batches;
}

// ---------------------------------------------------------------------------
// Reading a name
// ---------------------------------------------------------------------------

/** The longest a translated lorebook key can plausibly be. `Guild of the Patient Clocks` is 27. */
const KEY_MAX_CHARS = 40;
/**
 * Whether an answer is an explanation rather than a key.
 *
 * Length alone does not catch it: a sentence of thirty characters is shorter
 * than the cap and still nothing a reader would ever type. A full stop is what
 * gives it away — a lorebook key does not contain one, and a sentence almost
 * always does. Written into an entry, prose matches nothing and has to be found
 * and deleted by hand later.
 */
const looksLikeProse = (word: string): boolean =>
  word.length > KEY_MAX_CHARS || /[\n。．｡]/.test(word);

/** Ways a model says "leave it alone" when it was asked for a translation. */
const KEEP_ORIGINAL_ANSWERS = new Set([
  '保留原文',
  '保持原文',
  '維持原文',
  '维持原文',
  '保留英文',
  '不翻譯',
  '不譯',
  '不译',
  'keep original',
  'keep as is',
  'original',
]);

/**
 * The word handed back as its own translation.
 *
 * Not a name, and worse than none: pinned as `church => church` it would force
 * English into every section that mentions one. A source already written in Han
 * is the exception, since 白河 for 白河 is simply right.
 */
const isBareEcho = (term: GlossaryTerm, target: string): boolean =>
  fold(target) === fold(term.source) && !/^[\p{Script=Han}\P{L}]+$/u.test(term.source);

const isKeepAnswer = (text: string): boolean =>
  KEEP_ORIGINAL_ANSWERS.has(text.toLowerCase().split(/[，,（(]/)[0].trim());

/**
 * What an answer says a term is to be called, or null if it does not say.
 *
 * Asked for a name, a model will also hand back the instruction to keep the
 * original, the word itself, or a sentence about it. Whatever gets past here is
 * pinned into every translation, and becomes a trigger nobody will ever type.
 */
function nameIn(
  answer: { t?: unknown; keep?: unknown },
  term: GlossaryTerm,
  targetLang: string,
): Pick<GlossaryTerm, 'target' | 'keepOriginal'> | null {
  const text = asText(answer.t);
  if (answer.keep === true || isKeepAnswer(text)) return { target: '', keepOriginal: true };
  if (!isName(text) || looksLikeProse(text) || isBareEcho(term, text)) return null;
  return { target: traditionalName(text, targetLang), keepOriginal: false };
}

// ---------------------------------------------------------------------------
// Finding them
// ---------------------------------------------------------------------------

/** About a page of text per request: enough context to judge, cheap enough to repeat. */
const EXTRACT_BATCH_CHARS = 4000;

const EXTRACT_PROMPT = `你是一位協助翻譯的術語整理員。請從以下角色卡內容中，找出所有需要統一譯名的專有名詞。

【算專有名詞】人名、地名、組織與勢力、稱謂與頭銜、專屬物品、專屬概念或設定用語。
【不算】一般名詞與形容詞、日常詞彙、{{char}} 與 {{user}} 等巨集、<START> 等標記、網站名稱與網址、卡片作者或上傳者的帳號。

【規則】
1. s 必須逐字取自原文，不要翻譯，也不要更動大小寫。
2. 同一個詞的其他寫法（縮寫、加冠詞、複數）放進 a，不要拆成多筆。
3. 「A & B」這種合稱裡的每個名字各自列一筆，不要放進 a。
4. 找不到任何專有名詞時回傳 {"terms":[]}。

【輸出格式】只輸出 JSON，不要有任何說明文字：
{"terms":[{"s":"原文詞","k":"person|place|org|item|title|concept|other","a":["其他寫法"]}]}`;

/** Group sections so each request carries roughly `limit` characters. */
function batchSections(sections: CardSection[], limit: number): CardSection[][] {
  const batches: CardSection[][] = [];
  let current: CardSection[] = [];
  let size = 0;

  for (const section of sections) {
    if (current.length > 0 && size + section.text.length > limit) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(section);
    size += section.text.length;
  }

  // A single section over the limit gets a request to itself rather than being
  // cut in half, which would slice terms apart at the seam.
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Candidate proper nouns from the whole card.
 *
 * Runs before any translation, so the names are agreed once instead of being
 * re-invented per field. Pair the result with `seedTerms`, which supplies the
 * lorebook keys for free — this pass only has to find what those missed.
 *
 * The creator's notes are left out. They never reach the conversation, and the
 * names in them are of sites and accounts rather than of anything in the story.
 */
export function extractTerms(
  provider: Provider,
  fields: CardFields,
  options: NameOptions<GlossaryTerm>,
): Promise<GlossaryTerm[]> {
  return askInBatches(
    provider,
    batchSections(
      cardSections(fields).filter(({ path }) => sectionGroup(path) !== 'notes'),
      EXTRACT_BATCH_CHARS,
    ),
    {
      doing: '抽取專有名詞',
      list: 'terms',
      instructions: () => EXTRACT_PROMPT,
      wordings: (batch) => [batch.map(({ label, text }) => `## ${label}\n${text}`).join('\n\n')],
      read: (answer: { s?: unknown; a?: unknown; k?: unknown }): GlossaryTerm | null => {
        const source = asText(answer.s);
        if (!isName(source)) return null;
        return {
          source,
          target: '',
          aliases: asTextList(answer.a).filter((alias) => fold(alias) !== fold(source)),
          kind: asKind(answer.k),
          origin: 'ai',
          locked: false,
          keepOriginal: false,
        };
      },
    },
    options,
  );
}

// ---------------------------------------------------------------------------
// Deciding on a translation
// ---------------------------------------------------------------------------

const decidePrompt = (targetLang: string, settled: GlossaryTerm[]): string => {
  const translated = settled.filter((term) => !term.keepOriginal);
  const kept = settled.filter((term) => term.keepOriginal);

  /**
   * Two lists, because one of them was being copied. Rendering a kept term as
   * `Emberwright => 保留原文` puts the flag in the exact shape this pass answers in,
   * and a model answered with `{"s":"Emberwright","t":"保留原文"}` — the
   * instruction typed into the 譯名 field. Rule 5 offers `keep`; the example
   * sitting beside it won. Kept terms carry no arrow now, so there is nothing
   * to imitate.
   */
  const known = [
    translated.length === 0
      ? ''
      : `

【已決定的譯名 — 必須沿用，不可更動，也不要重複輸出】
${translated.map((term) => `${term.source} => ${term.target}`).join('\n')}`,
    kept.length === 0
      ? ''
      : `

【維持原文的詞 — 不要翻譯，也不要重複輸出】
${kept.map((term) => term.source).join('、')}`,
  ].join('');

  return `你是一位專業的角色設定翻譯，正在為一張角色卡決定專有名詞的統一譯名。目標語言是${targetLang}。

【規則】
1. 每個詞只給一個譯名，整張卡共用。
2. 譯名要貼合角色卡的語境與文風，不要逐字硬譯，也不要自造生硬的組合——譯名要是讀得順的中文詞。
3. 先判斷這個詞在這張卡裡是什麼：組織、生物、地點、頭銜還是概念，再依那個身分翻，不要套用它在現實世界最常見的意思。奇幻設定裡的生物尤其不要用現實物種名。
4. 避開在中文口語裡會被讀成別的意思的詞。
5. ${nameRule(targetLang)}，此時把 keep 設為 true，不要填 t。
6. 只處理【待決定的詞】清單裡的詞，s 必須與清單中的原文完全一致。
7. 許多詞也是世界書的關鍵字，會拿去比對讀者輸入的文字。t 只能是讀者會打出來的那個詞本身：不要加說明、引號或標點，也不要造句。
8. 同一個意思的不同寫法給同一個譯名（7 yo、7 year-old、age: 7 都是七歲）。
9. 不確定怎麼翻的詞整筆不要輸出，不要給空字串，也不要把原文抄回來當譯名。${known}

【輸出格式】只輸出 JSON，不要有任何說明文字：
{"terms":[{"s":"原文詞","t":"譯名"},{"s":"原文詞","keep":true}]}`;
};

/**
 * Settle on a translation for every term that does not have one.
 *
 * Terms somebody already decided are sent as a "must reuse" list rather than
 * being re-asked, which is what keeps a second run from drifting away from the
 * first. Locked terms are never touched. The result is a set of decisions for
 * the caller to fold in with `mergeTerms`, so the precedence rules still apply.
 */
export function decideTranslations(
  provider: Provider,
  fields: CardFields,
  terms: GlossaryTerm[],
  options: NameOptions<GlossaryTerm>,
): Promise<GlossaryTerm[]> {
  const pending = terms.filter((term) => !term.locked && !isDecided(term));
  const settled = terms.filter(isDecided);
  const { batches, wordings, termOf } = listOf(fields, pending, '【待決定的詞】');

  return askInBatches(
    provider,
    batches,
    {
      doing: '決定譯名',
      list: 'terms',
      // With what the requests before this one settled, which it cannot see.
      instructions: (decided) => decidePrompt(options.targetLang, [...settled, ...decided]),
      wordings,
      read: (answer: { s?: unknown; t?: unknown; keep?: unknown }): GlossaryTerm | null => {
        const term = termOf(answer);
        const name = term && nameIn(answer, term, options.targetLang);
        return name ? { ...term, ...name, origin: 'ai' } : null;
      },
    },
    options,
  );
}

// ---------------------------------------------------------------------------
// Reading them back
// ---------------------------------------------------------------------------

/**
 * One translated name the review thinks is wrong.
 *
 * `current` is what the term said when it was reviewed, and it is what makes a
 * finding disposable: the moment somebody takes the suggestion, retypes the
 * name, or decides it differently, the finding no longer describes anything and
 * the viewer can drop it without having to ask again.
 */
export interface TermReview {
  source: string;
  /** The translation as reviewed. Empty when the term is kept in the source language. */
  current: string;
  suggestion: string;
  /** One line on why the current name does not work. */
  reason: string;
}

/**
 * The bar a finding has to clear.
 *
 * Deliberately asymmetric: the model is asked for the names that are wrong, not
 * for a verdict on every name. A verdict per term would spend most of its output
 * on the nine in ten that are fine, and a list padded with "這個沒問題" is a list
 * nobody reads to the end. The cost of that choice is that a model asked for
 * problems will find some, so the prompt spends its length on what does *not*
 * count — the same constraint `checks.ts` states, for the same reason: one
 * needless suggestion teaches the reader to skip the next one.
 *
 * Rule 4 is a preference, not a fact about translation: a Latin-script name in
 * the middle of Chinese prose breaks immersion in roleplay, which is what these
 * cards are for. It is also where a real run went wrong — `kassia` kept in the
 * source language while `kassia's domain` became 凱西亞的領域.
 */
const reviewPrompt = (targetLang: string, card: CardContext): string =>
  `你是一位資深的角色卡翻譯審稿。有人已經為這張卡的專有名詞決定了譯名，請你挑出其中真的該改的。目標語言是${targetLang}。

【該改的】
1. 譯名指向錯的東西——把設定裡的生物、組織、地點或概念，套成它在現實世界最常見的意思。
2. 譯名在中文裡會被讀成別的意思，或讀起來不像一個詞。
3. 同一個詞族前後不一致——詞根與它的複合詞用了不同的處理方式。
4. 人名、地名之類的專有名詞被標為「保留原文」。中文角色卡裡夾著外文名會讓讀者出戲，除非它本來就是縮寫或代號，否則應該音譯。

【不該改的】
- 只是換個說法、更文雅、或更貼近字面。譯名沒有唯一解，讀得通就不要動它。
- 同一個意思的不同寫法。
- 你沒把握的。寧可漏掉也不要硬提——每一條沒必要的建議，都會讓人更不想看這份清單。

【規則】
1. s 必須與清單中的原文完全一致。
2. t 是建議的新譯名，必須與現在的譯名不同。
3. why 用一句話說明現在這個為什麼不行。
4. 清單裡沒有一個該改時，回傳 {"issues":[]}。這是常見的結果，不是失敗。${contextBlock(card)}

【輸出格式】只輸出 JSON，不要有任何說明文字：
{"issues":[{"s":"原文詞","t":"建議譯名","why":"一句話理由"}]}`;

/**
 * Read the decided names back and say which ones are wrong.
 *
 * This is the layer the deterministic checks cannot reach. `simplifiedTargets`
 * can see a wrong character and `duplicateTargets` can see a collision, but no
 * rule can see that `parasite → 寄生蟲` should be 寄生體 on a card whose parasites
 * are not insects, or that `hive → 蜂巢` should be 蟲巢. That needs a reader who
 * knows what the card is about, which is what the background block and the
 * snippets are for.
 *
 * It is cheap where it counts: a 130-term card is four requests here against
 * thirty-six for the translation itself, so the judging can be given to a model
 * too expensive to write the whole card with.
 *
 * Nothing is written. The result is a list of findings for the viewer to offer,
 * one at a time, to somebody who can tell whether the model has a point.
 * Locked terms are skipped — locking already means "this one is settled", so it
 * doubles as the way to stop being asked about a finding you disagree with.
 */
export function reviewTranslations(
  provider: Provider,
  fields: CardFields,
  terms: GlossaryTerm[],
  options: NameOptions<TermReview>,
): Promise<TermReview[]> {
  const { targetLang } = options;
  const decided = terms.filter((term) => !term.locked && isDecided(term));
  const { batches, wordings, termOf } = listOf(
    fields,
    decided,
    '【要審的譯名】',
    (term) => `｜現在的譯名：${term.keepOriginal ? '保留原文' : term.target.trim()}`,
  );

  return askInBatches(
    provider,
    batches,
    {
      doing: '檢查譯名',
      list: 'issues',
      instructions: () => reviewPrompt(targetLang, cardContext(fields)),
      wordings,
      read: (answer: { s?: unknown; t?: unknown; why?: unknown }): TermReview | null => {
        const term = termOf(answer);
        const name = term && nameIn(answer, term, targetLang);
        // What is offered is a better name. Keeping the original is not one.
        if (!name || name.keepOriginal) return null;

        const suggestion = name.target;
        const current = term.keepOriginal ? '' : term.target.trim();
        // A suggestion that is what the term already says is not a finding, and
        // presenting it as one costs the reader a decision for nothing.
        if (fold(suggestion) === fold(current)) return null;
        // Nor is the same name in the other script, which `traditionalName` leaves
        // alone when it could have been meant.
        if (wantsTraditional(targetLang) && toTraditional(suggestion).text === current) return null;

        return { source: term.source, current, suggestion, reason: asText(answer.why) };
      },
    },
    options,
  );
}
