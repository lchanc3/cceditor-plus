import { useEffect, useMemo, useState } from 'react';

import type { SectionGroup } from '../glossary';
import { cn } from '../lib/utils';
import type { SectionId } from '../state/sections';
import { BY_DEFAULT, CardPart, choose } from '../state/wholeCard';
import { Banner, Modal } from './ui';

/** In the order they are offered. Which are ticked to begin with is `BY_DEFAULT`. */
const GROUPS: { id: SectionGroup; label: string; hint?: string }[] = [
  { id: 'core', label: '角色描述、性格、場景、開場白、對話範例' },
  { id: 'greetings', label: '其他開場白' },
  { id: 'lore', label: '世界書' },
  { id: 'notes', label: '作者備註', hint: '給使用者看的說明，不會進入對話。' },
  {
    id: 'name',
    label: '角色名稱',
    hint: '已經自己取好名字的話不用勾。所有 {{char}} 都會跟著變。',
  },
  {
    id: 'directives',
    label: '系統提示、歷史後指示、深度指令',
    hint: '寫給模型看的指令，翻過可能就失效。',
  },
];

const ALL_GROUPS = Object.fromEntries(GROUPS.map((group) => [group.id, true])) as Record<
  SectionGroup,
  boolean
>;

const NO_REDO = { translated: false, touched: false };

const REDO: { key: keyof typeof NO_REDO; label: string; hint: string }[] = [
  {
    key: 'translated',
    label: '翻好的也重翻',
    hint: '從原文再翻一次，現在的譯文會留在「上一版」。',
  },
  {
    key: 'touched',
    label: '改過或還原的也重翻',
    hint: '同樣從原文翻。你改過的譯文會留在「上一版」，隨時可以換回來。',
  },
];

export function TranslateDialog({
  open,
  parts,
  terms,
  undecided,
  onClose,
  onStart,
  onOpenGlossary,
}: {
  open: boolean;
  /** The sections there are to choose from, those already on their way left out. */
  parts: CardPart[];
  /** How many terms the glossary has, and how many of them nobody has decided. */
  terms: number;
  undecided: number;
  onClose: () => void;
  onStart: (ids: SectionId[]) => void;
  onOpenGlossary: () => void;
}) {
  const [groups, setGroups] = useState(BY_DEFAULT);
  const [redo, setRedo] = useState(NO_REDO);

  // The groups are a preference. Going over finished work is a decision, and one
  // made last time should not be waiting, ticked, the next time this opens.
  useEffect(() => {
    if (!open) setRedo(NO_REDO);
  }, [open]);

  const chosen = useMemo(() => choose(parts, { groups, ...redo }), [parts, groups, redo]);
  // What each group would contribute if it were ticked, for the counts beside them.
  const takenIn = useMemo(
    () => new Set(choose(parts, { groups: ALL_GROUPS, ...redo })),
    [parts, redo],
  );

  return (
    <Modal
      open={open}
      title="整卡翻譯"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="btn-quiet">
            取消
          </button>
          <button
            onClick={() => onStart(chosen)}
            disabled={chosen.length === 0}
            className="btn-primary"
          >
            翻譯 {chosen.length} 段
          </button>
        </>
      }
    >
      {(terms === 0 || undecided > 0) && (
        <Banner tone="info">
          <div className="space-y-2">
            {terms === 0 ? (
              <p>
                {parts.some((part) => part.group === 'lore') &&
                  'AI 會先替世界書的關鍵字決定譯名，再開始翻。'}
                人名和地名在不同段落可能翻得不一樣；想要統一，可以先到「詞彙」按「AI 掃描專有名詞」。
              </p>
            ) : (
              <p>
                有 <span className="tabular-nums">{undecided}</span>{' '}
                個詞還沒決定譯名。這次用得到的 AI 會先決定好再開始翻；想自己決定的話，先到「詞彙」填好。
              </p>
            )}
            <button onClick={onOpenGlossary} className="btn-base border border-accent">
              先去「詞彙」
            </button>
          </div>
        </Banner>
      )}

      <fieldset className="space-y-2">
        <legend className="label">要翻譯的部分</legend>
        {GROUPS.map((group) => {
          const all = parts.filter((part) => part.group === group.id);
          // Nothing of the kind on this card, and most cards are short.
          if (all.length === 0) return null;
          const count = all.filter((part) => takenIn.has(part.id)).length;
          const skipped = all.length - count;
          // The user has already said what the character is called.
          if (group.id === 'name' && count === 0) return null;
          return (
            <Option
              key={group.id}
              label={group.label}
              hint={group.hint}
              count={
                count === 0 && skipped > 0
                  ? '都有譯文了'
                  : `${count} 段${skipped > 0 ? `，另外 ${skipped} 段已有譯文` : ''}`
              }
              checked={groups[group.id] && count > 0}
              disabled={count === 0}
              onChange={(on) => setGroups((prev) => ({ ...prev, [group.id]: on }))}
            />
          );
        })}
      </fieldset>

      {parts.some((part) => part.standing !== 'untranslated' && groups[part.group]) && (
        <fieldset className="space-y-2">
          <legend className="label">已經有譯文的段落</legend>
          {REDO.map(({ key, label, hint }) => {
            const count = parts.filter(
              (part) => part.standing === key && groups[part.group],
            ).length;
            if (count === 0) return null;
            return (
              <Option
                key={key}
                label={label}
                hint={hint}
                count={`${count} 段`}
                checked={redo[key]}
                onChange={(on) => setRedo((prev) => ({ ...prev, [key]: on }))}
              />
            );
          })}
        </fieldset>
      )}

    </Modal>
  );
}

function Option({
  label,
  hint,
  count,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  count: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label
      className={cn(
        'flex gap-3 rounded-lg p-3',
        disabled ? 'opacity-60' : 'state',
        checked ? 'bg-accent-soft/60' : 'bg-page',
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4.5 shrink-0 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-sm">
          {label}
          <span className="ml-2 text-xs text-dim tabular-nums">{count}</span>
        </span>
        {hint && <span className="mt-1 block text-xs leading-relaxed text-dim">{hint}</span>}
      </span>
    </label>
  );
}
