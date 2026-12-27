/**
 * Who is who on a card, asked once before any of it is translated.
 *
 * Some languages have to say what others leave open. English has one `sister`
 * where Chinese has an older and a younger, and which of them is meant is often
 * said once, somewhere else on the card. Sections are translated one request at a
 * time, so each guesses, and they guess differently.
 *
 * Here the whole card is read in one go. The answer is a draft: it goes in front
 * of somebody before anything is translated by it, because a wrong one is then
 * wrong everywhere, and a few lines are quicker to check than a whole card.
 */

import type { CardFields } from '../card';
import { cardSections, sectionGroup, toTraditional, wantsTraditional } from '../glossary';
import { AskOptions, REFUSAL, chatText } from './ask';
import { cleanOutput } from './tasks';
import { Provider, ProviderError } from './types';

/** Who people are is said early on. A long lorebook would only add to the bill. */
const CARD_LIMIT = 24_000;

/**
 * Names stay as they are spelled. What becomes of them is the glossary's to say,
 * often later than this, and a second opinion would go along with every section.
 */
const castPrompt = (targetLang: string): string =>
  `你是一位協助翻譯的編輯。請讀完這張角色卡，整理出翻譯成${targetLang}之前必須先弄清楚的人物關係。譯者每次只看得到其中一段，會照你這份清單決定性別和稱謂。

【每個人物一行】
名字：性別，年齡，和其他人物的關係，怎麼稱呼對方。

【規則】
1. 名字照原文拼寫，不要翻譯，{{char}} 和 {{user}} 也照寫。其餘文字用${targetLang}。
2. 性別除了看寫明的，也要看代名詞和稱謂，例如 he／she、his／her、boyfriend。{{user}} 的性別常常只出現在別人提到他的句子裡，要特別找。
3. 原文的親屬稱呼沒有分長幼，而${targetLang}有分時，一定要分清楚，例如是姐姐還是妹妹。先看年齡，再看上下文。
4. 同一個人只寫一行。{{char}} 就是某個有名字的人物時，寫成「{{char}}（名字）」。
5. 看不出來的那一項整個不寫，不要猜，也不要寫「不明」。
6. 只寫性別、年齡、關係和稱呼。發生過什麼事、個性、外貌都不要寫，例如「出差中」「很崇拜他」。
7. 每行不超過 60 字，最多 10 行。
8. 沒有任何人物關係可寫時，只回一個「無」字。

【輸出格式】只輸出清單本身，不要標題或說明，例如：
{{char}}（甲）：女，30 歲，乙的姐姐，叫乙「小鬼」。
乙：男，27 歲，甲的弟弟。`;

/** `性別不明`, `年齡：未知`: a slot of the form filled in with nothing. */
const UNKNOWN =
  /^(?:性[別别]|年[齡龄紀纪]|[關关]係|关系|[稱称]呼|身[份分])?\s*[:：]?\s*(?:不明|不[詳详]|未知|不[確确]定|未提及|未[說说]明|[沒没]有?提到)的?$/u;

/**
 * The list without what the model did not know.
 *
 * Told to leave such things out it still fills them in, and a translator handed
 * 「性別不明」 takes it for something the card says and writes around it.
 */
function withoutUnknowns(cast: string): string {
  return cast
    .split('\n')
    .flatMap((line) => {
      const [, name, said] = /^([^:：]*[:：])(.*)$/u.exec(line) ?? [];
      if (said === undefined) return [line];
      const parts = said.replace(/[。.]\s*$/u, '').split(/[，,；;]/u).map((part) => part.trim());
      const known = parts.filter((part) => !UNKNOWN.test(part));
      if (known.length === parts.length) return [line];
      return known.length > 0 ? [`${name}${known.join('，')}。`] : [];
    })
    .join('\n');
}

/** The draft, or nothing when the card has nobody to tell apart. */
export async function describeCast(
  provider: Provider,
  fields: CardFields,
  options: AskOptions & { targetLang: string },
): Promise<string> {
  const { targetLang } = options;
  const card = cardSections(fields)
    .filter(({ path }) => sectionGroup(path) !== 'notes')
    .map(({ label, text }) => `## ${label}\n${text}`)
    .join('\n\n')
    .slice(0, CARD_LIMIT);
  if (card === '') return '';

  const reply = await chatText(
    provider,
    [
      { role: 'system', content: castPrompt(targetLang) },
      { role: 'user', content: card },
    ],
    // Reading, not writing: there is one right answer to who is older.
    { ...options, temperature: 0.1 },
    { source: card },
  );

  const answer = cleanOutput(reply, card);
  if (REFUSAL.test(answer)) {
    throw new ProviderError(`模型拒絕整理人物關係，回覆的是：${answer.slice(0, 80)}`, {
      retryable: false,
      filtered: true,
    });
  }
  if (/^\P{L}*無\P{L}*$/u.test(answer)) return '';
  const known = withoutUnknowns(answer);
  return wantsTraditional(targetLang) ? toTraditional(known, { source: card }).text : known;
}
