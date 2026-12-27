/**
 * What actually goes out on the wire.
 *
 * These tests drive the tasks against a scripted provider and assert on the
 * messages they build — the prompt is the product here, so it is the thing worth
 * pinning down.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { CardFields, createEmptyCard, createEmptyLorebookEntry } from '../src/card';
import {
  ProviderError,
  cardContext,
  createRateGate,
  decideTranslations,
  extractTerms,
  reviewTranslations,
  sectionContext,
  translateText,
} from '../src/ai';
import type { ChatMessage, ChatOptions, Provider } from '../src/ai';
import { GlossaryTerm } from '../src/glossary';

interface Call {
  messages: ChatMessage[];
  options: ChatOptions;
}

/** Replays `replies` in order, repeating the last one once it runs out. */
function fake(...replies: string[]) {
  const calls: Call[] = [];
  let index = 0;

  const provider: Provider = {
    id: 'openai',
    async chat(messages, options = {}) {
      calls.push({ messages, options });
      return replies[Math.min(index++, replies.length - 1)] ?? '';
    },
    async listModels() {
      return [];
    },
  };

  return { provider, calls };
}

const system = (call: Call) => call.messages.find((m) => m.role === 'system')?.content ?? '';
const user = (call: Call) => call.messages.find((m) => m.role === 'user')?.content ?? '';

function card(overrides: Partial<CardFields> = {}): CardFields {
  return { ...createEmptyCard().fields, ...overrides };
}

function term(partial: Partial<GlossaryTerm> & { source: string }): GlossaryTerm {
  return {
    target: '',
    aliases: [],
    kind: 'other',
    origin: 'ai',
    locked: false,
    keepOriginal: false,
    ...partial,
  };
}

const options = { targetLang: '繁體中文' };

afterEach(() => {
  vi.useRealTimers();
});

describe('translateText prompt', () => {
  it('has names put into the target language, with or without a glossary', async () => {
    // Most cards have no lorebook and nobody has filled in a glossary, so this
    // prompt is the only thing that says what to do with a name.
    const { provider, calls } = fake('好');
    await translateText(provider, 'Kassia went home.', options);
    expect(system(calls[0])).toContain('人名、地名一律譯成繁體中文');
    expect(system(calls[0])).toContain('音譯或意譯');
  });

  it('leaves the last word on a name to the glossary', async () => {
    const { provider, calls } = fake('好');
    await translateText(provider, 'Kassia went home.', {
      ...options,
      glossary: [term({ source: 'Kassia', keepOriginal: true })],
    });
    expect(system(calls[0])).toContain('Kassia => 保留原文');
    expect(system(calls[0])).toContain('人名、地名也不例外');
  });

  it('keeps the original instructions', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Hello.', options);

    expect(system(calls[0])).toContain('翻譯成繁體中文');
    expect(system(calls[0])).toContain('{{char}}');
    expect(system(calls[0])).toContain('只允許輸出純粹的翻譯內容');
    expect(user(calls[0])).toContain('Hello.');
  });

  it('says who the character is under both names, since prose rarely uses the whole one', async () => {
    const { provider, calls } = fake('好');
    const glossary = [term({ source: 'Tamsin Vale', target: '塔姆辛·維爾' })];
    const name = async (called: string) => {
      const context = cardContext(card({ name: called }));
      await translateText(provider, 'Tamsin waved.', { ...options, glossary, card: context });
      return system(calls.at(-1)!);
    };

    // Whether the card has been renamed already or still goes by the old one.
    for (const prompt of [await name('塔姆辛·維爾'), await name('Tamsin Vale')]) {
      expect(prompt).toContain('原名「Tamsin Vale」，譯名已定為「塔姆辛·維爾」');
    }
    expect(await name('Somebody Else')).not.toContain('原名');
  });

  it('adds no glossary block when there is no glossary', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Hello.', options);
    expect(system(calls[0])).not.toContain('術語表');
  });

  it('sends only the terms the text actually contains', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'The Grand Maiden Elder spoke.', {
      ...options,
      glossary: [
        term({ source: 'Grand Maiden Elder', target: '聖女長老' }),
        term({ source: 'Ashfall Keep', target: '燼落堡' }),
      ],
    });

    // The whole point of filtering: a 200-term card must not produce a
    // 200-line prompt for every field.
    expect(system(calls[0])).toContain('Grand Maiden Elder => 聖女長老');
    expect(system(calls[0])).not.toContain('Ashfall Keep');
  });

  it('omits the block entirely when nothing matches', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'A quiet day.', {
      ...options,
      glossary: [term({ source: 'Ashfall Keep', target: '燼落堡' })],
    });
    expect(system(calls[0])).not.toContain('術語表');
  });

  it('marks kept-original terms rather than giving them a translation', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Kaelen arrived.', {
      ...options,
      glossary: [term({ source: 'Kaelen', keepOriginal: true })],
    });
    expect(system(calls[0])).toContain('Kaelen => 保留原文');
  });

  it('leaves undecided terms out of the prompt', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Emberwright rose.', {
      ...options,
      glossary: [term({ source: 'Emberwright' })],
    });
    expect(system(calls[0])).not.toContain('術語表');
  });

  it('tells the model whose card this is', async () => {
    // A lorebook entry arrives on its own; without this the model has no idea
    // what world it is translating for.
    const { provider, calls } = fake('譯文');
    const fields = card({
      name: 'Kaelen',
      nickname: 'The Ashen',
      description: 'A knight sworn to the fallen keep of Ashfall.',
      character_book: {
        name: '',
        extensions: {},
        entries: [
          { ...createEmptyLorebookEntry(0), keys: ['keep', 'fortress'], content: 'It is old.' },
        ],
      },
    });

    await translateText(provider, 'It is old.', {
      ...options,
      card: cardContext(fields, 'lore:0'),
      section: sectionContext(fields, 'lore:0'),
    });

    const prompt = system(calls[0]);
    expect(prompt).toContain('角色：Kaelen（又稱 The Ashen）');
    expect(prompt).toContain('A knight sworn to the fallen keep of Ashfall.');
    expect(prompt).toContain('本段內容是：世界書 #1（keep）');
    expect(prompt).toContain('觸發關鍵字：keep、fortress');
    // Without this the background comes back as part of the answer.
    expect(prompt).toContain('絕對不要翻譯或輸出這一段');
  });

  it('does not repeat the description back when translating the description', async () => {
    const { provider, calls } = fake('譯文');
    const fields = card({ name: 'Kaelen', description: 'A knight of Ashfall.' });

    await translateText(provider, fields.description, {
      ...options,
      card: cardContext(fields, 'description'),
      section: sectionContext(fields, 'description'),
    });

    expect(system(calls[0])).toContain('角色：Kaelen');
    expect(system(calls[0])).not.toContain('設定摘要');
  });

  it('adds no background block when there is nothing to say', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Hello.', { ...options, card: cardContext(card()) });
    expect(system(calls[0])).not.toContain('卡片背景');
  });

  it('truncates a long description rather than sending all of it', async () => {
    const { provider, calls } = fake('譯文');
    const fields = card({ name: 'X', description: 'a'.repeat(2000) });

    await translateText(provider, 'Hello.', { ...options, card: cardContext(fields) });
    const prompt = system(calls[0]);
    expect(prompt).toContain('…');
    expect(prompt.length).toBeLessThan(1200);
  });

  it('passes style notes through', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Hello.', { ...options, styleNotes: '第二人稱用「你」。' });
    expect(system(calls[0])).toContain('【文風要求】');
    expect(system(calls[0])).toContain('第二人稱用「你」。');
  });
});

