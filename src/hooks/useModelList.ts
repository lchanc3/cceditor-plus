import { useCallback, useEffect, useRef, useState } from 'react';

import { AISettings, ModelInfo, createProvider, describeError } from '../ai';

/**
 * Lists already fetched, for as long as the page is open. NanoGPT's takes some
 * ten seconds to arrive, which is not something to sit through each time the
 * settings are opened.
 */
const fetched = new Map<string, ModelInfo[]>();

/** What decides which list an endpoint would give. The chosen model does not. */
function listKey({ provider, gemini, openai }: AISettings): string {
  switch (provider) {
    case 'gemini':
      return JSON.stringify([provider, gemini.apiKey.trim()]);
    case 'nanogpt':
      return provider;
    case 'openai':
      return JSON.stringify([provider, openai.baseUrl.trim(), openai.apiKey.trim()]);
  }
}

export function useModelList(settings: AISettings) {
  const key = listKey(settings);
  const [state, setState] = useState<{ key: string; loading: boolean; error: string }>();
  // What is shown is always about the endpoint as it is now, not the one that
  // was being typed when a request went out.
  const { loading, error } = state?.key === key ? state : { loading: false, error: '' };

  const current = useRef(settings);
  current.current = settings;
  const controller = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [key],
  );

  /** Fetch the list, unless it is here or on its way already. */
  const load = useCallback(
    async (again = false) => {
      if (controller.current || (!again && fetched.has(key))) return;
      const mine = new AbortController();
      controller.current = mine;
      setState({ key, loading: true, error: '' });

      try {
        const models = await createProvider(current.current).listModels(mine.signal);
        fetched.set(key, models);
        if (!mine.signal.aborted) setState({ key, loading: false, error: '' });
      } catch (failure) {
        if (!mine.signal.aborted) {
          setState({ key, loading: false, error: describeError(failure) });
        }
      } finally {
        if (controller.current === mine) controller.current = null;
      }
    },
    [key],
  );

  return { models: fetched.get(key), loading, error, load };
}
