import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  decideTranslations,
  describeCast,
  describeError,
  extractTerms,
  reviewTranslations,
} from '../ai';
import type { NameOptions, TermReview } from '../ai';
import type { CardFields } from '../card';
import type { GlossaryTerm } from '../glossary';
import type { Endpoint } from './useEndpoint';

export type TaskStatus = 'idle' | 'running' | 'done' | 'error';

export interface TaskProgress {
  done: number;
  total: number;
}

/** Fixed slots, since only one of each can run. */
export const EXTRACT_KEY = 'glossary:extract';
export const DECIDE_KEY = 'glossary:decide';
export const REVIEW_KEY = 'glossary:review';
export const CAST_KEY = 'glossary:cast';

/**
 * What is asked about the card rather than for a translation, each with its own state.
 *
 * They end with the card. A scan of one must not land its names on the next.
 */
export function useGlossaryTasks({ provider, gate }: Endpoint, targetLang: string) {
  const [status, setStatus] = useState<Record<string, TaskStatus>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Record<string, TaskProgress>>({});
  const controllers = useRef(new Map<string, AbortController>());

  useLayoutEffect(() => {
    const inFlight = controllers.current;
    return () => {
      inFlight.forEach((controller) => controller.abort());
      inFlight.clear();
    };
  }, []);

  /** True once it has all been read, and false when it was called off or failed. */
  const run = useCallback(
    async <Found>(
      key: string,
      onFound: (found: Found[]) => void,
      ask: (options: NameOptions<Found>) => Promise<unknown>,
    ): Promise<boolean> => {
      controllers.current.get(key)?.abort();
      const controller = new AbortController();
      controllers.current.set(key, controller);
      // Superseded or called off, in which case somebody else speaks for this slot.
      const current = () => controllers.current.get(key) === controller;

      setStatus((prev) => ({ ...prev, [key]: 'running' }));
      setErrors((prev) => ({ ...prev, [key]: '' }));
      setProgress(({ [key]: _, ...rest }) => rest);

      try {
        await ask({
          targetLang,
          gate,
          signal: controller.signal,
          onFound: (found) => current() && onFound(found),
          onProgress: (done, total) =>
            current() && setProgress((prev) => ({ ...prev, [key]: { done, total } })),
        });
        if (!current()) return false;
        setStatus((prev) => ({ ...prev, [key]: 'done' }));
        return true;
      } catch (error) {
        if (!current()) return false;
        setStatus((prev) => ({ ...prev, [key]: 'error' }));
        setErrors((prev) => ({ ...prev, [key]: describeError(error) }));
        return false;
      } finally {
        if (current()) controllers.current.delete(key);
      }
    },
    [gate, targetLang],
  );

  // Each hands over what it finds as the requests answer, so what the first few
  // came to is kept when a later one fails.

  /** Propose the proper nouns the lorebook keys did not already cover. */
  const extract = useCallback(
    (fields: CardFields, onFound: (terms: GlossaryTerm[]) => void) =>
      run(EXTRACT_KEY, onFound, (options) => extractTerms(provider, fields, options)),
    [provider, run],
  );

  /** Settle a translation for every term that has none. */
  const decide = useCallback(
    (fields: CardFields, terms: GlossaryTerm[], onFound: (terms: GlossaryTerm[]) => void) =>
      run(DECIDE_KEY, onFound, (options) => decideTranslations(provider, fields, terms, options)),
    [provider, run],
  );

  /** Read the decided names back and report the ones that look wrong. */
  const review = useCallback(
    (fields: CardFields, terms: GlossaryTerm[], onFound: (reviews: TermReview[]) => void) =>
      run(REVIEW_KEY, onFound, (options) => reviewTranslations(provider, fields, terms, options)),
    [provider, run],
  );

  /** Work out who is who. Hands over an empty text when there is nobody to tell apart. */
  const describe = useCallback(
    (fields: CardFields, onFound: (cast: string) => void) =>
      run<string>(CAST_KEY, ([cast]) => onFound(cast), async (options) =>
        options.onFound?.([await describeCast(provider, fields, options)]),
      ),
    [provider, run],
  );

  const cancel = useCallback((key: string) => {
    controllers.current.get(key)?.abort();
    controllers.current.delete(key);
    setStatus((prev) => ({ ...prev, [key]: 'idle' }));
  }, []);

  return { status, errors, progress, extract, decide, review, describe, cancel };
}
