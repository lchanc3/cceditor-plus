import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  CardModel,
  ExportSpec,
  SPEC_LABELS,
  buildCardJson,
  buildCardPng,
  suggestFilename,
  withExportTimestamps,
} from '../card';
import {
  clearTranslationMeta,
  hasTranslationMeta,
  readTranslationMeta,
  writeTranslationMeta,
} from '../glossary';
import { downloadBytes, downloadText } from '../lib/download';
import { cn } from '../lib/utils';
import { Banner, Modal } from './ui';

const SPEC_ORDER: ExportSpec[] = ['max', 'v3', 'v2', 'v1'];

const SPEC_NOTES: Record<ExportSpec, string> = {
  max: '同時具備 V1 的扁平欄位與 V3 的 spec/data 結構，任何版本的讀取器都吃得下。不確定就選這個。',
  v3: '最新規格，保留 assets、暱稱、群組開場白等 V3 專屬欄位。',
  v2: '相容性最廣的傳統格式，會捨棄 V3 專屬欄位。',
  v1: '僅 6 個基本欄位，會捨棄世界書、其他開場白與所有中繼資料。',
};

export function ExportDialog({
  open,
  model,
  imageBytes,
  translating,
  onExported,
  onClose,
}: {
  open: boolean;
  model: CardModel;
  imageBytes: Uint8Array | null;
  /** Sections still being translated, which an export now would leave as they were. */
  translating: number;
  /** There is a file of the whole card now. */
  onExported: () => void;
  onClose: () => void;
}) {
  const [spec, setSpec] = useState<ExportSpec>('max');
  const [includeGlossary, setIncludeGlossary] = useState(true);
  const [error, setError] = useState('');

  const glossaryOnCard = hasTranslationMeta(model.fields);

  // Timestamps are stamped once per export so both formats agree.
  const stamped = useMemo(() => {
    const base = withExportTimestamps(model);
    if (!glossaryOnCard) return base;

    const withExtensions = (extensions: Record<string, unknown>) => ({
      ...base,
      fields: { ...base.fields, extensions },
    });

    if (!includeGlossary) return withExtensions(clearTranslationMeta(base.fields));

    const meta = readTranslationMeta(base.fields);
    if (!meta) return base;
    // Stamped here rather than in the reducer, alongside the card's own export
    // timestamps, so editing stays deterministic.
    return withExtensions(
      writeTranslationMeta(base.fields, { ...meta, updatedAt: Math.floor(Date.now() / 1000) }),
    );
  }, [glossaryOnCard, includeGlossary, model]);

  const exportJson = () => {
    try {
      downloadText(buildCardJson(stamped, spec), suggestFilename(stamped, 'json'));
      // V1 has room for six fields, so most of the card is still only here.
      if (spec !== 'v1') onExported();
      onClose();
    } catch (exportError) {
      setError((exportError as Error).message);
    }
  };

  const exportPng = () => {
    if (!imageBytes) {
      setError('這張卡沒有圖片。請先按卡圖的位置選一張 PNG，或改成匯出 JSON。');
      return;
    }
    try {
      // The PNG always carries both chara (V2) and ccv3 (V3), regardless of the
      // spec chosen above — that choice only affects the JSON output.
      downloadBytes(buildCardPng(stamped, imageBytes), suggestFilename(stamped, 'png'));
      onExported();
      onClose();
    } catch (exportError) {
      setError((exportError as Error).message);
    }
  };

  return (
    <Modal
      open={open}
      title="匯出"
      onClose={onClose}
      footer={
        <>
          <button onClick={exportJson} className="btn-ghost">
            下載 JSON
          </button>
          <button onClick={exportPng} disabled={!imageBytes} className="btn-primary">
            下載 PNG
          </button>
        </>
      }
    >
      {translating > 0 && (
        <Banner tone="warn">
          翻譯還在進行，還有 <span className="tabular-nums">{translating}</span>{' '}
          段沒翻完。現在匯出的話，這幾段會是目前的內容；要完整的卡片請等翻譯結束。
        </Banner>
      )}
      {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

      {glossaryOnCard && (
        <div className="space-y-2">
          <label
            className={cn(
              'flex gap-3 rounded-lg bg-page p-3',
              spec === 'v1' ? 'opacity-60' : 'state',
            )}
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4.5 shrink-0 accent-accent"
              checked={includeGlossary}
              disabled={spec === 'v1'}
              onChange={(event) => setIncludeGlossary(event.target.checked)}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">把詞彙存進卡片</span>
              <span className="mt-1 block text-xs leading-relaxed text-dim">
                譯名會跟著卡片走，下次用 CCEditor+ 打開就還在。聊天時不會用到，也不會影響角色。
              </span>
            </span>
          </label>

          {spec === 'v1' && (
            <Banner tone="warn">
              V1 格式的 JSON 放不下詞彙。PNG 不受影響。
            </Banner>
          )}
        </div>
      )}

      {!imageBytes && (
        <p className="text-sm text-dim">這張卡沒有圖片，所以只能下載 JSON。按卡圖的位置可以選一張。</p>
      )}

      <details className="group">
        <summary className="state flex min-h-11 list-none items-center justify-between gap-2 rounded-lg text-sm text-accent">
          JSON 的格式：{SPEC_LABELS[spec]}
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <p className="mb-3 text-xs text-dim">
          只影響 JSON。PNG 會同時寫入新舊兩種格式，哪個軟體都讀得到。
        </p>
        <fieldset className="space-y-2">
          <legend className="sr-only">JSON 的格式</legend>
          {SPEC_ORDER.map((option) => (
            <label
              key={option}
              className={cn(
                'state flex gap-3 rounded-lg p-3',
                spec === option ? 'bg-accent-soft/60' : 'bg-page',
              )}
            >
              <input
                type="radio"
                name="export-spec"
                className="mt-0.5 size-4.5 shrink-0 accent-accent"
                checked={spec === option}
                onChange={() => setSpec(option)}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{SPEC_LABELS[option]}</span>
                <span className="mt-1 block text-xs leading-relaxed text-dim">{SPEC_NOTES[option]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </details>
    </Modal>
  );
}