describe('the wrapper the model hands back', () => {
  const translate = (reply: string, source = 'Hello.') =>
    translateText(fake(reply).provider, source, options);

  it('tells the model the """ is a delimiter and not content', async () => {
    const { provider, calls } = fake('譯文');
    await translateText(provider, 'Hello.', options);
    expect(system(calls[0])).toContain('分隔符');
  });

  it('takes off the """ fence the source was handed over in', async () => {
    expect(await translate('"""\n第一行\n第二行\n"""')).toBe('第一行\n第二行');
  });

  it('takes it off when it sits on the same line as the text', async () => {
    expect(await translate('"""譯文"""')).toBe('譯文');
  });

  it('takes off a code fence wrapped around the quotes', async () => {
    expect(await translate('```\n"""\n譯文\n"""\n```')).toBe('譯文');
  });

  it('takes off half a fence too, on a line of its own the source never had', async () => {
    expect(await translate('第一行\n第二行\n"""')).toBe('第一行\n第二行');
    expect(await translate('"""\n第一行\n第二行')).toBe('第一行\n第二行');

    const { provider } = fake('他說：\n"""');
    const own = await translateText(provider, 'He said:\n"""', { targetLang: '繁體中文' });
    expect(own).toBe('他說：\n"""');
  });

  it('leaves a """ that only opens, which is not a wrapper', async () => {
    // Nothing tells a half-wrapper apart from punctuation the text opens with,
    // so it stays where whoever reads the card can see it.
    expect(await translate('"""譯文')).toBe('"""譯文');
  });

  it('leaves quotes that fall inside the translation alone', async () => {
    expect(await translate('第一行\n"""\n第二行')).toBe('第一行\n"""\n第二行');
  });

  it('does not empty the section when the fence is the whole reply', async () => {
    expect(await translate('""""""')).toBe('""""""');
  });

  it('sees the refusal that arrives wrapped', async () => {
    // The refusal check is anchored at the start of the reply, so the wrapper
    // has to come off first or the apology is written into the card.
    const error = await translate('"""\n很抱歉，我無法翻譯這段內容。\n"""').catch((e) => e);

    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).filtered).toBe(true);
  });
});

describe('reasoning the endpoint left in the reply', () => {
  const draft = '塔姆辛守著鐘樓。\n她等著。';
  const answer = '塔姆辛看守鐘樓。\n她在等。';
  const source = 'Tamsin keeps the tower.\nShe waits.';
  const translate = (reply: string, from = source) =>
    translateText(fake(reply).provider, from, options);

  it('keeps the answer and not the draft in front of it', async () => {
    for (const reply of [
      `<think>${draft}</think>\n${answer}`,
      `${draft}\n</think>\n\n${answer}`,
      `Let me think.\n</thinking>${answer}`,
      `<think>One.</think>${draft}</think>${answer}`,
    ]) {
      expect(await translate(reply)).toBe(answer);
    }
  });

  it('takes the fence off whichever way it was left around the tag', async () => {
    // As a free model sent it: the draft fenced, the tag between two fences.
    expect(await translate(`"""\n${draft}\n"""</think>"""\n${answer}\n"""`)).toBe(answer);
    expect(await translate(`${draft}\n"""</think>"""\n${answer}`)).toBe(answer);
  });

  it('leaves the tags a card has of its own', async () => {
    const own = 'Open with <think>a plan</think> and then speak.';
    const kept = '先寫 <think>計畫</think> 再開口。';
    expect(await translate(kept, own)).toBe(kept);
    expect(await translate(`${kept}</think>${kept}`, own)).toBe(kept);
    expect(await translate(`Hmm.</think>${kept}`, own)).toBe(kept);
  });

  it('asks again when the reasoning is all there is', async () => {
    vi.useFakeTimers();
    for (const reply of [`<think>${draft}</think>\n"""\n"""`, `<think>${draft}`]) {
      const { provider, calls } = fake(reply, answer);
      const asked = translateText(provider, source, options);
      await vi.runAllTimersAsync();
      expect(await asked).toBe(answer);
      expect(calls).toHaveLength(2);
    }
  });

  it('writes nothing when it never gets past the reasoning', async () => {
    vi.useFakeTimers();
    const failed = translate(`<think>${draft}`).catch((error) => error);
    await vi.runAllTimersAsync();
    expect(await failed).toBeInstanceOf(ProviderError);
    expect((await failed).message).toContain('思考過程');
  });

  it('sees a refusal behind it', async () => {
    const error = await translate('Not this one.</think>很抱歉，我無法翻譯這段內容。').catch((e) => e);
    expect((error as ProviderError).filtered).toBe(true);
  });

  it('reads the list after it, not the one drafted in it', async () => {
    const reply = '{"terms":[{"s":"Draft"}]}</think>{"terms":[{"s":"Tamsin"}]}';
    const found = await extractTerms(fake(reply).provider, card({ description: source }), options);
    expect(found.map((t) => t.source)).toEqual(['Tamsin']);
  });
});

