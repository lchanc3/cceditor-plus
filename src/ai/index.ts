import { createGeminiProvider } from './gemini';
import { createNanoGptProvider } from './nanogpt';
import { createOpenAIProvider } from './openai';
import { AISettings, Provider } from './types';

export * from './types';
export { createGeminiProvider } from './gemini';
export { createNanoGptProvider } from './nanogpt';
export { createOpenAIProvider } from './openai';
export * from './models';
export * from './settings';
export * from './outcome';
export { createRateGate } from './ask';
export type { RateGate } from './ask';
export { cardContext, sectionContext, translateText } from './tasks';
export type { CardContext, SectionContext, TranslateOptions } from './tasks';
export { describeCast } from './cast';
export { decideTranslations, extractTerms, reviewTranslations } from './names';
export type { NameOptions, TermReview } from './names';
export * from './json';

export function createProvider(settings: AISettings): Provider {
  // The reasoning level rides on the provider rather than on each call, so
  // every task gets it without having to remember to pass it — the glossary
  // passes included, which is the point of having one setting for all of them.
  switch (settings.provider) {
    case 'gemini':
      return createGeminiProvider(settings.gemini, settings.reasoning);
    case 'nanogpt':
      return createNanoGptProvider(settings.nanogpt, settings.reasoning);
    case 'openai':
      return createOpenAIProvider(settings.openai, settings.reasoning);
  }
}
