import { useEffect, useRef } from 'react';

import { cn } from '../lib/utils';
import { CardTab, TAB_LABELS, TabId } from '../state/places';
import type { Mark } from './ui';

const DOTS = { accent: 'bg-accent', warn: 'bg-warn', danger: 'bg-danger' } as const;

/**
 * The parts of the card. One row that scrolls on a phone, and as many as it
 * takes where there is room.
 */
export function TabBar({
  tabs,
  active,
  onSelect,
}: {
  tabs: (CardTab & { mark: Mark | null })[];
  /** May be a page from the menu, and then none of these is. */
  active: TabId;
  onSelect: (id: TabId) => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);

  // On a phone the strip scrolls, so the selected tab can end up off-screen
  // after a programmatic change; pull it back into view.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active]);

  return (
    <nav
      aria-label="卡片的各個部分"
      className="scroll-x sticky top-0 z-20 flex gap-0.5 border-b border-line bg-surface px-2 py-1.5 lg:static lg:flex-wrap lg:rounded-t-xl lg:px-3 lg:py-2"
    >
      {tabs.map(({ id, count, empty, mark }) => {
        const selected = id === active;
        return (
          <button
            key={id}
            ref={selected ? activeRef : undefined}
            onClick={() => onSelect(id)}
            aria-current={selected ? 'page' : undefined}
            className={cn(
              'state flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm whitespace-nowrap lg:px-4',
              selected && 'bg-accent-soft text-on-accent-soft',
              selected || !empty ? 'font-medium' : 'text-dim',
            )}
          >
            {TAB_LABELS[id]}
            {count !== undefined && count > 0 && (
              <span className="font-normal text-dim tabular-nums">{count}</span>
            )}
            {mark && (
              <span
                role="img"
                aria-label={mark.label}
                className={cn('size-2 rounded-full', DOTS[mark.tone])}
              />
            )}
          </button>
        );
      })}
    </nav>
  );
}
