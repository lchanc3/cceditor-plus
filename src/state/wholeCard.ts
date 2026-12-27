/**
 * What translating the whole card takes in.
 *
 * By default it carries on: whatever has no translation yet, and nothing else.
 * Going over finished sections again costs requests, and going over ones
 * somebody has worked on costs their work, so each has to be asked for.
 */

import { SectionGroup, cardSections, sectionGroup } from '../glossary';
import type { CardState } from './cardStore';
import { SectionId, Standing, idAt, standingOf } from './sections';

export interface CardPart {
  id: SectionId;
  group: SectionGroup;
  standing: Standing;
}

/**
 * Which groups are taken in unless told otherwise.
 *
 * The ones left out are those a translation can quietly break: every {{char}}
 * hangs on the name, and the directives are written for a model, not a reader.
 */
export const BY_DEFAULT: Readonly<Record<SectionGroup, boolean>> = {
  core: true,
  greetings: true,
  lore: true,
  notes: true,
  name: false,
  directives: false,
};

/** Whether any of the card itself has been translated. A new name alone is not that. */
export const underWay = (parts: CardPart[]): boolean =>
  parts.some(({ group, standing }) => group !== 'name' && standing !== 'untranslated');

/** What carrying on with the whole card would still take in. */
export const waiting = (parts: CardPart[]): SectionId[] =>
  choose(parts, { groups: BY_DEFAULT, translated: false, touched: false });

/**
 * Whether any of these has people in it, so that who they are to each other is
 * worth settling first. A name is only a name, and the notes are about the card.
 */
export const aboutPeople = (parts: CardPart[], ids: SectionId[]): boolean =>
  parts.some(({ id, group }) => ids.includes(id) && group !== 'name' && group !== 'notes');

export interface Choice {
  groups: Readonly<Record<SectionGroup, boolean>>;
  /** Translate finished sections again. */
  translated: boolean;
  /** Translate again even where the user has edited, or put the original back. */
  touched: boolean;
}

/** Every section with something in it, in the order of the card. */
export function partsOf({ model, ids, texts }: CardState): CardPart[] {
  return cardSections(model.fields).flatMap(({ path, text }) => {
    const id = idAt(ids, path);
    if (id === null) return [];
    return [{ id, group: sectionGroup(path), standing: standingOf(texts[id], text) }];
  });
}

export const choose = (parts: CardPart[], choice: Choice): SectionId[] =>
  parts
    .filter(({ group, standing }) => {
      if (!choice.groups[group]) return false;
      return standing === 'untranslated' || choice[standing];
    })
    .map((part) => part.id);
