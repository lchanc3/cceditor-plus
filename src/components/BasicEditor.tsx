import { Plus, X } from 'lucide-react';
import { useState } from 'react';

import type { CardFields, CardModel, CardOrigin } from '../card';
import { EditableField, splitKeys } from '../state/cardStore';
import type { SectionId } from '../state/sections';
import { CardFacts, NameNotes } from './CardIdentity';
import { SectionButtons, SectionControls } from './ui';

/** What the card says about itself, and none of it reaches the chat. */
export function BasicEditor({
  model,
  origin,
  controls,
  narrow,
  onChange,
}: {
  model: CardModel;
  origin: CardOrigin | null;
  controls: (id: SectionId) => SectionControls;
  /** What a wide screen shows beside the picture has to go somewhere, and this is it. */
  narrow: boolean;
  onChange: <K extends EditableField>(key: K, value: CardFields[K]) => void;
}) {
  const { fields } = model;
  const nickname = fields.nickname ?? '';
  const ofNickname = controls('nickname');

  return (
    <div className="space-y-7">
      <h2 className="text-xl font-medium lg:text-[1.375rem]">卡片資料</h2>

      {narrow && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <div className="min-w-0">
              <span className="label mb-0">角色名稱</span>
              <p className="truncate text-lg font-medium">{fields.name || '未命名角色'}</p>
            </div>
            <SectionButtons controls={controls('name')} empty={fields.name.trim() === ''} />
          </div>
          <NameNotes controls={controls('name')} />
        </section>
      )}

      <TagEditor tags={fields.tags} onChange={(tags) => onChange('tags', tags)} />

      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <label>
          <span className="label">作者</span>
          <input
            className="field"
            value={fields.creator}
            onChange={(event) => onChange('creator', event.target.value)}
            placeholder="未填寫"
          />
        </label>
        <label>
          <span className="label">版本</span>
          <input
            className="field"
            value={fields.character_version}
            onChange={(event) => onChange('character_version', event.target.value)}
            placeholder="1.0"
          />
        </label>
        <div className="sm:col-span-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label className="label mb-0" htmlFor="nickname">
              暱稱（只有 V3 的卡用得到）
            </label>
            {/* Most cards have none, and a button for nothing is only in the way. */}
            {(nickname.trim() !== '' || ofNickname.texts) && (
              <SectionButtons controls={ofNickname} empty={nickname.trim() === ''} />
            )}
          </div>
          <input
            id="nickname"
            className="field scroll-mt-40"
            value={nickname}
            onChange={(event) => onChange('nickname', event.target.value)}
            placeholder="選填"
          />
          <NameNotes controls={ofNickname} />
        </div>
      </div>

      {narrow && (
        <div className="border-t border-line pt-5">
          <CardFacts model={model} origin={origin} />
        </div>
      )}
    </div>
  );
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState('');

  const commit = () => {
    const added = splitKeys(draft).filter((tag) => !tags.includes(tag));
    if (added.length > 0) onChange([...tags, ...added]);
    setDraft('');
  };

  return (
    <section className="space-y-3">
      <span className="label">標籤</span>
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {tags.map((tag, index) => (
          <span
            key={`${tag}-${index}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-bright bg-field py-1 pr-1 pl-3 text-sm"
          >
            {tag}
            <button
              onClick={() => onChange(tags.filter((_, i) => i !== index))}
              className="tap state -my-2 -mr-1 flex items-center justify-center rounded-md text-dim"
              aria-label={`移除標籤 ${tag}`}
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          className="field flex-1 text-sm"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
          placeholder="新增標籤，可用逗號分開"
        />
        <button onClick={commit} disabled={draft.trim() === ''} className="btn-ghost px-3">
          <Plus className="size-4" />
          <span className="sr-only">新增標籤</span>
        </button>
      </div>
    </section>
  );
}
