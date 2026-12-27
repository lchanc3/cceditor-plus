import { Loader2 } from 'lucide-react';

import type { RunProgress } from '../hooks/useTranslationFlow';
import { cn } from '../lib/utils';

/** Starts translating the card, and while it is going says how far and stops it. */
export function WholeCardButton({
  progress,
  onStart,
  onCancel,
  className,
}: {
  progress: RunProgress | null;
  onStart: () => void;
  onCancel: () => void;
  className?: string;
}) {
  if (!progress) {
    return (
      <button onClick={onStart} className={cn('btn-primary min-h-12 text-base', className)}>
        整卡翻譯
      </button>
    );
  }

  return (
    <button onClick={onCancel} className={cn('btn-ghost min-h-12', className)}>
      <Loader2 className="size-4 animate-spin text-accent" />
      取消
      <span className="tabular-nums">
        {progress.naming ? '（定名中）' : `${progress.done}/${progress.total}`}
      </span>
    </button>
  );
}
