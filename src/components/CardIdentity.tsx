import { ImageIcon } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';

import type { CardModel, CardOrigin } from '../card';
import { cardSections } from '../glossary';
import { cn, formatCount } from '../lib/utils';
import { Banner, Doubts, SectionButtons, SectionControls } from './ui';

interface Identity {
  name: string;
  /** What the character was called before, once a new name has been typed in. */
  renamedFrom: string | null;
  imageBytes: Uint8Array | null;
  onNameChange: (value: string) => void;
  onReplaceImage: (file: File) => void;
}

/** The card in its own column: what it looks like, and who it is. */
export function CardColumn({
  controls,
  children,
  ...identity
}: Identity & {
  controls: SectionControls;
  /** What there is to do with the card as a whole. */
  children: ReactNode;
}) {
  return (
    <aside className="sticky top-22 space-y-3.5">
      <Picture {...identity} className="aspect-[2/3] max-h-[42dvh] w-full rounded-xl">
        <span className="absolute right-2 bottom-2 rounded-lg bg-surface px-3 py-1.5 text-xs font-medium">
          換圖
        </span>
      </Picture>
      <div>
        <div className="mb-1 flex min-h-11 flex-wrap items-center justify-between">
          <label className="label mb-0" htmlFor="card-name">
            角色名稱
          </label>
          <SectionButtons controls={controls} empty={identity.name.trim() === ''} />
        </div>
        <input
          id="card-name"
          className="field text-xl font-medium"
          value={identity.name}
          onChange={(event) => identity.onNameChange(event.target.value)}
          placeholder="未命名角色"
        />
        {identity.renamedFrom && (
          <p className="mt-1.5 text-xs text-dim">原名 {identity.renamedFrom}，內文會跟著改</p>
        )}
        <NameNotes controls={controls} />
      </div>
      {children}
    </aside>
  );
}

const SPEC_NAMES: Record<CardModel['sourceSpec'], string> = { v1: 'V1', v2: 'V2', v3: 'V3' };

const ORIGIN_NAMES: Record<CardOrigin, string> = {
  ccv3: 'PNG（ccv3）',
  chara: 'PNG（chara）',
  json: 'JSON',
};

/** Nice to know, and nothing to do anything about. */
export function CardFacts({
  model: { fields, sourceSpec },
  origin,
}: {
  model: CardModel;
  /** Left out when there is no file to name: a blank card, or a draft. */
  origin: CardOrigin | null;
}) {
  const facts = [
    ['格式', SPEC_NAMES[sourceSpec]],
    ...(origin ? [['讀取自', ORIGIN_NAMES[origin]]] : []),
    ['開場白', `${fields.alternate_greetings.length + 1} 則`],
    ['世界書', `${fields.character_book?.entries.length ?? 0} 條`],
    ['總字數', formatCount(cardSections(fields).reduce((sum, { text }) => sum + text.length, 0))],
  ];

  return (
    <dl className="space-y-1.5 text-xs text-dim">
      {facts.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3">
          <dt>{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What came of translating the name. */
export function NameNotes({ controls }: { controls: SectionControls }) {
  return (
    <div className="mt-2 space-y-2 empty:hidden">
      {controls.error && <Banner tone="error">{controls.error}</Banner>}
      <Doubts controls={controls} />
    </div>
  );
}

/** The same in a strip, for the top of a phone. */
export function CardStrip(identity: Identity) {
  return (
    <>
      <Picture {...identity} className="h-15 w-12 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <label htmlFor="card-name" className="block truncate text-xs text-dim">
          {identity.renamedFrom ? `原名 ${identity.renamedFrom}` : '角色名稱'}
        </label>
        <input
          id="card-name"
          className="h-10 w-full min-w-0 border-b border-line-bright bg-transparent text-xl font-medium outline-none focus:border-accent"
          value={identity.name}
          onChange={(event) => identity.onNameChange(event.target.value)}
          placeholder="未命名角色"
        />
      </div>
    </>
  );
}

function Picture({
  imageBytes,
  onReplaceImage,
  className,
  children,
}: Pick<Identity, 'imageBytes' | 'onReplaceImage'> & { className: string; children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!imageBytes) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(new Blob([imageBytes as BlobPart], { type: 'image/png' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [imageBytes]);

  return (
    <>
      <button
        onClick={() => input.current?.click()}
        aria-label="換圖"
        title="只更換圖片，不影響已編輯的內容"
        className={cn('state block overflow-hidden bg-line', className)}
      >
        {url ? (
          <img src={url} alt="" className="size-full object-cover object-top" />
        ) : (
          <span className="flex size-full items-center justify-center text-dim">
            <ImageIcon className="size-1/3 max-w-10" />
          </span>
        )}
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept=".png,image/png"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onReplaceImage(file);
          event.target.value = '';
        }}
      />
    </>
  );
}