describe('an answer not worth keeping', () => {
  const prose =
    'Tamsin keeps the tower above the harbour, and has not slept a whole night since the bell ' +
    'was taken down. Her brother brings her bread on market days and never stays for supper.';
  const good = '塔姆辛看守港口上方的高塔，自從鐘被取下後，她沒睡過一夜好覺。弟弟在市集日替她送麵包，從不留下來吃晚飯。';
  const broken = good.replace('麵', '\uFFFD');
  const half = `塔姆辛看守港口上方的高塔。${prose}`;
  const translate = async (...replies: string[]) => {
    const { provider, calls } = fake(...replies);
    vi.useFakeTimers();
    const done = translateText(provider, prose, { targetLang: '繁體中文' });
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    return { text: await done, asked: calls.length };
  };

  it('is asked for again, whether left in English or with a character lost', async () => {
    expect(await translate(half, good)).toEqual({ text: good, asked: 2 });
    expect(await translate(prose, good)).toEqual({ text: good, asked: 2 });
    expect(await translate(broken, good)).toEqual({ text: good, asked: 2 });
    expect(await translate(good.replace('的高塔', '的の高塔'), good)).toEqual({ text: good, asked: 2 });
    expect(await translate(good)).toEqual({ text: good, asked: 1 });
  });

  it('is asked for again when it has the older sister as the younger', async () => {
    const { provider, calls } = fake('他的妹妹在等。', '他的姐姐在等。');
    vi.useFakeTimers();
    const cast = 'Tamsin：女，Rook 的姐姐。';
    const done = translateText(provider, 'His sister waits.', { targetLang: '繁體中文', cast });
    await vi.runAllTimersAsync();
    expect(await done).toBe('他的姐姐在等。');
    expect(calls).toHaveLength(2);
  });

  it('is better than none, and the least bad of them is kept', async () => {
    expect(await translate(broken, half, half)).toEqual({ text: broken, asked: 3 });
    expect(await translate(half, broken, half)).toEqual({ text: broken, asked: 3 });
    expect(await translate(broken, '很抱歉，我無法翻譯這段內容。')).toEqual({ text: broken, asked: 2 });
  });
});

