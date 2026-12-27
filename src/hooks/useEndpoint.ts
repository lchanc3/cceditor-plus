import { useMemo } from 'react';

import { AISettings, Provider, RateGate, createProvider, createRateGate } from '../ai';

export interface Endpoint {
  provider: Provider;
  /** One budget, shared by everything that draws on the same per-minute quota. */
  gate: RateGate;
}

export function useEndpoint(settings: AISettings): Endpoint {
  const provider = useMemo(() => createProvider(settings), [settings]);
  const gate = useMemo(
    () => createRateGate(settings.requestsPerMinute),
    [settings.requestsPerMinute],
  );
  return useMemo(() => ({ provider, gate }), [provider, gate]);
}
