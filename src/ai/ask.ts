/**
 * Asking a model one thing: keeping to the pace, trying again when that helps,
 * and telling an answer from a refusal.
 *
 * What is asked, and what the answer means, is `tasks` for prose and `names` for
 * the glossary.
 */

import { parseJsonItems } from './json';
import { ChatMessage, Provider, ProviderError } from './types';

export interface AskOptions {
  temperature?: number;
  signal?: AbortSignal;
  /** Shared pause, so one throttled request slows every other one with it. */
  gate?: RateGate;
}

/**
 * The pace every request keeps to.
 *
 * It does two jobs. It spaces requests out so a per-minute quota is respected
 * before the endpoint has to say no — reacting to a 429 is too late, since the
 * quota is already spent and the window takes a minute to roll over. And it is
 * shared, so one throttled request slows every other one with it rather than
 * letting the other workers keep spending an allowance that has run out.
 */
export interface RateGate {
  wait(signal?: AbortSignal): Promise<void>;
  pause(ms: number): void;
}

/** `perMinute` of 0 disables pacing; the gate then only reacts to a 429. */
export function createRateGate(perMinute = 0): RateGate {
  const spacing = perMinute > 0 ? 60_000 / perMinute : 0;
  let next = 0;

  return {
    async wait(signal) {
      const now = Date.now();
      // Claim a slot before waiting for it, so concurrent callers queue behind
      // each other instead of all deciding the same moment is free.
      const start = Math.max(now, next);
      next = start + spacing;
      if (start > now) await delay(start - now, signal);
    },
    pause(ms) {
      next = Math.max(next, Date.now() + ms);
    },
  };
}

const MAX_ATTEMPTS = 3;
/** Being throttled is worth more patience than a hiccup is. */
const MAX_TRANSIENT_ATTEMPTS = 5;
/** A rate-limit window is measured in a minute, not in the 0.8s a blip needs. */
const TRANSIENT_BACKOFF_MS = 12_000;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

async function withRetry<T>(run: () => Promise<T>, options: AskOptions): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_TRANSIENT_ATTEMPTS; attempt++) {
    options.signal?.throwIfAborted();
    await options.gate?.wait(options.signal);

    try {
      return await run();
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      lastError = error;

      const failure = error instanceof ProviderError ? error : null;
      if (!failure?.retryable) break;

      const transient = failure.transient;
      if (attempt >= (transient ? MAX_TRANSIENT_ATTEMPTS : MAX_ATTEMPTS)) break;

      // A blip clears in under a second; a rate limit clears when the server's
      // window rolls over, which only the server knows — so prefer what it said.
      const waitMs = transient
        ? (failure.options.retryAfterMs ?? TRANSIENT_BACKOFF_MS * attempt)
        : 800 * attempt;

      if (transient) options.gate?.pause(waitMs);
      await delay(waitMs, options.signal);
    }
  }
  throw lastError;
}

const THOUGHT = 'think|thinking|thought|reasoning';
const THOUGHT_OPENS = new RegExp(`<(?:${THOUGHT})>`, 'gi');
const THOUGHT_ENDS = new RegExp(`</(?:${THOUGHT})>`, 'gi');

const countOf = (text: string, tag: RegExp): number => text.match(tag)?.length ?? 0;

/**
 * The answer, without the reasoning some endpoints leave in front of it.
 *
 * A reasoning model often drafts the whole answer before giving it, so what
 * arrives is the text twice with a `</think>` between. The opening tag is
 * usually missing, which makes the closing one the only mark to go by.
 *
 * `source` is what was asked about. A card can tell its character to think in
 * tags, and those belong in the answer: it ends with as many as the source has,
 * and only the one before them closes the model's own.
 *
 * Reasoning with nothing after it is a reply that was cut short, so it is thrown
 * as something worth asking again. Reasoning that arrives with no tag at all
 * cannot be told from an answer here.
 */
function withoutReasoning(text: string, source = ''): string {
  const unanswered = () =>
    new ProviderError('模型只回了思考過程，沒有給出結果。', { retryable: true });

  const ends = [...text.matchAll(THOUGHT_ENDS)];
  const own = countOf(source, THOUGHT_ENDS);
  const last = ends[ends.length - 1 - own];

  if (!last) {
    const left = countOf(text, THOUGHT_OPENS) - ends.length;
    const cutShort = left > countOf(source, THOUGHT_OPENS) - own;
    if (cutShort && text.trimStart().search(THOUGHT_OPENS) === 0) throw unanswered();
    return text;
  }

  const answer = text.slice(last.index + last[0].length).trim();
  if (!/[\p{L}\p{N}]/u.test(answer)) throw unanswered();
  // A fence that only opens was closing the draft, on the far side of the tag.
  return /^"""[\s\S]*(?<!""")$/.test(answer) ? answer.slice(3).trim() : answer;
}

