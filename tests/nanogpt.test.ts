/**
 * NanoGPT as a service of its own: what goes to it, what comes back, and where
 * the settings of somebody already using it end up.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AISettings,
  DEFAULT_SETTINGS,
  ProviderError,
  createProvider,
  restoreSettings,
} from '../src/ai';

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function answering(...replies: { status?: number; body: unknown }[]) {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status = 200, body } = replies[Math.min(sent.length, replies.length - 1)];
    sent.push({
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : {},
    });
    return new Response(JSON.stringify(body), { status });
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

const settings = (more: Partial<AISettings> = {}): AISettings => ({
  ...DEFAULT_SETTINGS,
  provider: 'nanogpt',
  nanogpt: { apiKey: 'nano-key', model: 'z-ai/glm-5.3' },
  ...more,
});
const hello = [{ role: 'user' as const, content: 'hi' }];
const reply = { choices: [{ message: { content: '嗨' }, finish_reason: 'stop' }] };

describe('talking to NanoGPT', () => {
  it('sends its own key and model to its own address', async () => {
    const sent = answering({ body: reply });
    await expect(createProvider(settings()).chat(hello)).resolves.toBe('嗨');
    expect(sent[0].url).toBe('https://api.nano-gpt.com/api/v1/chat/completions');
    expect(sent[0].headers.Authorization).toBe('Bearer nano-key');
    expect(sent[0].body.model).toBe('z-ai/glm-5.3');
  });

  it('asks for the whole public list, without saying who is asking', async () => {
    // With a key, the list is cut down to what that account has chosen to see.
    const sent = answering({ body: { data: [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }] } });
    const models = await createProvider(settings()).listModels();
    expect(models).toHaveLength(2);
    expect(sent[0].url).toBe('https://api.nano-gpt.com/api/v1/models?detailed=true');
    expect(sent[0].headers).toEqual({});
  });

  it('spells thinking switched off the way NanoGPT does', async () => {
    const sent = answering({ body: reply });
    await createProvider(settings({ reasoning: 'off' })).chat(hello);
    expect(sent[0].body.reasoning_effort).toBe('none');

    const other = answering({ body: reply });
    await createProvider(settings({ reasoning: 'off', provider: 'openai' })).chat(hello);
    expect(other[0].body.reasoning_effort).toBe('minimal');
  });

  it('goes on without the hint for a model that cannot stop thinking', async () => {
    const sent = answering({ status: 400, body: { error: { message: 'cannot disable' } } }, { body: reply });
    await expect(createProvider(settings({ reasoning: 'off' })).chat(hello)).resolves.toBe('嗨');
    expect(sent[1].body).not.toHaveProperty('reasoning_effort');
  });
});

describe('before anything is sent', () => {
  it('asks for whatever is still missing', async () => {
    const sent = answering({ body: reply });
    const without = (nanogpt: AISettings['nanogpt']) => createProvider(settings({ nanogpt })).chat(hello);
    await expect(without({ apiKey: ' ', model: 'm' })).rejects.toThrow('NanoGPT 的 API Key');
    await expect(without({ apiKey: 'k', model: '' })).rejects.toThrow('尚未選擇模型');
    expect(sent).toEqual([]);
  });
});

describe('when it refuses', () => {
  const refusal = async (status: number, body: unknown) => {
    answering({ status, body });
    const error = await createProvider(settings()).chat(hello).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    return error as ProviderError;
  };

  it('tells a blocked or oversized section from a broken connection, by the code', async () => {
    const blocked = await refusal(400, {
      error: { message: 'Request rejected', code: 'content_policy_violation' },
    });
    expect(blocked.filtered).toBe(true);

    const long = await refusal(400, {
      error: { message: 'Too many tokens', code: 'context_length_exceeded' },
    });
    expect(long.tooLong).toBe(true);
    expect(long.filtered).toBe(false);
  });

  it('says what to do about a bad key and an empty balance', async () => {
    // Its own words for a bad key are "Invalid session".
    expect((await refusal(401, { error: { message: 'Invalid session' } })).message).toContain('API Key');
    expect((await refusal(402, { error: 'Insufficient balance' })).message).toContain('餘額');
  });
});

describe('settings', () => {
  const saved = (baseUrl: string, more = {}) => ({
    provider: 'openai' as const,
    openai: { baseUrl, apiKey: 'nano-key', model: 'z-ai/glm-5.3' },
    ...more,
  });

  it('move over for somebody who was already using it through the general option', () => {
    for (const url of ['https://nano-gpt.com/api/v1', 'https://api.nano-gpt.com/api/v1/']) {
      const restored = restoreSettings(saved(url));
      expect(restored.provider).toBe('nanogpt');
      expect(restored.nanogpt).toEqual({ apiKey: 'nano-key', model: 'z-ai/glm-5.3' });
      expect(restored.openai).toEqual(DEFAULT_SETTINGS.openai);
    }
  });

  it('do not switch over somebody who was using Gemini at the time', () => {
    const restored = restoreSettings(saved('https://nano-gpt.com/api/v1', { provider: 'gemini' }));
    expect(restored.provider).toBe('gemini');
    expect(restored.nanogpt.apiKey).toBe('nano-key');
  });

  it('stay put for any other address, NanoGPT’s own special ones included', () => {
    for (const url of ['https://nano-gpt.com/api/subscription/v1', 'https://api.openai.com/v1', 'nope']) {
      const restored = restoreSettings(saved(url));
      expect(restored.provider).toBe('openai');
      expect(restored.openai.baseUrl).toBe(url);
      expect(restored.nanogpt).toEqual(DEFAULT_SETTINGS.nanogpt);
    }
  });

  it('are never overwritten once it has some of its own', () => {
    const own = { apiKey: 'newer', model: 'b' };
    const restored = restoreSettings(saved('https://nano-gpt.com/api/v1', { nanogpt: own }));
    expect(restored.nanogpt).toEqual(own);
    expect(restored.provider).toBe('openai');
  });

  it('fall back to the defaults when there is nothing usable', () => {
    for (const nothing of [null, undefined, 'x', []]) {
      expect(restoreSettings(nothing)).toEqual(DEFAULT_SETTINGS);
    }
  });
});