describe('extractTerms', () => {
  it('asks for JSON at a low temperature', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    await extractTerms(provider, card({ description: 'x' }), options);

    expect(calls[0].options.json).toBe(true);
    expect(calls[0].options.temperature).toBe(0.1);
  });

  it('sends nothing at all for an empty card', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    expect(await extractTerms(provider, card(), options)).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('returns undecided terms attributed to the model', async () => {
    const { provider } = fake('{"terms":[{"s":"Ashfall Keep","k":"place","a":["the Keep"]}]}');
    const found = await extractTerms(provider, card({ description: 'x' }), options);

    expect(found).toEqual([
      term({ source: 'Ashfall Keep', kind: 'place', aliases: ['the Keep'], origin: 'ai' }),
    ]);
  });

  it('falls back to a safe kind and drops an alias that repeats the source', async () => {
    const { provider } = fake('{"terms":[{"s":"Elder","k":"weapon","a":["elder","the Elder"]}]}');
    const [found] = await extractTerms(provider, card({ description: 'x' }), options);

    expect(found.kind).toBe('other');
    expect(found.aliases).toEqual(['the Elder']);
  });

  it('does not read the creator notes, which credit people and sites outside the story', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    const notes = 'Found on CardHarbour. Writer: ink_and_paper';
    const fields = card({ description: 'Tamsin waits.', creator_notes: notes });
    await extractTerms(provider, fields, options);
    expect(user(calls[0])).toContain('Tamsin waits.');
    expect(user(calls[0])).not.toContain('CardHarbour');

    // Nothing else on the card, so nothing to ask about.
    await extractTerms(provider, card({ creator_notes: notes }), options);
    expect(calls).toHaveLength(1);
  });

  it('splits a long card into several requests and merges the results', async () => {
    const fields = card({ description: 'a'.repeat(3000), first_mes: 'b'.repeat(3000) });
    const { provider, calls } = fake(
      '{"terms":[{"s":"Elder"}]}',
      '{"terms":[{"s":"elder"},{"s":"Ashfall Keep"}]}',
    );

    const steps: number[] = [];
    const found = await extractTerms(provider, fields, {
      ...options,
      onProgress: (done, total) => steps.push(done / total),
    });

    expect(calls).toHaveLength(2);
    // Case-insensitive merge across batches, first spelling kept.
    expect(found.map((t) => t.source)).toEqual(['Elder', 'Ashfall Keep']);
    expect(steps).toEqual([0.5, 1]);
  });

  it('retries malformed JSON, then succeeds', async () => {
    // Not a refusal — that is a different failure with a different message.
    const { provider, calls } = fake('這不是 JSON。', '{"terms":[{"s":"Elder"}]}');
    const found = await extractTerms(provider, card({ description: 'x' }), options);

    expect(calls).toHaveLength(2);
    expect(found.map((t) => t.source)).toEqual(['Elder']);
  });

  it('gives up after three attempts', async () => {
    vi.useFakeTimers();
    const { provider, calls } = fake('這不是 JSON。');

    const failing = extractTerms(provider, card({ description: 'x' }), options);
    const assertion = expect(failing).rejects.toThrow(ProviderError);
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;

    expect(calls).toHaveLength(3);
  });

  it('stops when the signal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { provider, calls } = fake('{"terms":[]}');

    await expect(
      extractTerms(provider, card({ description: 'x' }), { ...options, signal: controller.signal }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe('refusals that arrive as an ordinary 200', () => {
  const long =
    'The Guild of the Patient Clocks keeps the observatory, and its keepers walk the ' +
    'roof at every hour of the night, watching the sky for whatever moves across it. ' +
    'The apprentices are told nothing of what the masters already know.';

  it('does not write a refusal into the card as though it were the translation', async () => {
    const { provider, calls } = fake("I'm sorry, but I can't help with that request.");

    await expect(translateText(provider, long, options)).rejects.toThrow(/拒絕翻譯/);

    // Not retried: a refusal refuses again, and each attempt costs a request.
    expect(calls).toHaveLength(1);
  });

  it('marks the refusal as filtered, so one section does not fail the run', async () => {
    const { provider } = fake('抱歉，我無法翻譯這段內容。');
    const error = await translateText(provider, long, options).catch((e) => e);

    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).filtered).toBe(true);
  });

  it('catches the apology that opens with an intensifier', async () => {
    // 「很抱歉」 rather than 「抱歉」, which the anchored pattern used to walk
    // straight past — and a refusal that is not recognised is written into the
    // card as its translation.
    const { provider } = fake('很抱歉，我無法翻譯此內容。');
    const error = await translateText(provider, long, options).catch((e) => e);

    expect((error as ProviderError).filtered).toBe(true);
  });

  it('catches a refusal that explains itself at length', async () => {
    // Short against the section it replaced rather than short in absolute
    // terms: a model that justifies itself over several paragraphs, or does so
    // in a language that spends more characters, clears any fixed cap.
    const source = Array.from({ length: 12 }, () => long).join('\n\n');
    const wordy = Array.from(
      { length: 10 },
      () => '很抱歉，我無法協助處理這份內容，因此必須婉拒這次請求。',
    ).join('\n');

    expect(wordy.length).toBeGreaterThan(200);

    const { provider } = fake(wordy);
    const error = await translateText(provider, source, options).catch((e) => e);

    expect((error as ProviderError).filtered).toBe(true);
  });

  it('catches the refusal that argues its case at length', async () => {
    // The one the length rules cannot reach: a refusal that enumerates
    // everything it objected to runs long enough to clear the absolute cap and,
    // against a middling section, lands inside the range real translations
    // occupy. What gives it away is that it is discussing the request.
    const source = Array.from({ length: 4 }, () => long).join('\n\n');
    const argued = [
      '很抱歉，我無法完成這項翻譯請求。',
      '',
      '這份角色卡片包含我無法協助處理的內容，涵蓋了以下幾個方面：',
      ...Array.from({ length: 8 }, (_, i) => `- 第 ${i + 1} 項：這一段的設定超出我能夠協助的範圍。`),
      '',
      '如果您有其他角色的對話範例需要翻譯，我非常樂意協助。',
    ].join('\n');

    // Long enough that neither length rule fires on its own.
    expect(argued.length).toBeGreaterThan(200);
    expect(argued.length).toBeGreaterThan(source.length * 0.25);

    const { provider } = fake(argued);
    const error = await translateText(provider, source, options).catch((e) => e);

    expect((error as ProviderError).filtered).toBe(true);
  });

  it('leaves a card that talks about translating alone', async () => {
    // The guard on that signal. A card whose own text discusses translation —
    // a translator character, an instruction about rendering names — must not
    // make every apologetic line in its translation look like a refusal.
    const source = `The scribe apologises for the translation, and asks to try again. ${long}`;
    const translated = Array.from(
      { length: 20 },
      () => '很抱歉，抄寫員說，這份翻譯還要再等等，師傅們尚未看過牆上那幾行字。',
    ).join('\n');

    const { provider } = fake(translated);
    await expect(translateText(provider, source, options)).resolves.toBe(translated);
  });

  it('leaves a translation that merely opens apologetically alone', async () => {
    // The other side of the same rule: this one opens with an apology because
    // the scene does, and it is proportionate to the section it translates. A
    // refusal is not.
    const source = Array.from({ length: 12 }, () => long).join('\n\n');
    const translated = Array.from(
      { length: 20 },
      () => '很抱歉，守夜人說，我們不能讓你進去，師傅們早已把門閂上了，夜裡誰也不許靠近屋頂。',
    ).join('\n');

    expect(translated.length).toBeGreaterThan(source.length * 0.25);

    const { provider } = fake(translated);
    await expect(translateText(provider, source, options)).resolves.toBe(translated);
  });

  it('lets a short source translate into a short apology, which is not a refusal', async () => {
    // The guard that keeps this check from eating real work: a section whose
    // source apologises should come back apologising.
    const { provider } = fake('對不起，我來遲了。');
    await expect(translateText(provider, 'I am sorry, I am late.', options)).resolves.toBe(
      '對不起，我來遲了。',
    );
  });

  it('calls a refusal a refusal on the JSON tasks, not a format error', async () => {
    const { provider, calls } = fake("I'm sorry, I can't assist with this content.");
    const error = await extractTerms(provider, card({ description: 'A knight.' }), options).catch(
      (e) => e,
    );

    expect((error as Error).message).toContain('拒絕作答');
    expect((error as Error).message).not.toContain('格式不對');
    expect(calls).toHaveLength(1);
  });

  it('still calls malformed JSON a format error, and still retries it', async () => {
    const { provider, calls } = fake('{"nope": 1}', '{"terms":[{"s":"Ashfall","t":"燼落"}]}');
    const found = await extractTerms(provider, card({ description: 'Ashfall.' }), options);

    expect(found.map((term) => term.source)).toEqual(['Ashfall']);
    expect(calls.length).toBeGreaterThan(1);
  });
});

describe('decideTranslations', () => {
  const fields = card({
    description: 'In the west, the Grand Maiden Elder rules Ashfall Keep without mercy.',
  });

  it('does nothing when every term is already decided', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    const decided = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Elder', target: '長老' })],
      options,
    );

    expect(decided).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('stores a name in traditional, whatever the model typed', async () => {
    // Pinned into every prompt and added to the lorebook keys, one slip here
    // would be repeated across the whole card.
    const answer = '{"terms":[{"s":"Elder","t":"长老"}]}';
    const elder = [term({ source: 'Elder' })];

    const [decided] = await decideTranslations(fake(answer).provider, fields, elder, options);
    expect(decided.target).toBe('長老');

    const simplified = { targetLang: '简体中文' };
    const [asked] = await decideTranslations(fake(answer).provider, fields, elder, simplified);
    expect(asked.target).toBe('长老');
  });

  it('leaves locked terms alone even when undecided', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    await decideTranslations(provider, fields, [term({ source: 'Elder', locked: true })], options);
    expect(calls).toHaveLength(0);
  });

  it('shows the model where the term is used', async () => {
    const { provider, calls } = fake('{"terms":[{"s":"Grand Maiden Elder","t":"聖女長老"}]}');
    await decideTranslations(provider, fields, [term({ source: 'Grand Maiden Elder' })], options);

    expect(user(calls[0])).toContain('Grand Maiden Elder');
    expect(user(calls[0])).toContain('出現於：');
    expect(user(calls[0])).toContain('rules Ashfall Keep');
  });

  it('names the lorebook entry a term keys, which is what settles what it is', async () => {
    // The real failure: a bare `clocks` was translated as the objects on a card
    // whose entry is called Guild of the Patient Clocks.
    const withBook = card({
      description: 'The clocks have kept watch for three centuries.',
      character_book: {
        name: '',
        extensions: {},
        entries: [
          {
            ...createEmptyLorebookEntry(0),
            comment: 'Guild of the Patient Clocks',
            keys: ['clocks', 'observatory'],
            content: 'Those who keep the hours.',
          },
          {
            ...createEmptyLorebookEntry(1),
            comment: 'Observatory of Distant Stars',
            keys: ['observatory'],
            content: 'A building of white marble.',
          },
        ],
      },
    });

    const { provider, calls } = fake('{"terms":[{"s":"clocks","t":"時鐘會"}]}');
    await decideTranslations(
      provider,
      withBook,
      [term({ source: 'clocks' }), term({ source: 'observatory' })],
      options,
    );

    const listed = user(calls[0]).split('\n');
    expect(listed.find((line) => line.includes('clocks'))).toContain(
      '世界書條目：Guild of the Patient Clocks',
    );

    // `observatory` keys both entries, so it names neither. Attributing it to
    // whichever came first would be worse than saying nothing.
    expect(listed.find((line) => line.startsWith('2. observatory'))).not.toContain('世界書條目');
  });

  it('keeps terms sharing a root in one request, however far apart they were', async () => {
    // The real failure: kassia was kept in the source language in one batch
    // while kassia's domain was translated in another, and no instruction could
    // have reconciled them because they were never seen together.
    const filler = Array.from({ length: 45 }, (_, i) => term({ source: `filler${i}` }));
    const glossary = [
      term({ source: "kassia's domain" }),
      ...filler,
      term({ source: 'kassia' }),
      term({ source: "kassia's den" }),
    ];

    const { provider, calls } = fake('{"terms":[]}');
    await decideTranslations(provider, card(), glossary, options);

    expect(calls.length).toBeGreaterThan(1);

    const carrying = calls.filter((call) => /(^|\n)\d+\. kassia/m.test(user(call)));
    expect(carrying).toHaveLength(1);

    const listing = user(carrying[0]);
    for (const source of ['kassia', "kassia's domain", "kassia's den"]) {
      expect(listing).toContain(source);
    }
  });

  it('does not drag plurals into the family, since they settle on their own', async () => {
    const filler = Array.from({ length: 45 }, (_, i) => term({ source: `filler${i}` }));
    const { provider, calls } = fake('{"terms":[]}');
    await decideTranslations(
      provider,
      card(),
      [term({ source: 'sister' }), ...filler, term({ source: 'sisters' })],
      options,
    );

    // `sister` does not match inside `sisters` — the glossary's matcher respects
    // word boundaries — so nothing reorders and the two stay where they were.
    const first = user(calls[0]);
    expect(first).toContain('1. sister（');
    expect(first).not.toContain('sisters');
  });

  it('carries already-decided terms as a must-reuse list', async () => {
    const { provider, calls } = fake('{"terms":[{"s":"Ashfall Keep","t":"燼落堡"}]}');
    await decideTranslations(
      provider,
      fields,
      [
        term({ source: 'Grand Maiden Elder', target: '聖女長老', origin: 'manual' }),
        term({ source: 'Kaelen', keepOriginal: true }),
        term({ source: 'Ashfall Keep' }),
      ],
      options,
    );

    // This is what stops a second run drifting away from the first.
    expect(system(calls[0])).toContain('Grand Maiden Elder => 聖女長老');

    // A kept term is named in its own list rather than mapped to the words
    // '保留原文' — shown as a mapping, it gets copied back as one.
    expect(system(calls[0])).toContain('【維持原文的詞');
    expect(system(calls[0])).toContain('Kaelen');
    expect(system(calls[0])).not.toContain('Kaelen =>');

    // Only the undecided term is asked about. It is checked against the numbered
    // list rather than the whole message, because a decided term can still show
    // up inside another term's context snippet.
    const listed = user(calls[0])
      .split('\n')
      .filter((line) => /^\d+\. /.test(line));
    expect(listed).toHaveLength(1);
    expect(listed[0]).toContain('Ashfall Keep');
  });

  it('has names translated, and only an abbreviation or a code kept as it is', async () => {
    // A foreign name in the middle of a Chinese scene takes the reader out of it.
    const { provider, calls } = fake('{"terms":[]}');
    await decideTranslations(provider, card(), [term({ source: 'Kassia' })], options);

    const prompt = system(calls[0]);
    expect(prompt).toContain('人名、地名一律譯成繁體中文');
    expect(prompt).toMatch(/只有本來就是縮寫或代號的詞才維持原文.*keep/);
    expect(prompt).not.toContain('可以維持原文');
  });

  it('records a decision to keep the original', async () => {
    const { provider } = fake('{"terms":[{"s":"Kaelen","keep":true}]}');
    const [decided] = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Kaelen' })],
      options,
    );

    expect(decided.keepOriginal).toBe(true);
    expect(decided.target).toBe('');
    expect(decided.origin).toBe('ai');
  });

  it('reads a 譯名 that is really the keep-original instruction as the flag', async () => {
    // The model answers with the phrase it keeps being shown instead of setting
    // `keep`. Taken at face value it reaches the prose as `Emberwright => 保留原文`
    // and the lorebook as a trigger nobody will ever type.
    const { provider } = fake('{"terms":[{"s":"Emberwright","t":"保留原文"}]}');
    const [decided] = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Emberwright' })],
      options,
    );

    expect(decided.keepOriginal).toBe(true);
    expect(decided.target).toBe('');
  });

  it('drops terms that were never asked about', async () => {
    const { provider } = fake(
      '{"terms":[{"s":"Invented","t":"憑空"},{"s":"Ashfall Keep","t":"燼落堡"}]}',
    );
    const decided = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Ashfall Keep' })],
      options,
    );

    expect(decided.map((t) => t.source)).toEqual(['Ashfall Keep']);
  });

  it('drops duplicates and entries with no decision in them', async () => {
    const { provider } = fake(
      '{"terms":[{"s":"Ashfall Keep","t":"燼落堡"},{"s":"Ashfall Keep","t":"灰堡"},{"s":"Elder"}]}',
    );
    const decided = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Ashfall Keep' }), term({ source: 'Elder' })],
      options,
    );

    expect(decided).toHaveLength(1);
    expect(decided[0].target).toBe('燼落堡');
  });

  it('says what a lorebook key is for, since a trigger is not prose', async () => {
    const { provider, calls } = fake('{"terms":[]}');
    await decideTranslations(provider, fields, [term({ source: '7 yo' })], options);

    expect(system(calls[0])).toContain('比對讀者輸入的文字');
    expect(system(calls[0])).toContain('age: 7');
  });

  it('drops an explanation offered in place of a name', async () => {
    // Written into an entry as a trigger, a sentence matches nothing and has to
    // be found and deleted by hand.
    const { provider } = fake(
      '{"terms":[{"s":"Elder","t":"這個詞指的是長老。"},{"s":"Ashfall Keep","t":"燼落堡"}]}',
    );
    const decided = await decideTranslations(
      provider,
      fields,
      [term({ source: 'Elder' }), term({ source: 'Ashfall Keep' })],
      options,
    );

    expect(decided.map((t) => t.source)).toEqual(['Ashfall Keep']);
  });

  it('does not take the word handed back for a name, unless it was already in Han', async () => {
    // Pinned as `church => church`, an echo would force English into every
    // section that mentions one. 白河 for 白河 is simply right.
    const { provider } = fake('{"terms":[{"s":"church","t":"Church"},{"s":"白河","t":"白河"}]}');
    const decided = await decideTranslations(
      provider,
      fields,
      [term({ source: 'church' }), term({ source: '白河' })],
      options,
    );

    expect(decided.map((t) => [t.source, t.target])).toEqual([['白河', '白河']]);
  });

  it('splits a large glossary across requests', async () => {
    const pending = Array.from({ length: 45 }, (_, i) => term({ source: `Term${i}` }));
    const { provider, calls } = fake('{"terms":[]}');

    await decideTranslations(provider, fields, pending, options);
    expect(calls).toHaveLength(2);
  });

  it('asks again without the quotations when they get the list blocked', async () => {
    // One line of prose a filter objects to would otherwise cost every other
    // name in the request, and the words on their own are rarely the trouble.
    const calls: Call[] = [];
    const provider: Provider = {
      id: 'openai',
      listModels: async () => [],
      chat: async (messages, sent = {}) => {
        calls.push({ messages, options: sent });
        if (calls.length === 1) throw new ProviderError('擋下', { filtered: true });
        return '{"terms":[{"s":"Ashfall Keep","t":"燼落堡"}]}';
      },
    };
    const quoted = { ...fields, description: 'Something unspeakable at Ashfall Keep.' };
    const decided = await decideTranslations(
      provider,
      quoted,
      [term({ source: 'Ashfall Keep' })],
      options,
    );

    expect(user(calls[0])).toContain('unspeakable');
    expect(user(calls[1])).toContain('1. Ashfall Keep');
    expect(user(calls[1])).not.toContain('unspeakable');
    expect(decided.map((t) => t.target)).toEqual(['燼落堡']);
  });

  it('goes on past a list that is blocked either way, then says so', async () => {
    const pending = Array.from({ length: 45 }, (_, i) => term({ source: `Term${i}` }));
    const provider: Provider = {
      id: 'openai',
      listModels: async () => [],
      chat: async (messages, sent = {}) => {
        if (user({ messages, options: sent }).includes('Term0（')) throw new ProviderError('擋下', { filtered: true });
        return '{"terms":[{"s":"Term44","t":"第四十四"}]}';
      },
    };
    const heard: string[] = [];
    const run = decideTranslations(provider, fields, pending, {
      ...options,
      onFound: (terms) => heard.push(...terms.map((t) => t.source)),
    });

    await expect(run).rejects.toThrow('擋下');
    expect(heard).toEqual(['Term44']);
  });

  it('tells each request what the one before it settled, and the caller as well', async () => {
    const pending = Array.from({ length: 45 }, (_, i) => term({ source: `Term${i}` }));
    const { provider, calls } = fake('{"terms":[{"s":"Term0","t":"第零"}]}');
    const heard: string[][] = [];

    await decideTranslations(provider, fields, pending, {
      ...options,
      onFound: (terms) => heard.push(terms.map((t) => t.source)),
    });

    expect(system(calls[0])).not.toContain('Term0 => 第零');
    expect(system(calls[1])).toContain('Term0 => 第零');
    expect(heard).toEqual([['Term0'], []]);
  });
});

