/**
 * Translating one stretch of prose.
 *
 * The prompt is carried over from the previous version — it was well tuned,
 * particularly the instruction to leave {{char}} / {{user}} macros alone and to
 * emit nothing but the translation. What it is given besides the text is the
 * card's background and the names already settled, by `names`.
 *
 * This is one request. What order they go in, and what is done with the answers,
 * belongs to `state/translationFlow`.
 */

import type { CardFields } from '../card';
import {
  GlossaryTerm,
  cardSections,
  flawOf,
  isDecided,
  parseSectionPath,
  termsInText,
} from '../glossary';
import { AskOptions, REFUSAL, chatText } from './ask';
import { Provider, ProviderError } from './types';

export interface TranslateOptions extends AskOptions {
  targetLang: string;
  /**
   * The whole glossary. Only the terms the text actually contains are sent, so
   * a 200-term card still produces a short prompt.
   */
  glossary?: GlossaryTerm[];
  /** Register, pronouns, forms of address — what the glossary cannot pin down. */
  styleNotes?: string;
  /** Who is who, as somebody has settled it. Goes along with every section. */
  cast?: string;
  /** Who the card is about, so a section translated alone knows whose world it is. */
  card?: CardContext;
  /** What this particular section is. */
  section?: SectionContext;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

/**
 * Background about the card, sent with every section.
 *
 * Sections are translated one request at a time, which means a lorebook entry
 * arrives at the model with no idea whose card it is or what the other nineteen
 * entries said. The glossary fixes the proper nouns; this fixes everything a
 * translator would otherwise have to guess — who is speaking, what kind of
 * world it is, whether a word is a place or a title.
 */
export interface CardContext {
  name: string;
  nickname: string;
  summary: string;
}

/** What one section is, which the section's own text rarely says. */
export interface SectionContext {
  label: string;
  keys: string[];
}

/** Enough of the description to establish the setting, without paying for all of it. */
const SUMMARY_LIMIT = 320;

function summarise(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > SUMMARY_LIMIT ? `${flat.slice(0, SUMMARY_LIMIT)}…` : flat;
}

export function cardContext(fields: CardFields, forPath?: string): CardContext {
  return {
    name: fields.name.trim(),
    nickname: fields.nickname?.trim() ?? '',
    // Translating the description means the summary would just be the text
    // again, so it is dropped rather than paid for twice.
    summary: forPath === 'description' ? '' : summarise(fields.description),
  };
}

export function sectionContext(fields: CardFields, path: string): SectionContext | undefined {
  const section = cardSections(fields).find((entry) => entry.path === path);
  if (!section) return undefined;

  const target = parseSectionPath(path);
  const keys =
    target?.kind === 'lore' ? (fields.character_book?.entries[target.index]?.keys ?? []) : [];

  return { label: section.label, keys };
}

export function contextBlock(card?: CardContext, section?: SectionContext): string {
  const lines: string[] = [];

  if (card?.name) {
    lines.push(`角色：${card.name}${card.nickname ? `（又稱 ${card.nickname}）` : ''}`);
  }
  if (card?.summary) lines.push(`設定摘要：${card.summary}`);
  if (section?.label) {
    const keys = section.keys.length > 0 ? `｜觸發關鍵字：${section.keys.join('、')}` : '';
    lines.push(`本段內容是：${section.label}${keys}`);
  }

  if (lines.length === 0) return '';

  // The instruction not to translate the block matters: without it the model
  // helpfully returns the background as part of the answer.
  return `

【卡片背景 — 只用來理解上下文，絕對不要翻譯或輸出這一段】
${lines.join('\n')}`;
}

function glossaryBlock(terms: GlossaryTerm[]): string {
  // A term is only worth sending once somebody has decided what to do with it.
  const decided = terms.filter(isDecided);
  if (decided.length === 0) return '';

  const lines = decided.map((term) =>
    term.keepOriginal ? `${term.source} => 保留原文，不可翻譯` : `${term.source} => ${term.target}`,
  );

  return `

【術語表 — 必須嚴格採用】
${lines.join('\n')}

術語表規則：
- 表中的詞每次出現，一律使用指定譯名，不得改譯、簡稱或加註。
- 標示「保留原文」的詞，維持原文拼寫不翻譯，人名、地名也不例外。
- 未列在表中的專有名詞，依你的判斷翻譯，但同一段內必須前後一致。`;
}

/** Settled by a person, so it outranks whatever the model makes of the text. */
const castBlock = (cast: string | undefined): string =>
  cast?.trim()
    ? `\n\n【人物關係 — 性別、長幼與稱謂一律照這裡，不要翻譯或輸出這一段】\n${cast.trim()}`
    : '';

const styleBlock = (notes: string | undefined): string =>
  notes?.trim() ? `\n\n【文風要求】\n${notes.trim()}` : '';

/**
 * What becomes of a name, said the same way wherever one is translated.
 *
 * A card is read in play, and a foreign name in the middle of the scene takes
 * the reader out of it. Most cards have neither a lorebook nor a glossary, so
 * for those the prompt that translates the prose is the only one to say so.
 */
export const nameRule = (targetLang: string): string =>
  `人名、地名一律譯成${targetLang}：有通行的譯名就用它，沒有就音譯或意譯。只有本來就是縮寫或代號的詞才維持原文`;

/**
 * The character under both names, when somebody has settled the second.
 *
 * A term only goes along with prose that contains it, and prose says `Tamsin`
 * where the card says `Tamsin Vale`. This goes along every time.
 */
function characterRule({ card, glossary = [] }: TranslateOptions): string {
  const name = card?.name.toLowerCase();
  const called = glossary.find(
    (term) =>
      !term.keepOriginal &&
      isDecided(term) &&
      (term.source.toLowerCase() === name || term.target.toLowerCase() === name),
  );
  if (!called) return '';
  return `。這個角色原名「${called.source}」，譯名已定為「${called.target}」：內文寫全名、只寫名或只寫姓，都用這個譯名裡對應的部分`;
}

const systemPrompt = (options: TranslateOptions, pinned: GlossaryTerm[]) =>
  `你是一位專業的角色設定翻譯。請將以下內容翻譯成${options.targetLang}。

【嚴格指令】：
1. 保持角色的語氣與性格特徵。
2. 絕對保留所有技術性格式與變數（如 {{char}}, {{user}}, <START>, {{original}} 等），不可翻譯或改寫。
3. 保留原文的換行與段落結構。
4. 絕不輸出任何解釋、開場白或是結尾語（例如：「這是一份翻譯...」）。
5. 只允許輸出純粹的翻譯內容。
6. ${nameRule(options.targetLang)}${characterRule(options)}。
7. 待翻譯內容以 """ 標示首尾，那是分隔符而非內容，輸出時不可保留。${contextBlock(options.card, options.section)}${castBlock(options.cast)}${styleBlock(options.styleNotes)}${glossaryBlock(pinned)}`;

/**
 * Whether a translation is really a refusal.
 *
 * The marker alone is not enough: a section whose source apologises should come
 * back apologising, and a card has plenty of dialogue that does. What gives a
 * refusal away is that the apology has no counterpart in the source — the model
 * opened with something the text it was given never said.
 *
 * The length is the second half of that. A long reply that merely opens with an
 * apologetic line is a translation of one; a refusal stands in for a whole
 * section, so it is short — but short against what it replaced, not against a
 * fixed number. A model that explains itself over four paragraphs, or does so in
 * a language that spends more characters saying the same thing, clears any
 * absolute cap while still being a fraction of what it declined. Measured on a
 * real card, genuine translations ran between 0.37 and 0.57 of their source.
 */
const REFUSAL_MAX_CHARS = 200;
const REFUSAL_MAX_SHARE = 0.25;

/**
 * A reply that talks about the request instead of answering it.
 *
 * The length rules miss the refusal that argues its case: one that enumerates
 * every objectionable thing it found runs to several hundred characters, and
 * against a middling lorebook entry that lands around 0.38 of the source —
 * inside the range real translations occupy, so no threshold separates them.
 *
 * What separates them is subject. A translated character card describes a
 * character; it does not discuss the translation, the request, or what may be
 * assisted with. Requiring the source not to say these things keeps the card
 * about a translator, or a system prompt that mentions translating, from
 * tripping it.
 */
const TASK_TALK =
  /翻譯|翻译|譯成|译成|婉拒|拒絕|拒绝|無法協助|无法协助|內容政策|内容政策|使用政策|使用準則|指導方針|指导方针|很樂意|很乐意|樂意為您|乐意为您|translat|content polic|guidelines|as an\b ai\b|language model|happy to (?:help|assist)|assist with (?:this|that)/i;

/**
 * Biased towards flagging, deliberately.
 *
 * The two outcomes are not symmetrical. A section wrongly called a refusal is
 * marked blocked and keeps its source, and costs one retry to put right. A
 * refusal not recognised is written into the card over the entry it replaced,
 * and there is no undo and no history — the draft holds one version — so the
 * only copy of that entry is gone. Given that, an extra retry is cheap.
 */
function refusedToTranslate(source: string, output: string): boolean {
  if (!REFUSAL.test(output) || REFUSAL.test(source)) return false;
  if (output.length < REFUSAL_MAX_CHARS) return true;
  if (output.length < source.length * REFUSAL_MAX_SHARE) return true;
  return TASK_TALK.test(output) && !TASK_TALK.test(source);
}

/**
 * A wrapper the model put around the translation, and the one it was handed.
 *
 * The source goes over fenced in `"""`, and a model that answers in the shape of
 * what it was given hands that fence back around the translation. Both come off
 * here. Half a fence comes off as well when it has a line to itself, unless the
 * source has one of its own. A `"""` in front of the text is left where the reader
 * can see it, since nothing tells it apart from punctuation the text opens with.
 */
const WRAPPERS = [/^```(?:\w+)?\r?\n([\s\S]*?)\r?\n```$/, /^"""\r?\n?([\s\S]*?)\r?\n?"""$/];

/**
 * Strip a wrapper the model added despite being told not to.
 *
 * This runs before the refusal check, which is anchored at the start of the
 * reply: a refusal that arrives wrapped is only recognisable once the wrapper is
 * off, and one that is not recognised is written into the card as its
 * translation.
 */
export function cleanOutput(text: string, source: string): string {
  let out = text.trim();

  // Twice, since one pass leaves the inner half of a nested pair behind. An
  // empty inside is not a wrapper — that is a reply with nothing in it, and it
  // should reach the checks as what it is rather than as an empty section.
  for (let pass = 0; pass < 2; pass += 1) {
    const before = out;
    for (const wrapper of WRAPPERS) {
      const inner = out.match(wrapper)?.[1]?.trim();
      if (inner) out = inner;
    }
    if (out === before) break;
  }

  if (source.includes('"""')) return out;
  return out.replace(/^"""\r?\n|\r?\n"""$/g, '').trim();
}

export async function translateText(
  provider: Provider,
  content: string,
  options: TranslateOptions,
): Promise<string> {
  if (!content.trim()) return content;

  // Filtering here rather than at the call site means a caller cannot forget to
  // do it and quietly send the whole glossary with every field.
  const pinned = options.glossary ? termsInText(content, options.glossary) : [];

  return chatText(
    provider,
    [
      { role: 'system', content: systemPrompt(options, pinned) },
      { role: 'user', content: `待翻譯內容：\n"""\n${content}\n"""` },
    ],
    options,
    {
      source: content,
      read: (reply) => {
        const translated = cleanOutput(reply, content);
        if (refusedToTranslate(content, translated)) {
          throw new ProviderError(`模型拒絕翻譯這一段，回覆的是：${translated.slice(0, 80)}`, {
            retryable: false,
            filtered: true,
          });
        }
        return translated;
      },
      flawOf: (translated) => flawOf(content, translated, options),
    },
  );
}
