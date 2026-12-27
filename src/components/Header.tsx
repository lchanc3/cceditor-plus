import { EllipsisVertical } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';

import { cn } from '../lib/utils';

export interface MenuItem {
  label: string;
  /** The page it opens is the one on screen. */
  current?: boolean;
  onSelect: () => void;
}

/** Across the top where there is room, with everything in it laid out. */
export function WideHeader({ items, onExport }: { items: MenuItem[]; onExport?: () => void }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex min-h-16 max-w-[84rem] items-center gap-1 px-8">
        <Brand />
        {items.map((item) => (
          <button
            key={item.label}
            onClick={item.onSelect}
            aria-current={item.current ? 'page' : undefined}
            className={cn('btn-quiet', item.current && 'bg-accent-soft text-on-accent-soft')}
          >
            {item.label}
          </button>
        ))}
        {onExport && (
          <button onClick={onExport} className="btn-ghost ml-2 px-6">
            匯出
          </button>
        )}
      </div>
    </header>
  );
}

/** On a phone the card itself is the header, and the rest is behind one button. */
export function CompactHeader({
  items,
  onExport,
  children,
}: {
  items: MenuItem[];
  onExport?: () => void;
  /** The card, once one is open. */
  children?: ReactNode;
}) {
  return (
    <header className="relative z-30 flex items-center gap-2.5 bg-surface py-2.5 pr-1.5 pl-4">
      {children ?? <Brand />}
      {onExport && (
        <button onClick={onExport} className="btn-ghost shrink-0 px-3.5">
          匯出
        </button>
      )}
      <Menu items={items} />
    </header>
  );
}

function Brand() {
  return <h1 className="mr-auto text-lg font-bold">CCEditor+</h1>;
}

function Menu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={trigger}
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-label="更多"
        className="tap state -ml-1.5 flex items-center justify-center rounded-lg"
      >
        <EllipsisVertical className="size-5" />
      </button>
      {open && (
        <div className="absolute top-full right-1 mt-1 flex w-44 flex-col rounded-md bg-surface py-2 shadow-[0_1px_2px_rgb(0_0_0/0.3),0_2px_6px_2px_rgb(0_0_0/0.15)]">
          {items.map((item) => (
            <button
              key={item.label}
              aria-current={item.current ? 'page' : undefined}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cn(
                'state min-h-12 px-4 text-left',
                item.current && 'bg-accent-soft text-on-accent-soft',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
