/**
 * The models an endpoint offers, and finding one among them.
 *
 * Every endpoint lists at least an id. Some say a good deal more, each in its
 * own shape; what is worth choosing by is read into one shape here, and whatever
 * an endpoint does not say is left out rather than guessed at.
 */

export interface ModelInfo {
  id: string;
  /** Its name, where that is not just the id again. */
  label?: string;
  /** Other ids it answers to. */
  aliases?: string[];
  /** When it was listed, in seconds. */
  created?: number;
  /** Tokens it can hold, the prompt and the reply together. */
  contextLength?: number;
  /** US dollars per million tokens. */
  price?: { input: number; output: number };
  /** Set if a subscription covers it. Some count each token more than once. */
  subscription?: { multiplier: number };
  tag?: ModelTag;
  /** The date it is due to be switched off. */
  retires?: string;
}

export type ModelTag = 'uncensored' | 'roleplay';

/** NanoGPT's categories, those that matter to somebody translating a card. */
const TAGS: Record<string, ModelTag> = {
  Uncensored: 'uncensored',
  'Roleplay/storytelling models': 'roleplay',
};

type Raw = Record<string, unknown>;

const record = (value: unknown): Raw =>
  value !== null && typeof value === 'object' ? (value as Raw) : {};
const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);
const positive = (value: unknown) => (typeof value === 'number' && value > 0 ? value : undefined);

function readPrice(id: string, raw: Raw): ModelInfo['price'] {
  // OpenRouter gives the price of one token, as a string. NanoGPT names its unit.
  const scale = raw.unit === 'per_million_tokens' ? 1 : 1_000_000;
  const read = (value: unknown) =>
    typeof value === 'number' || text(value) ? Number(value) * scale : NaN;
  const input = read(raw.prompt);
  const output = read(raw.completion);

  // Below nothing means it depends. So does nothing at all, on a model that only
  // passes the request on to another; the ones that are free say so in the name.
  if (!(input >= 0 && output >= 0)) return undefined;
  if (input + output === 0 && !id.endsWith(':free')) return undefined;
  return { input, output };
}

function readModel(raw: Raw): ModelInfo | null {
  const id = text(raw.id) ?? text(raw.name);
  if (id === undefined || raw.available === false) return null;

  const label = text(raw.name);
  const subscription = record(raw.subscription);
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.filter((alias) => text(alias)) : [];

  const model: ModelInfo = {
    id,
    label: label === id ? undefined : label,
    aliases: aliases.length > 0 ? (aliases as string[]) : undefined,
    created: positive(raw.created),
    contextLength: positive(raw.context_length),
    price: readPrice(id, record(raw.pricing)),
    subscription:
      subscription.included === true
        ? { multiplier: positive(subscription.inputTokenMultiplier) ?? 1 }
        : undefined,
    tag: TAGS[text(raw.category) ?? ''],
    retires: text(raw.retirement_date),
  };
  return Object.fromEntries(
    Object.entries(model).filter(([, value]) => value !== undefined),
  ) as unknown as ModelInfo;
}

/** Read a model list, in OpenAI's envelope, in Ollama's, or in none. */
export function parseModels(response: unknown): ModelInfo[] {
  const { data, models } = record(response);
  const list = [response, data, models].find(Array.isArray) ?? [];
  return (list as unknown[]).flatMap((raw) => readModel(record(raw)) ?? []);
}

export interface ModelFilter {
  /** Only those a subscription covers. */
  subscription?: boolean;
  tag?: ModelTag;
  /** By price, rather than by how well they match. */
  cheapest?: boolean;
}

/** `GLM-5.3`, `glm 5.3` and `ＧＬＭ5.3` are one thing to somebody typing it. */
const squash = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/[\s\-_/:]+/g, '');

/** The part of an id after whoever made it. */
const tail = (id: string) => id.slice(id.lastIndexOf('/') + 1);

const cost = ({ price }: ModelInfo) => (price ? price.input + price.output : Infinity);

/** The models with every word of the query in them somewhere, the likeliest first. */
export function searchModels(
  models: ModelInfo[],
  query: string,
  { subscription, tag, cheapest }: ModelFilter = {},
): ModelInfo[] {
  const words = query.normalize('NFKC').split(/\s+/).map(squash).filter(Boolean);
  const whole = squash(query);

  const found = models.flatMap((model) => {
    if (subscription && !model.subscription) return [];
    if (tag && model.tag !== tag) return [];

    const label = squash(model.label ?? '');
    const short = squash(tail(model.id));
    const names = [label, squash(model.id), ...(model.aliases ?? []).map(squash)];
    if (!words.every((word) => names.some((name) => name.includes(word)))) return [];

    let rank = 0;
    if (whole !== '' && !names.includes(whole)) {
      // The same thing under another maker's name comes after the thing itself.
      if (short === whole) rank = 1;
      else if ([short, ...names].some((name) => name.startsWith(whole))) rank = 2;
      else rank = 3;
    }
    return [{ model, rank }];
  });

  return found
    .sort((a, b) => {
      if (cheapest && cost(a.model) !== cost(b.model)) return cost(a.model) - cost(b.model);
      return (
        a.rank - b.rank ||
        (b.model.created ?? 0) - (a.model.created ?? 0) ||
        a.model.id.localeCompare(b.model.id)
      );
    })
    .map(({ model }) => model);
}

/** The model a setting names, or nothing if the list has no such one. */
export function findModel(models: ModelInfo[], id: string): ModelInfo | undefined {
  // NanoGPT takes a thinking level on the end of a name, and takes it off again.
  const name = id.trim().replace(/(?::reasoning-[^:]*)+$/, '');
  return (
    models.find((model) => model.id === name) ??
    models.find((model) => model.aliases?.includes(name))
  );
}