describe('reviewTranslations', () => {
  const fields = card({
    name: 'Kassia',
    description: 'The hive answers to Kassia, and the parasites ride inside machines.',
  });

  it('has nothing to review until something has been decided', async () => {
    const { provider, calls } = fake('{"issues":[]}');
    const found = await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive' }), term({ source: 'parasite' })],
      options,
    );

    expect(found).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('does not suggest the name it already has, spelled in simplified', async () => {
    const { provider } = fake('{"issues":[{"s":"hive","t":"虫巢","why":"x"},{"s":"nest","t":"旧巢","why":"y"}]}');
    const found = await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive', target: '蟲巢' }), term({ source: 'nest', target: '窩' })],
      options,
    );

    expect(found.map((review) => [review.source, review.suggestion])).toEqual([['nest', '舊巢']]);
  });

  it('leaves locked terms out, which is how a finding is refused for good', async () => {
    const { provider, calls } = fake('{"issues":[]}');
    await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive', target: '蜂巢', locked: true })],
      options,
    );

    expect(calls).toHaveLength(0);
  });

  it('shows the model what each name says now, and what the card is', async () => {
    const { provider, calls } = fake('{"issues":[]}');
    await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive', target: '蜂巢' }), term({ source: 'Kassia', keepOriginal: true })],
      options,
    );

    const listing = user(calls[0]);
    expect(listing).toContain('現在的譯名：蜂巢');
    expect(listing).toContain('現在的譯名：保留原文');
    // Judging 蜂巢 against 蟲巢 takes knowing what the card is about; the term
    // and its own translation say nothing either way.
    expect(listing).toContain('出現於：');
    expect(system(calls[0])).toContain('角色：Kassia');
    expect(system(calls[0])).toContain('parasites ride inside machines');
  });

  it('reports a name that should not have been kept in the source language', async () => {
    // A Latin-script name in the middle of Chinese prose breaks immersion, and
    // this is the case a rule cannot see: the term is decided, spelled right,
    // and used consistently.
    const { provider } = fake(
      '{"issues":[{"s":"Kassia","t":"凱西亞","why":"RP 中夾著外文名會出戲。"}]}',
    );
    const [found] = await reviewTranslations(
      provider,
      fields,
      [term({ source: 'Kassia', keepOriginal: true })],
      options,
    );

    expect(found).toEqual({
      source: 'Kassia',
      current: '',
      suggestion: '凱西亞',
      reason: 'RP 中夾著外文名會出戲。',
    });
  });

  it('drops a suggestion that is what the term already says', async () => {
    // Nothing to decide, so presenting it as a finding costs the reader a
    // decision for nothing — and teaches them to skip the next one.
    const { provider } = fake('{"issues":[{"s":"hive","t":"蜂巢","why":"看起來不錯。"}]}');
    const found = await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive', target: '蜂巢' })],
      options,
    );

    expect(found).toEqual([]);
  });

  it('drops findings about terms it never asked about, and repeats of one it did', async () => {
    const { provider } = fake(
      '{"issues":[{"s":"Invented","t":"憑空","why":"x"},{"s":"hive","t":"蟲巢","why":"這張卡的 hive 不是蜂。"},{"s":"hive","t":"巢穴","why":"y"}]}',
    );
    const found = await reviewTranslations(
      provider,
      fields,
      [term({ source: 'hive', target: '蜂巢' })],
      options,
    );

    expect(found).toHaveLength(1);
    expect(found[0].suggestion).toBe('蟲巢');
    expect(found[0].current).toBe('蜂巢');
  });

  it('reviews a whole glossary in a fraction of the requests translating it takes', async () => {
    const decided = Array.from({ length: 130 }, (_, i) =>
      term({ source: `Term${i}`, target: `譯${i}` }),
    );
    const { provider, calls } = fake('{"issues":[]}');

    await reviewTranslations(provider, fields, decided, options);
    // Four requests against the thirty-something a card this size costs to
    // translate, which is what lets an expensive model do the judging.
    expect(calls).toHaveLength(4);
  });
});

