/**
 * The depth prompt: SillyTavern's "character's note".
 *
 * An instruction the frontend slips into the conversation a few messages back
 * from the end. The spec has no field for it, so it rides in `extensions`, where
 * somebody can translate and play a card without ever learning it is there.
 */

import { CardFields, asNumber, asRecord } from './model';

const ROLES = ['system', 'user', 'assistant'] as const;

export interface DepthPrompt {
  /** Empty when there is none, which is also how SillyTavern writes that down. */
  prompt: string;
  /** How many messages back from the end of the conversation it goes in. */
  depth: number;
  role: (typeof ROLES)[number];
}

/** What SillyTavern assumes for anything the card leaves out. */
const STANDARD: DepthPrompt = { prompt: '', depth: 4, role: 'system' };

export function depthPromptOf(fields: CardFields): DepthPrompt {
  const raw = asRecord(fields.extensions.depth_prompt);
  return {
    prompt: typeof raw.prompt === 'string' ? raw.prompt : STANDARD.prompt,
    depth: asNumber(raw.depth) ?? STANDARD.depth,
    role: ROLES.find((role) => role === raw.role) ?? STANDARD.role,
  };
}

/** `extensions` with it changed, and whatever else is in there as it was. */
export function withDepthPrompt(
  fields: CardFields,
  patch: Partial<DepthPrompt>,
): CardFields['extensions'] {
  const raw = asRecord(fields.extensions.depth_prompt);
  return { ...fields.extensions, depth_prompt: { ...STANDARD, ...raw, ...patch } };
}
