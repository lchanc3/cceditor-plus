/**
 * NanoGPT: hundreds of models behind one key, spoken to the way OpenAI is.
 *
 * It would work as one more address under the general option, and used to. What
 * earns it a place of its own is that its list says enough about each model to
 * choose by — a name, a price, whether a subscription covers it — and that its
 * key is not then typed over whichever other endpoint's was there before.
 */

import { joinUrl, requestJson } from './http';
import { parseModels } from './models';
import { createOpenAIProvider } from './openai';
import { NanoGptSettings, Provider, ProviderError, ReasoningLevel } from './types';

/**
 * The host its documentation gives for API use. The one the website is on
 * answers the same requests, but cuts off long-running ones sooner.
 */
const BASE_URL = 'https://api.nano-gpt.com/api/v1';

export function createNanoGptProvider(
  settings: NanoGptSettings,
  reasoning: ReasoningLevel = 'auto',
): Provider {
  // Models that can stop thinking are told to with `none`. One that cannot turns
  // the request down, and is asked again without the hint.
  const endpoint = createOpenAIProvider({ ...settings, baseUrl: BASE_URL }, reasoning, 'none');

  return {
    id: 'nanogpt',

    async chat(messages, options) {
      if (settings.apiKey.trim() === '') {
        throw new ProviderError('尚未設定 NanoGPT 的 API Key。請在「API 設定」中填入。');
      }
      return endpoint.chat(messages, options);
    },

    /**
     * Without the key, on purpose. The list is public, and sending one trims it
     * to what that account has chosen to see — so a subscriber looking for a paid
     * model would be told there is no such thing.
     */
    async listModels(signal) {
      return parseModels(
        await requestJson(
          joinUrl(BASE_URL, 'models?detailed=true'),
          { method: 'GET', signal },
          '取得模型清單',
        ),
      );
    },
  };
}