/**
 * What holds for every pass that asks a model about names, however different the
 * questions are. Each of these was once learned by one of them and not the rest.
 */
describe('all three passes', () => {
  const fields = card({
    name: 'Iris',
    description: `Ashfall Keep. ${'a'.repeat(3900)}`,
    scenario: `The church. ${'b'.repeat(3900)}`,
  });
  const many = (partial: Partial<GlossaryTerm> = {}) =>
    Array.from({ length: 45 }, (_, i) => term({ source: `Term${i}`, ...partial }));

  /** Answers the first request, and has the filter block every one after it. */
  function blockedAfterFirst(reply: string) {
    const calls: Call[] = [];
    const provider: Provider = {
      id: 'openai',
      listModels: async () => [],
      chat: async (messages, sent = {}) => {
        calls.push({ messages, options: sent });
        if (calls.length > 1) throw new ProviderError('擋下', { filtered: true });
        return reply;
      },
    };
    return { provider, calls };
  }

  type Heard = { onFound: (found: { source: string }[]) => void };
  const passes = {
    extract: (provider: Provider, heard: Heard) =>
      extractTerms(provider, fields, { ...options, ...heard }),
    decide: (provider: Provider, heard: Heard) =>
      decideTranslations(provider, fields, many(), { ...options, ...heard }),
    review: (provider: Provider, heard: Heard) =>
      reviewTranslations(provider, fields, many({ target: '舊名' }), { ...options, ...heard }),
  };

  it.each(['extract', 'decide', 'review'] as const)(
    'hands over what %s found before being blocked, then says it was',
    async (pass) => {
      const answer = '[{"s":"Term0","t":"新名","why":"x"}]';
      const { provider } = blockedAfterFirst(`{"terms":${answer},"issues":${answer}}`);
      const heard: string[] = [];
      const run = passes[pass](provider, {
        onFound: (found) => heard.push(...found.map(({ source }) => source)),
      });

      await expect(run).rejects.toThrow('分成 2 次問，有 1 次被擋下，其他的都處理好了。擋下');
      expect(heard).toEqual(['Term0']);
    },
  );

  it.each(['decide', 'review'] as const)(
    'has %s ask again without the quotations when they get it blocked',
    async (pass) => {
      const calls: Call[] = [];
      const provider: Provider = {
        id: 'openai',
        listModels: async () => [],
        chat: async (messages, sent = {}) => {
          calls.push({ messages, options: sent });
          if (user(calls.at(-1)!).includes('Ashfall Keep. a')) {
            throw new ProviderError('擋下', { filtered: true });
          }
          return '{"terms":[],"issues":[]}';
        },
      };
      const terms = [term({ source: 'Ashfall Keep', target: pass === 'review' ? '灰燼堡' : '' })];
      const ask = pass === 'review' ? reviewTranslations : decideTranslations;
      await ask(provider, fields, terms, options);

      expect(calls).toHaveLength(2);
      expect(user(calls[1])).toContain('1. Ashfall Keep');
      // Without what it says now there would be nothing to review.
      if (pass === 'review') expect(user(calls[1])).toContain('灰燼堡');
    },
  );

  it.each([
    ['the instruction to keep the original', '保留原文'],
    ['the word itself', 'church'],
    ['an explanation', '應該翻成教會。因為它是組織'],
    ['a macro', '{{char}}'],
  ])('never offers %s as a better name', async (_, answer) => {
    const { provider } = fake(JSON.stringify({ issues: [{ s: 'church', t: answer, why: 'x' }] }));
    const terms = [term({ source: 'church', target: '教堂' })];
    expect(await reviewTranslations(provider, fields, terms, options)).toEqual([]);
  });

  it('takes in no macro, tag or number for a name', async () => {
    const { provider } = fake(
      '{"terms":[{"s":"{{user}}"},{"s":"<START>"},{"s":"12"},{"s":"Ashfall Keep"}]}',
    );
    const found = await extractTerms(provider, card({ description: 'x' }), options);
    expect(found.map((t) => t.source)).toEqual(['Ashfall Keep']);
  });
});

