import { ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import type { Lorebook, LorebookEntry } from '../card';
import type { KeyField } from '../state/cardStore';
import { cn } from '../lib/utils';
import type { SectionId } from '../state/sections';
import { SectionPane } from './SectionPane';
import { EmptyHint, SectionControls } from './ui';

export function LorebookEditor({
  book,
  ids,
  controls,
  onPatchBook,
  onAdd,
  onRemove,
  onPatch,
  onAddKeys,
  onRemoveKey,
}: {
  book: Lorebook | undefined;
  /** Which entry each one is. */
  ids: SectionId[];
  controls: (id: SectionId) => SectionControls;
  onPatchBook: (patch: Partial<Omit<Lorebook, 'entries'>>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onPatch: (index: number, patch: Partial<LorebookEntry>) => void;
  onAddKeys: (index: number, field: KeyField, raw: string) => void;
  onRemoveKey: (index: number, field: KeyField, keyIndex: number) => void;
}) {
  const entries = book?.entries ?? [];

  return (
    <div className="space-y-8">
      <div>
        <label className="label" htmlFor="book-name">
          世界書名稱
        </label>
        <input
          id="book-name"
          className="field text-sm"
          value={book?.name ?? ''}
          onChange={(event) => onPatchBook({ name: event.target.value })}
          placeholder="選填"
        />
      </div>

      {entries.length === 0 && <EmptyHint>這張卡沒有內建世界書。</EmptyHint>}

      {entries.map((entry, index) => (
        <EntryPane
          key={ids[index]}
          index={index}
          entry={entry}
          controls={controls(ids[index])}
          onRemove={() => onRemove(index)}
          onPatch={(patch) => onPatch(index, patch)}
          onAddKeys={(field, raw) => onAddKeys(index, field, raw)}
          onRemoveKey={(field, keyIndex) => onRemoveKey(index, field, keyIndex)}
        />
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onAdd} className="btn-ghost">
          <Plus className="size-4" />
          新增條目
        </button>
        {entries.length > 0 && (
          <p className="text-xs text-dim">翻譯時會留著原本的關鍵字，另外加上譯詞。</p>
        )}
      </div>
    </div>
  );
}

function EntryPane({
  index,
  entry,
  controls,
  onRemove,
  onPatch,
  onAddKeys,
  onRemoveKey,
}: {
  index: number;
  entry: LorebookEntry;
  controls: SectionControls;
  onRemove: () => void;
  onPatch: (patch: Partial<LorebookEntry>) => void;
  onAddKeys: (field: KeyField, raw: string) => void;
  onRemoveKey: (field: KeyField, keyIndex: number) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <SectionPane
        id={`lore-${index}`}
        title={entry.comment?.trim() || `條目 ${index + 1}`}
        value={entry.content}
        controls={controls}
        onChange={(content) => onPatch({ content })}
        extra={
          <>
            <button
              onClick={() => setOpen((value) => !value)}
              className="btn-quiet px-2"
              aria-expanded={open}
              aria-label="進階設定"
            >
              <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
            </button>
            <button onClick={onRemove} className="btn-quiet px-2 text-danger" aria-label="刪除條目">
              <Trash2 className="size-4" />
            </button>
          </>
        }
        above={
          <div className="space-y-2">
            {open && (
              <div className="grid gap-3 rounded-lg bg-page p-3.5 sm:grid-cols-2">
                <label>
                  <span className="label">備註</span>
                  <input
                    className="field text-sm"
                    value={entry.comment ?? ''}
                    onChange={(event) => onPatch({ comment: event.target.value })}
                  />
                </label>
                <label>
                  <span className="label">插入順序</span>
                  <input
                    type="number"
                    className="field text-sm"
                    value={entry.insertion_order}
                    onChange={(event) => onPatch({ insertion_order: Number(event.target.value) || 0 })}
                  />
                </label>
                <label>
                  <span className="label">位置</span>
                  <select
                    className="field text-sm"
                    value={String(entry.position ?? 'before_char')}
                    onChange={(event) => onPatch({ position: event.target.value })}
                  >
                    <option value="before_char">角色描述之前</option>
                    <option value="after_char">角色描述之後</option>
                  </select>
                </label>
                <div className="flex flex-wrap items-end gap-x-5 text-sm">
                  <Check label="常駐" on={entry.constant ?? false} onChange={(constant) => onPatch({ constant })} />
                  <Check label="正規表示式" on={entry.use_regex} onChange={(use_regex) => onPatch({ use_regex })} />
                </div>
              </div>
            )}
            <KeyList
              label="關鍵字"
              keys={entry.keys}
              onAdd={(raw) => onAddKeys('keys', raw)}
              onRemove={(keyIndex) => onRemoveKey('keys', keyIndex)}
            />
            {(open || (entry.secondary_keys ?? []).length > 0) && (
              <KeyList
                label="次要關鍵字"
                dashed
                keys={entry.secondary_keys ?? []}
                onAdd={(raw) => onAddKeys('secondary_keys', raw)}
                onRemove={(keyIndex) => onRemoveKey('secondary_keys', keyIndex)}
              />
            )}
            <div className="text-sm">
              <Check label="啟用" on={entry.enabled} onChange={(enabled) => onPatch({ enabled })} />
            </div>
          </div>
        }
      />
    </div>
  );
}

function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4.5 accent-accent"
      />
      {label}
    </label>
  );
}

function KeyList({
  label,
  keys,
  dashed,
  onAdd,
  onRemove,
}: {
  label: string;
  keys: string[];
  dashed?: boolean;
  onAdd: (raw: string) => void;
  onRemove: (index: number) => void;
}) {
  const [draft, setDraft] = useState('');

  const commit = () => {
    if (draft.trim()) onAdd(draft);
    setDraft('');
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="shrink-0 text-xs font-medium text-dim">{label}</span>
      {keys.map((key, index) => (
        <span
          key={`${key}-${index}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-md border bg-surface py-1 pr-1 pl-3 text-sm',
            'border-line-bright',
            dashed && 'border-dashed',
          )}
        >
          {key}
          <button
            onClick={() => onRemove(index)}
            className="tap state -my-2 -mr-1 flex items-center justify-center rounded-md text-dim"
            aria-label={`移除 ${key}`}
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <input
        className="field min-w-32 flex-1 py-1.5 text-sm"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder="+ 新增（Enter）"
      />
    </div>
  );
}
