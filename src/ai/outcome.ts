/**
 * What became of one section.
 *
 * Exactly five things can, and every caller has to agree on them: what is
 * written to the card, what may be retried and what the report calls it all
 * follow from the kind. They used to be read off a handful of optional flags,
 * which is how a section handed back untranslated was counted as a success and
 * a cancelled one as a failure.
 */

import {
  GlossaryTerm,
  TranslationIssue,
  checkConversion,
  checkTranslation,
  isEcho,
  toTraditional,
  wantsTraditional,
} from '../glossary';
import { ProviderError } from './types';

export type FailureReason = 'filtered' | 'tooLong' | 'throttled' | 'error';

/** `edited`: the user changed the section meanwhile. `stopped`: others kept failing. */
export type UnreachedReason = 'cancelled' | 'edited' | 'stopped';

export type Outcome =
  /** 翻好了. `converted` counts the simplified characters put right. */
  | { kind: 'done'; text: string; converted: number }
  /** 有疑慮 — written all the same, for the user to judge. */
  | { kind: 'doubtful'; text: string; converted: number; issues: TranslationIssue[] }
  /** 沒翻到 — the original came back word for word. */
  | { kind: 'echoed' }
  /** 失敗 — it was sent, and nothing usable came back. */
  | { kind: 'failed'; reason: FailureReason; message: string }
  /** 沒輪到 — it stopped before there was a translation to keep. */
  | { kind: 'unreached'; reason: UnreachedReason };

/** Said wherever a single section reports 沒翻到 on its own. */
export const ECHOED = '沒翻到：模型把原文原封退了回來，卡片維持原樣，可以再試一次。';

export function describeError(error: unknown): string {
  if ((error as Error)?.name === 'AbortError') return '已取消。';
  if (error instanceof ProviderError) return error.message;
  if (error instanceof Error) return error.message;
  return '發生未知錯誤。';
}

/** Read an answer the model did give. */
export function judge(
  source: string,
  answer: string,
  { targetLang, glossary, cast }: { targetLang: string; glossary?: GlossaryTerm[]; cast?: string },
): Outcome {
  // Before anything is converted: a simplified original handed back would
  // otherwise come out traditional, and look like a translation.
  if (isEcho(source, answer)) return { kind: 'echoed' };

  const conversion = wantsTraditional(targetLang)
    ? toTraditional(answer, { source, glossary })
    : null;
  const text = conversion?.text ?? answer;
  const converted = conversion?.changed.length ?? 0;

  const issues = [
    ...checkTranslation(source, text, { targetLang, glossary, cast }),
    ...(conversion ? checkConversion(conversion) : []),
  ];
  return issues.length > 0
    ? { kind: 'doubtful', text, converted, issues }
    : { kind: 'done', text, converted };
}

/** Read an answer that never came. */
export function failure(error: unknown): Outcome {
  if ((error as Error)?.name === 'AbortError') return { kind: 'unreached', reason: 'cancelled' };

  const known = error instanceof ProviderError ? error : null;
  const reason = known?.filtered
    ? 'filtered'
    : known?.tooLong
      ? 'tooLong'
      : known?.transient
        ? 'throttled'
        : 'error';
  return { kind: 'failed', reason, message: describeError(error) };
}

/** The text to write to the card, or null when the card is to stay as it is. */
export const landedText = (outcome: Outcome): string | null =>
  outcome.kind === 'done' || outcome.kind === 'doubtful' ? outcome.text : null;