interface Reading {
  /** The text being worked on, for telling its own tags from the model's. */
  source: string;
  /** Takes the answer out of the reply, or throws when there is none in it. */
  read?: (reply: string) => string;
  /** How spoiled an answer is. Anything above 0 is worth asking again for. */
  flawOf?: (answer: string) => number;
}

/**
 * Ask for prose.
 *
 * A spoiled answer is asked for again, and the least spoiled one is handed over
 * when none came out clean: half a translation that says so is more use than an
 * error, and it is what the later attempts could not better.
 */
export async function chatText(
  provider: Provider,
  messages: ChatMessage[],
  options: AskOptions,
  { source, read = (reply) => reply, flawOf = () => 0 }: Reading,
): Promise<string> {
  let least = { answer: '', flaw: Infinity };

  try {
    return await withRetry(async () => {
      const reply = await provider.chat(messages, {
        temperature: options.temperature ?? 0.3,
        topP: 0.8,
        signal: options.signal,
      });
      const answer = read(withoutReasoning(reply, source));
      const flaw = flawOf(answer);
      if (flaw === 0) return answer;
      if (flaw < least.flaw) least = { answer, flaw };
      throw new ProviderError('模型的回覆不完整。', { retryable: true });
    }, options);
  } catch (error) {
    if (least.flaw === Infinity || (error as Error).name === 'AbortError') throw error;
    return least.answer;
  }
}

/**
 * Ask for a JSON list and parse it.
 *
 * The parse happens *inside* the retried closure on purpose: malformed JSON is
 * a retryable `ProviderError`, and asking the same question again is usually
 * what fixes it. Parsing outside the loop would waste that.
 */
export function chatJson<T>(
  provider: Provider,
  messages: ChatMessage[],
  options: AskOptions,
  key: string,
  doing: string,
): Promise<T[]> {
  return withRetry(async () => {
    const reply = await provider.chat(messages, {
      // Naming and extraction are recall tasks, not creative ones.
      temperature: 0.1,
      topP: 0.8,
      json: true,
      signal: options.signal,
    });
    const text = withoutReasoning(reply);
    try {
      return parseJsonItems<T>(text, key, doing);
    } catch (error) {
      // Valid output here is JSON, so prose that opens with a refusal is one.
      // Retrying it three times only buys three more refusals.
      if (!REFUSAL.test(text)) throw error;
      throw new ProviderError(
        `${doing}時模型拒絕作答，不是格式問題。回應開頭是：${text.trim().slice(0, 80)}`,
        { retryable: false, filtered: true },
      );
    }
  }, options);
}

/**
 * What a model says instead of doing the work.
 *
 * A refusal that arrives as an HTTP error or a `content_filter` finish reason
 * is already understood. This is the other kind: a perfectly ordinary 200
 * carrying a polite sentence about why not. Nothing downstream could tell it
 * from an answer, so on the JSON tasks it surfaced as「格式不對」— which sends
 * the reader off to fix their prompt or their parser — and on a translation it
 * was simply written into the card as though it were the translation.
 *
 * Anchored to the start, because a card may well contain an apology in its
 * dialogue; a refusal is what the reply opens with.
 *
 * Which means every apology needs its intensifiers spelled out. 「很抱歉」 opens a
 * refusal at least as often as bare 「抱歉」 does, and with the anchor in place a
 * missing 「很」 was the whole difference between a section being marked blocked
 * and the refusal being written into the card as its translation.
 */
export const REFUSAL =
  /^\s*(?:i\s*(?:'m|’m|am)\s+(?:sorry|afraid|unable|not\s+able)|i\s+(?:can'?t|cannot|won'?t|will\s+not|must\s+decline|have\s+to\s+decline)|sorry[,.]|unfortunately[,，]|as\s+an\s+ai\b|i\s+apolog|(?:很|非常|真的|十分)?(?:抱歉|對不起|对不起)|不好意思|我(?:必須|必须)?(?:無法|无法|不能|不會|不会|婉拒|拒絕|拒绝|很抱歉))/i;
