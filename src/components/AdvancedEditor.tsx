import { Plus, X } from 'lucide-react';
import { useState } from 'react';

import { CardFields, depthPromptOf } from '../card';
import { EditableField, splitKeys } from '../state/cardStore';
import type { SectionId } from '../state/sections';
import { SectionPane } from './SectionPane';
import type { SectionControls } from './ui';

type Extensions = CardFields['extensions'];

/**
 * The V2/V3 fields the old editor had no UI for at all. They were preserved on
 * import but there was no way to see or change them.
 */
export function AdvancedEditor({
  fields,
  controls,
  onChange,
  onEditExtensions,
  onAddDepthPrompt,
  onAddLorebook,
}: {
  fields: CardFields;
  controls: (id: SectionId) => SectionControls;
  onChange: <K extends EditableField>(key: K, value: CardFields[K]) => void;
  /** What the raw box was changed to, and what it said when the change began. */
  onEditExtensions: (from: Extensions, to: Extensions) => void;
  onAddDepthPrompt: () => void;
  onAddLorebook: () => void;
}) {
  return (
    <div className="space-y-8">
      <h2 className="text-xl font-medium lg:text-[1.375rem]">進階</h2>

      <SectionPane
        id="system-prompt"
        title="系統提示"
        placeholder="會覆蓋前端的預設主提示詞。留空表示不覆蓋。"
        value={fields.system_prompt}
        controls={controls('system_prompt')}
        onChange={(value) => onChange('system_prompt', value)}
      />

      <SectionPane
        id="post-history"
        title="歷史後指示"
        placeholder="插入在對話歷史之後，通常用來強化角色一致性（Jailbreak 欄位）。"
        value={fields.post_history_instructions}
        controls={controls('post_history_instructions')}
        onChange={(value) => onChange('post_history_instructions', value)}
      />

      {/* With one on the card these have a tab of their own, and this is how to get one. */}
      <Missing
        there={depthPromptOf(fields).prompt.trim() !== ''}
        label="深度指令"
        hint="聊天時插進對話、影響角色反應的指令。"
        onAdd={onAddDepthPrompt}
      />
      <Missing
        there={(fields.character_book?.entries.length ?? 0) > 0}
        label="世界書"
        hint="對話提到關鍵字時才帶進去的設定。"
        onAdd={onAddLorebook}
      />

      <section className="space-y-3">
        <span className="label">群組專用開場白（V3）</span>
        <p className="-mt-1 text-xs text-dim">只有在群組聊天中才會出現的開場白。</p>
        {fields.group_only_greetings.map((greeting, index) => (
          <div key={index} className="flex gap-2">
            <textarea
              rows={2}
              className="field flex-1 resize-y text-sm"
              value={greeting}
              onChange={(event) => {
                const next = [...fields.group_only_greetings];
                next[index] = event.target.value;
                onChange('group_only_greetings', next);
              }}
            />
            <button
              onClick={() =>
                onChange(
                  'group_only_greetings',
                  fields.group_only_greetings.filter((_, i) => i !== index),
                )
              }
              className="btn-quiet self-start px-2 text-dim"
              aria-label="移除"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        <button
          onClick={() => onChange('group_only_greetings', [...fields.group_only_greetings, ''])}
          className="btn-ghost px-3 text-sm"
        >
          <Plus className="size-4" />
          新增群組開場白
        </button>
      </section>

      <ListField
        label="來源 (source, V3)"
        hint="這張卡的原始出處網址，可填多筆。"
        values={fields.source ?? []}
        placeholder="https://…"
        onChange={(values) => onChange('source', values)}
      />

      <section className="space-y-2">
        <span className="label">擴充欄位 (extensions)</span>
        <p className="text-xs text-dim">
          前端專屬設定，例如 talkativeness。內容原樣保留，除非你在這裡改動。
        </p>
        <JsonField value={fields.extensions} onEdit={onEditExtensions} />
      </section>
    </div>
  );
}

function Missing({
  there,
  label,
  hint,
  onAdd,
}: {
  there: boolean;
  label: string;
  hint: string;
  onAdd: () => void;
}) {
  if (there) return null;
  return (
    <section className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <span className="label mb-0">{label}</span>
        <p className="text-xs text-dim">{hint}</p>
      </div>
      <button onClick={onAdd} className="btn-ghost">
        <Plus className="size-4" />
        新增{label}
      </button>
    </section>
  );
}

function ListField({
  label,
  hint,
  values,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  values: string[];
  placeholder?: string;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  const commit = () => {
    const added = splitKeys(draft).filter((value) => !values.includes(value));
    if (added.length > 0) onChange([...values, ...added]);
    setDraft('');
  };

  return (
    <section className="space-y-2">
      <span className="label">{label}</span>
      {hint && <p className="-mt-1 text-xs text-dim">{hint}</p>}
      <ul className="space-y-1.5">
        {values.map((value, index) => (
          <li key={index} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate rounded-md bg-page px-3 py-2">
              {value}
            </span>
            <button
              onClick={() => onChange(values.filter((_, i) => i !== index))}
              className="btn-quiet px-2 text-dim"
              aria-label="移除"
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          className="field flex-1 text-sm"
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
        />
        <button onClick={commit} disabled={draft.trim() === ''} className="btn-ghost px-3">
          <Plus className="size-4" />
          <span className="sr-only">新增</span>
        </button>
      </div>
    </section>
  );
}

/** Edits a raw JSON object, refusing to commit anything that will not parse. */
function JsonField({
  value,
  onEdit,
}: {
  value: Extensions;
  onEdit: (from: Extensions, to: Extensions) => void;
}) {
  /** What is being typed, and what it started from. Null while the card is what shows. */
  const [draft, setDraft] = useState<{ text: string; from: Extensions } | null>(null);
  const [error, setError] = useState('');

  return (
    <div className="space-y-2">
      <textarea
        rows={8}
        spellCheck={false}
        className="field resize-y font-mono text-sm leading-relaxed"
        value={draft?.text ?? JSON.stringify(value, null, 2)}
        onChange={(event) => setDraft({ text: event.target.value, from: draft?.from ?? value })}
        onBlur={() => {
          if (!draft) return;
          try {
            const parsed = JSON.parse(draft.text || '{}');
            if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
              setError('必須是一個 JSON 物件。');
              return;
            }
            setError('');
            setDraft(null);
            onEdit(draft.from, parsed as Extensions);
          } catch (parseError) {
            setError(`JSON 格式錯誤：${(parseError as Error).message}`);
          }
        }}
      />
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
