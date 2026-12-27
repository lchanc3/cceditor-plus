import { ReactNode, useId } from 'react';

import { cn, formatCount } from '../lib/utils';
import { isReverted } from '../state/sections';
import { Banner, Chip, Doubts, Mark, SectionButtons, SectionControls, markOf } from './ui';

/**
 * One section of the card, read from top to bottom: what the original said, what
 * there is to look at, and the text itself.
 *
 * The original is only shown apart once there is a translation. Until then the
 * text on the card is the original, and showing it twice would leave the reader
 * to work out which of the two counts.
 */
export function SectionPane({
  id,
  title,
  value,
  placeholder,
  controls,
  onChange,
  mark = markOf(controls),
  above,
  note,
  extra,
  sole = false,
}: {
  /** What a link to this section scrolls to. */
  id?: string;
  title: string;
  value: string;
  placeholder?: string;
  controls: SectionControls;
  onChange: (value: string) => void;
  mark?: Mark | null;
  /** Belongs to the section, and comes before its text. */
  above?: ReactNode;
  /** Something to know about it, and perhaps to act on. */
  note?: ReactNode;
  /** More buttons, for what only this kind of section can have done to it. */
  extra?: ReactNode;
  /** The only section on screen, so on a phone its buttons are at the bottom. */
  sole?: boolean;
}) {
  const field = useId();
  const { texts, error } = controls;
  const reverted = isReverted(texts);
  const translated = texts !== undefined && !reverted;

  return (
    <section id={id} className="scroll-mt-20 space-y-3 rounded-lg">
      <header className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-xl font-medium lg:text-[1.375rem]">{title}</h2>
        {mark && <Chip mark={mark} />}
        <div className="ml-auto flex flex-wrap items-center gap-0.5">
          <SectionButtons
            controls={controls}
            empty={value.trim() === ''}
            className={cn(sole && 'hidden lg:flex')}
          />
          {extra}
        </div>
      </header>

      {error && <Banner tone="error">{error}</Banner>}
      {above}

      {translated && (
        <div className="rounded-lg bg-page py-3 pr-2 pl-4">
          <p className="mb-1 text-xs font-medium text-dim">原文</p>
          <div
            // Long ones scroll in here, so the translation stays on the same screen.
            tabIndex={0}
            role="region"
            aria-label={`${title}的原文`}
            className="max-h-[35dvh] overflow-y-auto pr-2 text-sm leading-relaxed break-words whitespace-pre-wrap"
          >
            {texts.source}
          </div>
        </div>
      )}

      <Doubts controls={controls} />
      {note}

      <div className="rounded-md border border-line-bright bg-field px-4 pt-3 pb-1.5 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
        <div className="mb-1 flex items-baseline justify-between text-xs text-dim">
          <label htmlFor={field} className="font-medium">
            {translated ? '譯文' : reverted ? '原文' : '內容'}
            <span className="sr-only">：{title}</span>
          </label>
          <span className="tabular-nums">{formatCount(value.length)} 字</span>
        </div>
        <textarea
          id={field}
          value={value}
          rows={5}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder ?? '還沒有內容。'}
          className={cn(
            'field-sizing-content block max-h-[55dvh] w-full resize-y bg-transparent text-[1.0625rem] leading-[1.8] outline-none placeholder:text-dim lg:text-lg',
            sole ? 'min-h-[26dvh] lg:min-h-36' : 'min-h-24',
          )}
        />
      </div>
    </section>
  );
}
