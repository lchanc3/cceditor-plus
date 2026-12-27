/**
 * The model list: reading what each endpoint says about its models, and finding
 * one among six hundred of them.
 */

import { describe, expect, it } from 'vitest';

import { ModelInfo, findModel, parseModels, searchModels } from '../src/ai/models';

const nano = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  name,
  created: 1_790_000_000,
  context_length: 131_072,
  category: 'More',
  pricing: { prompt: 0.25, completion: 1, currency: 'USD', unit: 'per_million_tokens' },
  subscription: { included: false, inputTokenMultiplier: 1 },
  retirement_date: null,
  ...more,
});

describe('reading a list', () => {
  it('takes what NanoGPT says about a model', () => {
    const [model] = parseModels({
      data: [
        nano('z-ai/glm-5.3', 'GLM 5.3', {
          aliases: ['glm-5.3'],
          category: 'Uncensored',
          subscription: { included: true, inputTokenMultiplier: 2 },
          retirement_date: '2027-01-04',
        }),
      ],
    });

    expect(model).toEqual({
      id: 'z-ai/glm-5.3',
      label: 'GLM 5.3',
      aliases: ['glm-5.3'],
      created: 1_790_000_000,
      contextLength: 131_072,
      price: { input: 0.25, output: 1 },
      subscription: { multiplier: 2 },
      tag: 'uncensored',
      retires: '2027-01-04',
    });
  });

  it('reads a price given per token, as OpenRouter does', () => {
    const [model, router] = parseModels({
      data: [
        { id: 'a', pricing: { prompt: '0.0000003', completion: '0.0000012' } },
        // Minus one is its way of saying that it depends.
        { id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } },
      ],
    });
    expect(model.price?.input).toBeCloseTo(0.3);
    expect(model.price?.output).toBeCloseTo(1.2);
    expect(router.price).toBeUndefined();
  });

  it('believes a price of nothing only from a model that says it is free', () => {
    const zero = { prompt: 0, completion: 0, unit: 'per_million_tokens' };
    const [free, auto, perRequest] = parseModels({
      data: [
        nano('z-ai/glm:free', 'GLM Free', { pricing: zero }),
        // Hands the request to some other model, and is billed as that one.
        nano('auto-model', 'Auto', { pricing: zero }),
        nano('fastgpt', 'FastGPT', { pricing: { unit: 'per_million_tokens', request: 0.015 } }),
      ],
    });
    expect(free.price).toEqual({ input: 0, output: 0 });
    expect(auto.price).toBeUndefined();
    expect(perRequest.price).toBeUndefined();
  });

  it('leaves out models that are paused', () => {
    const models = parseModels({ data: [nano('a', 'A'), nano('b', 'B', { available: false })] });
    expect(models.map((model) => model.id)).toEqual(['a']);
  });

  it('makes do with a bare id, in either envelope or none', () => {
    const expected = [{ id: 'llama3' }];
    expect(parseModels({ data: [{ id: 'llama3', object: 'model' }] })).toEqual(expected);
    expect(parseModels({ models: [{ name: 'llama3' }] })).toEqual(expected);
    expect(parseModels([{ id: 'llama3' }, { id: '' }, null])).toEqual(expected);
    expect(parseModels({ error: 'no' })).toEqual([]);
  });
});

describe('finding one', () => {
  const model = (id: string, label: string, more: Partial<ModelInfo> = {}): ModelInfo => ({
    id,
    label,
    ...more,
  });
  const ids = (models: ModelInfo[]) => models.map((each) => each.id);

  const models = [
    model('z-ai/glm-5.3', 'GLM 5.3', { created: 100, aliases: ['glm-5.3-0901'] }),
    model('z-ai/glm-5.3:thinking', 'GLM 5.3 Thinking', { created: 100 }),
    model('someone/glm-5.3-flash-uncensored', 'GLM 5.3 Flash Uncensored', {
      created: 300,
      tag: 'uncensored',
      subscription: { multiplier: 1 },
      price: { input: 0.1, output: 0.5 },
    }),
    model('deepseek/deepseek-v4', 'DeepSeek V4', { created: 200, price: { input: 0.1, output: 0.2 } }),
    model('orca/distilled-deepseek', 'Orca Distilled DeepSeek', {
      created: 400,
      tag: 'roleplay',
      subscription: { multiplier: 1 },
    }),
  ];

  it('matches every word, in any order, whatever joins them', () => {
    expect(ids(searchModels(models, 'uncensored glm'))).toEqual(['someone/glm-5.3-flash-uncensored']);
    for (const query of ['glm 5.3 thinking', 'GLM5.3 thinking', 'glm-5.3:thinking', '  ＧＬＭ  thinking ']) {
      expect(ids(searchModels(models, query))[0]).toBe('z-ai/glm-5.3:thinking');
    }
    expect(searchModels(models, 'glm 7')).toEqual([]);
  });

  it('puts the one that was named first, then those that begin that way, then the newest', () => {
    expect(ids(searchModels(models, 'glm 5.3'))).toEqual([
      'z-ai/glm-5.3',
      'someone/glm-5.3-flash-uncensored',
      'z-ai/glm-5.3:thinking',
    ]);
    // Newer, but only mentions it.
    expect(ids(searchModels(models, 'deepseek'))).toEqual([
      'deepseek/deepseek-v4',
      'orca/distilled-deepseek',
    ]);
  });

  it('prefers the model of that name to another maker’s edition of it', () => {
    const editions = [model('TEE/glm-5.3', 'GLM 5.3 TEE', { created: 900 }), ...models];
    expect(ids(searchModels(editions, 'glm 5.3')).slice(0, 2)).toEqual(['z-ai/glm-5.3', 'TEE/glm-5.3']);
  });

  it('lists the newest first when nothing is asked for', () => {
    expect(ids(searchModels(models, ''))[0]).toBe('orca/distilled-deepseek');
    expect(searchModels(models, '')).toHaveLength(models.length);
  });

  it('finds a model by a name it used to go by', () => {
    expect(ids(searchModels(models, 'glm-5.3-0901'))).toEqual(['z-ai/glm-5.3']);
  });

  it('narrows to what is covered or tagged, both at once', () => {
    expect(ids(searchModels(models, '', { subscription: true }))).toEqual([
      'orca/distilled-deepseek',
      'someone/glm-5.3-flash-uncensored',
    ]);
    expect(ids(searchModels(models, '', { subscription: true, tag: 'uncensored' }))).toEqual([
      'someone/glm-5.3-flash-uncensored',
    ]);
  });

  it('sorts by price, with the unpriced last rather than cheapest', () => {
    const sorted = ids(searchModels(models, '', { cheapest: true }));
    expect(sorted.slice(0, 2)).toEqual(['deepseek/deepseek-v4', 'someone/glm-5.3-flash-uncensored']);
    expect(sorted).toHaveLength(models.length);
  });

  it('knows a model already chosen, by its id, an alias, or with a suffix on it', () => {
    expect(findModel(models, 'z-ai/glm-5.3')?.id).toBe('z-ai/glm-5.3');
    expect(findModel(models, 'glm-5.3-0901')?.id).toBe('z-ai/glm-5.3');
    // NanoGPT reads settings off the end of the name, and strips them itself.
    expect(findModel(models, 'z-ai/glm-5.3:reasoning-effort/none')?.id).toBe('z-ai/glm-5.3');
    expect(findModel(models, 'glm-9')).toBeUndefined();
  });
});