describe('createRateGate', () => {
  it('spaces requests out to the allowance, before anything is refused', async () => {
    // Reacting to a 429 is too late: the quota is already spent and the window
    // takes a minute to roll over.
    vi.useFakeTimers();
    const gate = createRateGate(10); // one every 6s
    const at: number[] = [];

    const run = (async () => {
      for (let i = 0; i < 3; i++) {
        await gate.wait();
        at.push(Date.now());
      }
    })();

    await vi.advanceTimersByTimeAsync(30_000);
    await run;

    expect(at[1] - at[0]).toBe(6_000);
    expect(at[2] - at[1]).toBe(6_000);
  });

  it('lets concurrent callers queue rather than all going at once', async () => {
    vi.useFakeTimers();
    const gate = createRateGate(60); // one per second
    const at: number[] = [];

    const all = Promise.all(
      [0, 1, 2].map(async () => {
        await gate.wait();
        at.push(Date.now());
      }),
    );

    await vi.advanceTimersByTimeAsync(10_000);
    await all;

    expect(new Set(at).size).toBe(3);
  });

  it('does not pace at all when the allowance is unset', async () => {
    const gate = createRateGate(0);
    const started = Date.now();
    await gate.wait();
    await gate.wait();
    expect(Date.now() - started).toBeLessThan(50);
  });

  it('still absorbs a rejection on top of the pacing', async () => {
    vi.useFakeTimers();
    const gate = createRateGate(0);
    gate.pause(5_000);

    let done = false;
    const waiting = gate.wait().then(() => {
      done = true;
    });

    await vi.advanceTimersByTimeAsync(4_000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    await waiting;
    expect(done).toBe(true);
  });
});

describe('lorebook entries feed the same pipeline', () => {
  it('extracts from lore content as its own labelled section', async () => {
    const fields = card({
      character_book: {
        name: '',
        extensions: {},
        entries: [
          {
            ...createEmptyLorebookEntry(0),
            keys: ['Emberwright'],
            comment: '公會',
            content: 'The Emberwright guild forges in secret.',
          },
        ],
      },
    });

    const { provider, calls } = fake('{"terms":[{"s":"Emberwright","k":"org"}]}');
    await extractTerms(provider, fields, options);

    expect(user(calls[0])).toContain('世界書 #1（公會）');
    expect(user(calls[0])).toContain('forges in secret');
  });
});
