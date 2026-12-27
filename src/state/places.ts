/**
 * Where on screen each section is edited.
 *
 * Lists of sections come from the catalogue in `glossary/model`, and links into
 * them are drawn wherever a section is mentioned. Every field the catalogue
 * holds has to have a line here, which the compiler sees to: a section without a
 * place is a link that opens nothing.
 */

import { CardFields, depthPromptOf } from '../card';
import { TextFieldKey, parseSectionPath } from '../glossary';
import { SectionId, SectionIds, readSection } from './sections';

/** The parts of the card, in the order they are shown. */
const CARD_TABS = [
  'description',
  'personality',
  'scenario',
  'first_mes',
  'greetings',
  'mes_example',
  'notes',
  'depth',
  'lorebook',
  'basic',
] as const;

/** Opened from the menu, being about the card as a whole. */
export const PAGES = ['glossary', 'advanced'] as const;

export const TABS = [...CARD_TABS, ...PAGES] as const;

export type TabId = (typeof TABS)[number];

export const TAB_LABELS: Record<TabId, string> = {
  description: '角色描述',
  personality: '性格設定',
  scenario: '場景',
  first_mes: '開場白',
  greetings: '其他開場白',
  mes_example: '對話範例',
  notes: '作者備註',
  depth: '深度指令',
  lorebook: '世界書',
  basic: '卡片資料',
  glossary: '詞彙',
  advanced: '進階',
};

export interface Place {
  /** Left out for what is on screen whichever tab is open. */
  tab?: TabId;
  /** Id of the element to scroll to, where the tab holds more than the section. */
  anchor?: string;
}

const FIELDS: Record<TextFieldKey, Place> = {
  name: { anchor: 'card-name' },
  nickname: { tab: 'basic', anchor: 'nickname' },
  description: { tab: 'description' },
  personality: { tab: 'personality' },
  scenario: { tab: 'scenario' },
  first_mes: { tab: 'first_mes' },
  mes_example: { tab: 'mes_example' },
  creator_notes: { tab: 'notes' },
  system_prompt: { tab: 'advanced', anchor: 'system-prompt' },
  post_history_instructions: { tab: 'advanced', anchor: 'post-history' },
};

export function placeOf(path: string): Place | null {
  const target = parseSectionPath(path);
  switch (target?.kind) {
    case 'field':
      return FIELDS[target.key];
    case 'depth':
      return { tab: 'depth' };
    case 'greeting':
      return { tab: 'greetings', anchor: `greeting-${target.index}` };
    case 'lore':
      return { tab: 'lorebook', anchor: `lore-${target.index}` };
    default:
      return null;
  }
}

export interface CardTab {
  id: TabId;
  /** The sections edited there. */
  sections: SectionId[];
  /** How many there are, where a tab holds a list of them. */
  count?: number;
  /** Nothing in it yet. */
  empty: boolean;
}

/** The one section of each tab that holds just that. */
const SOLE: Partial<Record<TabId, SectionId>> = {
  description: 'description',
  personality: 'personality',
  scenario: 'scenario',
  first_mes: 'first_mes',
  mes_example: 'mes_example',
  notes: 'creator_notes',
  depth: 'depth_prompt',
};

/** The section a tab is all about, which is what its buttons can stand for. */
export const soleSection = (tab: TabId): SectionId | null => SOLE[tab] ?? null;

/**
 * The tabs this card gets.
 *
 * Most cards have neither a lorebook nor a depth prompt, so those two are only
 * there when the card has one — or while somebody is adding it, which is what
 * `active` is for. The advanced page is where they are added from.
 */
export function tabsFor(fields: CardFields, ids: SectionIds, active: TabId): CardTab[] {
  const entries = fields.character_book?.entries ?? [];
  const has: Partial<Record<TabId, boolean>> = {
    depth: depthPromptOf(fields).prompt.trim() !== '',
    lorebook: entries.length > 0,
  };

  return CARD_TABS.filter((id) => id === active || has[id] !== false).map((id) => {
    if (id === 'greetings') {
      const count = fields.alternate_greetings.length;
      return { id, sections: ids.greetings, count, empty: count === 0 };
    }
    if (id === 'lorebook') {
      return { id, sections: ids.lore, count: entries.length, empty: entries.length === 0 };
    }
    const sole = soleSection(id);
    if (sole === null) return { id, sections: ['nickname'], empty: false };
    return { id, sections: [sole], empty: (readSection(fields, sole) ?? '').trim() === '' };
  });
}

/** Where to begin: the first part that has anything in it. */
export const openingTab = (fields: CardFields, ids: SectionIds): TabId =>
  tabsFor(fields, ids, 'description').find((tab) => !tab.empty && tab.id !== 'basic')?.id ??
  'description';
