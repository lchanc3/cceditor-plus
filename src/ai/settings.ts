/**
 * Settings — API keys included — live only in this browser. There is no server
 * component and no build-time key, which is what lets the same build be hosted
 * on GitHub Pages without leaking anything.
 */

import { AISettings, DEFAULT_SETTINGS } from './types';

const STORAGE_KEY = 'cceditor.ai-settings.v1';

/** NanoGPT's address, as it was offered under the general option. */
const WAS_NANOGPT = /^https:\/\/(?:api\.)?nano-gpt\.com\/api\/v1\/*$/i;

/** Settings from whatever was saved, by this version or an earlier one. */
export function restoreSettings(saved: unknown): AISettings {
  if (!saved || typeof saved !== 'object') return DEFAULT_SETTINGS;
  const parsed = saved as Partial<AISettings>;
  const settings: AISettings = {
    ...DEFAULT_SETTINGS,
    ...parsed,
    gemini: { ...DEFAULT_SETTINGS.gemini, ...parsed.gemini },
    nanogpt: { ...DEFAULT_SETTINGS.nanogpt, ...parsed.nanogpt },
    openai: { ...DEFAULT_SETTINGS.openai, ...parsed.openai },
  };

  // NanoGPT has an option of its own now. Whoever had it set up under the
  // general one should find their key and model there, not an empty form.
  if (parsed.nanogpt || !WAS_NANOGPT.test(settings.openai.baseUrl.trim())) return settings;
  const { apiKey, model } = settings.openai;
  return {
    ...settings,
    provider: settings.provider === 'openai' ? 'nanogpt' : settings.provider,
    nanogpt: { apiKey, model },
    openai: DEFAULT_SETTINGS.openai,
  };
}

export function loadSettings(): AISettings {
  try {
    return restoreSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AISettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing or a full quota. Losing the preference is survivable.
  }
}
