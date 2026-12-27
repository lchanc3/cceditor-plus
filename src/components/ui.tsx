import { AlertCircle, Clock, Loader2, X } from 'lucide-react';
import { ReactNode, useId, useLayoutEffect, useRef } from 'react';

import type { TranslationIssue } from '../glossary';
import { cn } from '../lib/utils';
import type { SectionStatus } from '../state/report';
import { SectionTexts, isReverted } from '../state/sections';

export function Banner({
  tone = 'error',
  children,
  onDismiss,
}: {
  tone?: 'error' | 'warn' | 'info';
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const tones = {
    error: 'bg-danger-soft text-on-danger-soft',
    warn: 'bg-warn-soft text-on-warn-soft',
    info: 'bg-accent-soft text-on-accent-soft',
  } as const;

  return (
    <div className={cn('flex items-start gap-3 rounded-lg px-4 py-3 text-sm', tones[tone])}>
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onDismiss && (
        <button onClick={onDismiss} className="tap state -m-2.5 flex shrink-0 items-center justify-center rounded-lg">
          <X className="size-4" />
          <span className="sr-only">關閉</span>
        </button>
      )}
    </div>
  );
}

/** What there is to know about a section, and what can be done to it. */
export interface SectionControls {
  status: SectionStatus | undefined;
  error?: string;
  /** Present once there is a way back. */
  texts: SectionTexts | undefined;
  /** What its last translation raised, until somebody says it is fine. */
  issues: TranslationIssue[];
  /** The rest of the card is being translated, and this has not been yet. */
  behind: boolean;
  onTranslate: () => void;
  onCancel: () => void;
  onRevert: () => void;
  onPrevious: () => void;
  onSettle: () => void;
}

/**
 * A button for something that takes a while, and turns into the way to stop it.
 *
 * Deliberately always visible — an earlier build hid these behind `group-hover`,
 * which on a touch device means "never".
 */
export function TaskButton({
  status,
  onStart,
  onCancel,
  label,
  disabled,
  className = 'btn-quiet',
}: {
  status: SectionStatus | undefined;
  onStart: () => void;
  onCancel: () => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  if (status === 'queued' || status === 'running') {
    const queued = status === 'queued';
    return (
      <button
        onClick={onCancel}
        className={className}
        title={queued ? '還沒輪到這一段，按一下就不翻它' : undefined}
      >
        {queued ? <Clock className="size-4" /> : <Loader2 className="size-4 animate-spin" />}
        {queued ? '排隊中' : '取消'}
      </button>
    );
  }

  return (
    <button onClick={onStart} disabled={disabled} className={className}>
      {status === 'error' ? '重試' : label}
    </button>
  );
}

/**
 * Everything a section can have done to it: translated, and taken back.
 *
 * The ways back sit beside the translate button rather than somewhere central,
 * because they are wanted while reading the text: the checks catch an echoed
 * source and a refusal that announces itself, and everything else is noticed by
 * whoever is reading. Both swap rather than restore, so pressing one twice
 * changes nothing and a mis-click costs nothing.
 */
export function SectionButtons({
  controls,
  empty,
  className,
}: {
  controls: SectionControls;
  /** Nothing in it to translate. */
  empty: boolean;
  className?: string;
}) {
  const { status, texts } = controls;
  const reverted = isReverted(texts);

  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {texts && (
        <button
          onClick={controls.onRevert}
          className="btn-quiet"
          title={reverted ? '把譯文放回來' : '換回這一段的原文'}
        >
          {reverted ? '取消還原' : '還原'}
        </button>
      )}
      {texts?.previous && !reverted && (
        <button
          onClick={controls.onPrevious}
          className="btn-quiet"
          title="和重翻前的那份譯文對調，再按一次就換回來"
        >
          上一版
        </button>
      )}
      <TaskButton
        status={status}
        onStart={controls.onTranslate}
        onCancel={controls.onCancel}
        disabled={empty}
        label={texts && !reverted ? '重翻' : '翻譯'}
        className="btn-tonal ml-1 min-w-18"
      />
    </div>
  );
}

export interface Mark {
  label: string;
  tone: 'accent' | 'warn' | 'danger';
}

/** The one thing most worth saying about a section, or nothing when it is fine. */
export function markOf({ status, texts, issues, behind }: SectionControls): Mark | null {
  if (status === 'running') return { label: '翻譯中', tone: 'accent' };
  if (status === 'queued') return { label: '排隊中', tone: 'accent' };
  if (status === 'error') return { label: '沒翻成', tone: 'danger' };
  if (isReverted(texts)) return { label: '已還原', tone: 'accent' };
  if (issues.length > 0) return { label: '有疑慮', tone: 'warn' };
  return behind ? { label: '還沒翻', tone: 'accent' } : null;
}

/** What the last translation raised, and the way to say it has been looked at. */
export function Doubts({ controls }: { controls: SectionControls }) {
  const { issues, texts } = controls;
  if (issues.length === 0 || !texts || isReverted(texts)) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-warn-soft px-4 py-3 text-sm text-on-warn-soft">
      <div className="min-w-0 flex-1 basis-64">
        <strong className="font-bold">有 {issues.length} 個地方要你看一下。</strong>
        <ul className={cn(issues.length > 1 && 'mt-1 list-disc space-y-1 pl-5')}>
          {issues.map((issue, index) => (
            <li key={index}>
              {issue.message}
              {issue.excerpt && <span className="mt-0.5 block text-xs">{issue.excerpt}</span>}
            </li>
          ))}
        </ul>
      </div>
      <button onClick={controls.onSettle} className="btn-base ml-auto bg-warn text-white">
        沒問題
      </button>
    </div>
  );
}

export function Chip({ mark }: { mark: Mark }) {
  const tones = {
    accent: 'bg-accent-soft text-on-accent-soft',
    warn: 'bg-warn-soft text-on-warn-soft',
    danger: 'bg-danger-soft text-on-danger-soft',
  } as const;
  return (
    <span className={cn('rounded-md px-2.5 py-0.5 text-xs font-medium', tones[mark.tone])}>
      {mark.label}
    </span>
  );
}

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, ...props }: ModalProps & { open: boolean }) {
  return open ? <Sheet {...props} /> : null;
}

/**
 * A bottom sheet on phones, a centred dialog from `sm` up. `max-h-[90dvh]` uses
 * dynamic viewport height so the mobile browser chrome cannot clip the footer.
 *
 * It is the browser's own modal, which keeps the focus inside, puts it back where
 * it was afterwards, and closes on a phone's back gesture.
 */
function Sheet({ title, onClose, children, footer }: ModalProps) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  // A layout effect, so that it closes while it is still in the document. That
  // is what returns the focus.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-full max-w-none items-end justify-center bg-body/40 p-0 text-body sm:items-center sm:p-6"
    >
      <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface sm:max-w-lg sm:rounded-2xl">
        <header className="flex items-center justify-between px-6 pt-5 pb-3">
          <h2 id={heading} className="text-2xl">
            {title}
          </h2>
          <button onClick={onClose} className="tap state -mr-3 flex items-center justify-center rounded-lg text-dim">
            <X className="size-5" />
            <span className="sr-only">關閉</span>
          </button>
        </header>

        <div
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-6 pt-1 pb-6"
          style={{ paddingBottom: footer ? undefined : 'max(1.5rem, env(safe-area-inset-bottom))' }}
        >
          {children}
        </div>

        {footer && (
          <footer
            className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-bright px-4 py-10 text-center text-sm text-dim">
      {children}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-4 animate-spin', className)} />;
}
