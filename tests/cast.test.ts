/**
 * Who is who, asked once before a card is translated.
 *
 * As in `tasks.test.ts`, the prompt is what is under test: what of the card goes
 * out, and what is made of the answers models actually give.
 */

import { describe, expect, it } from 'vitest';

import { ChatMessage, Provider, ProviderError, describeCast, translateText } from '../src/ai';
import { CardFields, createEmptyCard } from '../src/card';

function fake(reply: string) {
  const calls: ChatMessage[][] = [];
  const provider: Provider = {
    id: 'openai',
    listModels: async () => [],
    chat: async (messages) => (calls.push(messages), reply),
  };
  return { provider, calls };
}

const card = (fields: Partial<CardFields>): CardFields => ({ ...createEmptyCard().fields, ...fields });
const siblings = card({
  name: 'Tamsin',
  description: 'Tamsin, 30, keeps the tower with her brother Rook, 27.',
  first_mes: 'Rook waves at {{user}}.',
  creator_notes: 'Found on CardHarbour.',
});
const options = { targetLang: '繁體中文' };
const NOTES = 'Tamsin：女，30 歲，Rook 的姐姐。\nRook：男，27 歲，Tamsin 的弟弟。';

describe('describeCast', () => {
  it('reads the whole card at once, but for the creator notes', async () => {
    const { provider, calls } = fake(NOTES);
    expect(await describeCast(provider, siblings, options)).toBe(NOTES);

    expect(calls).toHaveLength(1);
    const sent = calls[0].at(-1)!.content;
    expect(sent).toContain('her brother Rook, 27');
    expect(sent).toContain('Rook waves at {{user}}.');
    expect(sent).not.toContain('CardHarbour');
  });

  it('asks for the names as the card spells them, which the glossary then translates', async () => {
    const { provider, calls } = fake(NOTES);
    await describeCast(provider, siblings, options);
    expect(calls[0][0].content).toContain('名字照原文拼寫');
    expect(calls[0][0].content).toContain('繁體中文');
  });

  it('does not pay for all of a very long card', async () => {
    const { provider, calls } = fake(NOTES);
    await describeCast(provider, card({ description: 'word '.repeat(20_000) }), options);
    expect(calls[0].at(-1)!.content.length).toBeLessThan(25_000);
  });

  it('takes 無 for nothing to say, and asks nothing of an empty card', async () => {
    for (const reply of ['無', '「無」', '無。']) {
      expect(await describeCast(fake(reply).provider, siblings, options)).toBe('');
    }
    const { provider, calls } = fake(NOTES);
    expect(await describeCast(provider, card({ creator_notes: 'Only this.' }), options)).toBe('');
    expect(calls).toHaveLength(0);
  });

  it('takes the wrapper off, and simplified characters unless a Japanese card has them too', async () => {
    const { provider } = fake('```\nTamsin：女，Rook 的亲姐姐。\n```');
    expect(await describeCast(provider, siblings, options)).toBe('Tamsin：女，Rook 的親姐姐。');

    const named = card({ description: '学は彼女の弟。' });
    expect(await describeCast(fake('学：男。').provider, named, options)).toBe('学：男。');
  });

  it('drops what the model says it does not know, and whoever that leaves nothing about', async () => {
    const ask = (reply: string) => describeCast(fake(reply).provider, siblings, options);
    expect(await ask('Tamsin：女，年齡不詳，Rook 的姐姐。\n{{user}}：性別不明，Tamsin 的客人。')).toBe(
      'Tamsin：女，Rook 的姐姐。\n{{user}}：Tamsin 的客人。',
    );
    expect(await ask('Rook：男，27 歲。\n{{user}}：性別：未知，年齡未提及。')).toBe('Rook：男，27 歲。');
    expect(await ask('{{user}}：性別不明的，Tamsin 的客人。')).toBe('{{user}}：Tamsin 的客人。');
    expect(await ask('{{user}}：性別不明。')).toBe('');
    // Known to be unknown is a different thing from the model not knowing.
    const kept = 'Rook：男，以為 Tamsin 生死不明，叫她「姐」。';
    expect(await ask(kept)).toBe(kept);
  });

  it('asks for a sex to be read off the pronouns, and for one line to a person', async () => {
    const { provider, calls } = fake(NOTES);
    await describeCast(provider, siblings, options);
    expect(calls[0][0].content).toContain('he／she');
    expect(calls[0][0].content).toContain('{{char}}（甲）');
  });

  it('does not take a refusal for an answer', async () => {
    const error = await describeCast(fake('抱歉，我無法協助。').provider, siblings, options).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).filtered).toBe(true);
  });
});

describe('what a section is told about the cast', () => {
  const prompt = async (cast?: string) => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Her brother waits.', { ...options, cast });
    return calls[0][0].content;
  };

  it('is what somebody settled, word for word', async () => {
    expect(await prompt(NOTES)).toContain(NOTES);
    expect(await prompt(NOTES)).toContain('【人物關係');
  });

  it('is nothing when there is nothing', async () => {
    expect(await prompt()).not.toContain('【人物關係');
    expect(await prompt('  \n')).not.toContain('【人物關係');
  });
});
