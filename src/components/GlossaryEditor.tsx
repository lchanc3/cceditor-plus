import { ChevronDown, Lock, Trash2, Unlock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { TermReview } from '../ai';
import type { GlossaryTerm, ScriptSlip, TermKind, TermUsage, TranslationMeta } from '../glossary';
import { isDecided } from '../glossary';
import {
  CAST_KEY,
  DECIDE_KEY,
  EXTRACT_KEY,
  REVIEW_KEY,
  TaskProgress,
  TaskStatus,
} from '../hooks/useGlossaryTasks';
import { cn } from '../lib/utils';
import { CastField } from './CastField';
import { Banner, EmptyHint, TaskButton } from './ui';

const KIND_LABELS: Record<TermKind, string> = {
  person: '人物',
  place: '地點',
  org: '組織',
  item: '物品',
  title: '稱謂',
  concept: '概念',
  other: '其他',
};

/** Where a translation came from, which is also what a later AI pass may not overwrite. */
const ORIGIN_LABELS: Record<GlossaryTerm['origin'], string> = {
  'lore-key': '世界書',
  name: '角色名',
  ai: 'AI',
  manual: '手動',
  import: '匯入',
};

export function GlossaryEditor({
  meta,
  usage,
  conflicts,
  scriptSlips,
  unapplied,
  reviews,
  reviewNotice,
  hasLorebook,
  status,
  errors,
  progress,
  onSeed,
  onExtract,
  onDecide,
  onReview,
  onTakeReview,
  onDismissReview,
  onCancel,
  onPatch,
  onAdd,
  onRemove,
  onClear,
  onStyleNotes,
  onCast,
  onDescribeCast,
  castNotice,
  onImport,
  onExport,
  onApplyKeys,
  keysNotice,
  onJump,
}: {
  meta: TranslationMeta;
  usage: TermUsage[];
  conflicts: { target: string; sources: string[] }[];
  /** Decided translations that contain a simplified character. */
  scriptSlips: ScriptSlip[];
  /** Terms a finished translation did not honour, by term source. */
  unapplied: ReadonlySet<string>;
  /** Open findings from the review pass, by term source. */
  reviews: Map<string, TermReview>;
  /** What the last review run concluded, including that it found nothing. */
  reviewNotice: string;
  /** Without one there are no keys to bring in, or to give a translation. */
  hasLorebook: boolean;
  status: Record<string, TaskStatus>;
  errors: Record<string, string>;
  progress: Record<string, TaskProgress>;
  onSeed: () => void;
  onExtract: () => void;
  onDecide: () => void;
  onReview: () => void;
  onTakeReview: (index: number, suggestion: string) => void;
  onDismissReview: (source: string) => void;
  onCancel: (key: string) => void;
  onPatch: (index: number, patch: Partial<GlossaryTerm>) => void;
  onAdd: (source: string) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
  onStyleNotes: (notes: string) => void;
  onCast: (cast: string) => void;
  onDescribeCast: () => void;
  /** Said when the card was read and there was nobody to tell apart. */
  castNotice: string;
  onImport: (file: File) => void;
  onExport: () => void;
  /** Push the agreed translations into the lorebook keys, without retranslating. */
  onApplyKeys: () => void;
  keysNotice: string;
  onJump: (path: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [draft, setDraft] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const terms = meta.glossary;

  const undecided = useMemo(
    () => terms.filter((term) => !isDecided(term)).length,
    [terms],
  );
  const decided = terms.length - undecided;

  /**
   * What the review pass would actually look at. Locked terms are left out
   * because the pass skips them — which is also how somebody stops being asked
   * about a finding they disagree with.
   */
  const reviewable = useMemo(
    () =>
      terms.filter((term) => !term.locked && isDecided(term))
        .length,
    [terms],
  );

  // Filtering keeps the original index, because that is what every action takes.
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return usage
      .map((entry, index) => ({ ...entry, index }))
      .filter(({ term }) => {
        if (pendingOnly && isDecided(term)) return false;
        if (needle === '') return true;
        return (
          term.source.toLowerCase().includes(needle) ||
          term.target.toLowerCase().includes(needle) ||
          term.aliases.some((alias) => alias.toLowerCase().includes(needle))
        );
      });
  }, [usage, query, pendingOnly]);
  const slipped = useMemo(() => new Set(scriptSlips.map((slip) => slip.source)), [scriptSlips]);

  /**
   * How badly a term wants looking at. 0 is undecided — it contributes nothing
   * to a translation until somebody settles it. 1 is decided but questioned by
   * one of the checks, or by the review pass. 2 is everything else.
   */
  const attentionOf = useCallback(
    (term: GlossaryTerm): 0 | 1 | 2 => {
      if (!isDecided(term)) return 0;
      if (reviews.has(term.source) || slipped.has(term.source) || unapplied.has(term.source)) {
        return 1;
      }
      return 2;
    },
    [reviews, slipped, unapplied],
  );

  /**
   * The order rows are shown in — a snapshot, not a live sort.
   *
   * Sorting live would move a row out from under the cursor the instant a
   * translation was typed into it, which is the one thing a list edited in
   * place must never do. So the order is recomputed only while nothing inside
   * the list holds focus: on load, after a seed or an AI pass, and as soon as
   * the field being edited is left.
   *
   * Within the groups that need attention the tie-break is how often the term
   * occurs. A blank with fifty-seven occurrences is a different problem from a
   * blank with none, and a list that presents them as equals has not helped.
   * Terms with nothing wrong keep the order they were seeded in, since that
   * follows the lorebook and is easier to scan than any ranking.
   */
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState<number[]>([]);

  const ranked = useMemo(
    () =>
      [...rows]
        .sort((a, b) => {
          const rank = attentionOf(a.term);
          const byAttention = rank - attentionOf(b.term);
          if (byAttention !== 0) return byAttention;
          return rank === 2 ? a.index - b.index : b.total - a.total;
        })
        .map((row) => row.index),
    [rows, attentionOf],
  );

  useEffect(() => {
    if (!editing) setOrder(ranked);
  }, [editing, ranked]);

  const shown = useMemo(() => {
    const at = new Map(order.map((index, position) => [index, position]));
    return [...rows].sort((a, b) => (at.get(a.index) ?? Infinity) - (at.get(b.index) ?? Infinity));
  }, [rows, order]);


  const commitDraft = () => {
    if (draft.trim()) onAdd(draft.trim());
    setDraft('');
  };

  return (
    <div className="space-y-5">
      <header className="space-y-4">
        <div>
          <h2 className="text-xl font-medium lg:text-[1.375rem]">詞彙</h2>
          <p className="mt-1 text-sm text-dim">
            這裡的譯名每次翻譯都會用到，讓整張卡用同一個名字。它跟著卡片一起存，下次開同一張卡還在。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasLorebook && (
            <button onClick={onSeed} className="btn-ghost">
              從世界書帶入
            </button>
          )}
          <TaskButton
            status={status[EXTRACT_KEY]}
            onStart={onExtract}
            onCancel={() => onCancel(EXTRACT_KEY)}
            label="AI 掃描專有名詞"
            className="btn-ghost"
          />
          <TaskButton
            status={status[DECIDE_KEY]}
            onStart={onDecide}
            onCancel={() => onCancel(DECIDE_KEY)}
            label="AI 決定譯名"
            disabled={undecided === 0}
            className="btn-ghost"
          />
          <TaskButton
            status={status[REVIEW_KEY]}
            onStart={onReview}
            onCancel={() => onCancel(REVIEW_KEY)}
            label="AI 檢查譯名"
            disabled={reviewable === 0}
            className="btn-ghost"
          />
          <Progress
            progress={progress[EXTRACT_KEY] ?? progress[DECIDE_KEY] ?? progress[REVIEW_KEY]}
          />
        </div>

        {(reviewNotice || reviewable > 0) && (
          <p className="text-xs text-dim">
            {reviewNotice ||
              '「AI 檢查譯名」會挑出指錯東西或容易讀錯的譯名，要不要改由你決定。鎖住的詞不會檢查。'}
          </p>
        )}

        {hasLorebook && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <button onClick={onApplyKeys} disabled={decided === 0} className="btn-ghost">
                套用譯詞到世界書關鍵字
              </button>
              {keysNotice && <span className="text-sm">{keysNotice}</span>}
            </div>
            <p className="text-xs text-dim">
              世界書要靠關鍵字觸發，所以翻成中文後也需要中文關鍵字。翻譯時會自動加上，原本的都會留著；這顆按鈕是給已經翻好的卡補用的。
            </p>
          </div>
        )}
      </header>

      {[EXTRACT_KEY, DECIDE_KEY, REVIEW_KEY, CAST_KEY].map(
        (key) => errors[key] && <Banner key={key} tone="error">{errors[key]}</Banner>,
      )}

      {conflicts.length > 0 && (
        <Banner tone="warn">
          <div className="space-y-1">
            <p>以下譯名對應到多個原文，世界書關鍵字會變得無法區分：</p>
            {conflicts.map((conflict) => (
              <p key={conflict.target}>
                <strong>{conflict.target}</strong> ← {conflict.sources.join('、')}
              </p>
            ))}
          </div>
        </Banner>
      )}

      {scriptSlips.length > 0 && (
        <Banner tone="warn">
          <div className="space-y-1">
            <p>
              以下譯名裡有簡體字。譯名會被釘進每一次翻譯，也會成為世界書關鍵字，所以錯字會跟著擴散出去。刻意用的古字可以不用理會：
            </p>
            {scriptSlips.map((slip) => (
              <p key={slip.source}>
                {slip.source} → <strong>{slip.target}</strong>
                <span>
                  （{slip.found.map((bad) => `${bad.had} 應為 ${bad.wanted}`).join('、')}）
                </span>
              </p>
            ))}
          </div>
        </Banner>
      )}

      <CastField
        value={meta.cast}
        onChange={onCast}
        hint={castNotice || '性別、年齡、誰大誰小、怎麼互相稱呼。每次翻譯都會一起送給 AI；名字照原文寫。'}
        action={
          <TaskButton
            status={status[CAST_KEY]}
            onStart={onDescribeCast}
            onCancel={() => onCancel(CAST_KEY)}
            label="AI 整理"
          />
        }
      />

      <div>
        <label className="label" htmlFor="style-notes">
          文風要求
        </label>
        <textarea
          id="style-notes"
          rows={2}
          value={meta.styleNotes}
          onChange={(event) => onStyleNotes(event.target.value)}
          placeholder="例如：第二人稱用「你」不用「您」；長老稱主角為「孩子」；旁白用書面語。"
          className="field resize-y text-sm leading-relaxed"
        />
        <p className="mt-1 text-xs text-dim">
          語氣和人稱的要求寫在這裡，每次翻譯都會一起送給 AI。
        </p>
      </div>

      {terms.length === 0 ? (
        <EmptyHint>
          還沒有任何詞彙。按「AI 掃描專有名詞」讓 AI 把卡片裡的人名、地名找出來，或在下面自己加。
        </EmptyHint>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜尋原文或譯名…"
              className="field min-w-40 flex-1 text-sm"
            />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={pendingOnly}
                onChange={(event) => setPendingOnly(event.target.checked)}
                className="size-4.5 accent-accent"
              />
              只看還沒決定的（{undecided}）
            </label>
          </div>

          {rows.length === 0 ? (
            <EmptyHint>沒有符合條件的詞彙。</EmptyHint>
          ) : (
            <ul
              className="space-y-2"
              onFocusCapture={() => setEditing(true)}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false);
              }}
            >
              {shown.map(({ term, hits, total, entryTitle, snippet, index }) => (
                <TermRow
                  key={`${term.source}-${index}`}
                  term={term}
                  hits={hits}
                  total={total}
                  entryTitle={entryTitle}
                  snippet={snippet}
                  unapplied={unapplied.has(term.source)}
                  slipped={slipped.has(term.source)}
                  review={reviews.get(term.source)}
                  attention={attentionOf(term)}
                  onPatch={(patch) => onPatch(index, patch)}
                  onRemove={() => onRemove(index)}
                  onTakeReview={(suggestion) => onTakeReview(index, suggestion)}
                  onDismissReview={() => onDismissReview(term.source)}
                  onJump={onJump}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitDraft();
            }
          }}
          onBlur={commitDraft}
          placeholder="自己加一個詞"
          className="field min-w-40 flex-1 basis-full text-sm sm:basis-0"
        />
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onImport(file);
            // Reset so re-picking the same file fires again.
            event.target.value = '';
          }}
        />
        <button onClick={() => fileInput.current?.click()} className="btn-quiet">
          匯入
        </button>
        <button onClick={onExport} disabled={terms.length === 0} className="btn-quiet">
          匯出
        </button>
        <button
          onClick={onClear}
          disabled={terms.length === 0}
          className="btn-quiet text-danger"
        >
          清空
        </button>
      </div>
    </div>
  );
}

function Progress({ progress }: { progress: TaskProgress | undefined }) {
  if (!progress) return null;
  return (
    <span className="text-xs text-dim tabular-nums">
      {progress.done} / {progress.total}
    </span>
  );
}

/**
 * Typed as one line and kept as a list.
 *
 * The line is only split once it is left. Split at every key, the separator just
 * typed is already gone by the next one, and "the Elder, Elders" cannot be typed
 * at all.
 */
function Aliases({
  aliases,
  onChange,
}: {
  aliases: string[];
  onChange: (aliases: string[]) => void;
}) {
  const [text, setText] = useState<string | null>(null);

  const commit = () => {
    if (text === null) return;
    setText(null);
    onChange(splitAliases(text));
  };

  return (
    <label>
      <span className="label">別名（用逗號分開）</span>
      <input
        className="field text-sm"
        value={text ?? aliases.join(', ')}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit();
        }}
        placeholder="the Elder, Elders"
      />
    </label>
  );
}

const splitAliases = (text: string): string[] =>
  text
    .split(/[,，、]/)
    .map((alias) => alias.trim())
    .filter((alias) => alias !== '');

function TermRow({
  term,
  hits,
  total,
  entryTitle,
  snippet,
  unapplied,
  slipped,
  review,
  attention,
  onPatch,
  onRemove,
  onTakeReview,
  onDismissReview,
  onJump,
}: {
  term: GlossaryTerm;
  hits: { path: string; label: string; count: number }[];
  total: number;
  /** The entry this term keys and the first place it is used — what the model was told. */
  entryTitle: string | undefined;
  snippet: string | undefined;
  unapplied: boolean;
  /** The translation contains a simplified character. */
  slipped: boolean;
  /** What the review pass said about this name, while it still applies. */
  review: TermReview | undefined;
  /** 0 undecided, 1 questioned, 2 fine — what the row is tinted by. */
  attention: 0 | 1 | 2;
  onPatch: (patch: Partial<GlossaryTerm>) => void;
  onRemove: () => void;
  onTakeReview: (suggestion: string) => void;
  onDismissReview: () => void;
  onJump: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <li
      className={cn(
        'rounded-lg p-3',
        attention === 0
          ? 'bg-warn-soft/60'
          : attention === 1
            ? 'border border-warn bg-surface'
            : 'bg-page',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-32 flex-1 basis-full truncate font-medium sm:basis-0" title={term.source}>
          {term.source}
        </span>

        <input
          value={term.keepOriginal ? '' : term.target}
          onChange={(event) => onPatch({ target: event.target.value })}
          disabled={term.locked || term.keepOriginal}
          placeholder={term.keepOriginal ? '保留原文' : '譯名'}
          className="field min-w-32 flex-1 text-sm disabled:opacity-50"
        />

        <button
          onClick={() => onPatch({ locked: !term.locked })}
          className={cn('btn-quiet px-2', !term.locked && 'text-dim')}
          aria-pressed={term.locked}
          title={term.locked ? '已鎖定，AI 不會更動' : '鎖定後 AI 不會更動'}
        >
          {term.locked ? <Lock className="size-4" /> : <Unlock className="size-4" />}
          <span className="sr-only">鎖定</span>
        </button>
        <button
          onClick={() => setOpen((value) => !value)}
          className="btn-quiet px-2 text-dim"
          aria-expanded={open}
          aria-label="展開細節"
        >
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        </button>
        <button onClick={onRemove} className="btn-quiet px-2 text-dim" aria-label="刪除詞彙">
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-dim">
        <span>{ORIGIN_LABELS[term.origin]}</span>
        <span>{KIND_LABELS[term.kind]}</span>
        <span className="tabular-nums">{total} 處</span>
        {entryTitle && (
          <span className="truncate text-dim" title={`這個詞是「${entryTitle}」這條世界書的關鍵字`}>
            {entryTitle}
          </span>
        )}
        {slipped && (
          <span className="font-medium text-warn" title="譯名裡有簡體字">
            簡體
          </span>
        )}
        {unapplied && (
          <span className="font-medium text-warn" title="上一次翻譯的結果裡沒有出現這個譯名">
            未套用
          </span>
        )}
      </div>

      {/*
        Shown in the row rather than collected into a list at the top: taking a
        suggestion means changing this term's translation, and a finding parked
        somewhere else would make the reader find the row first. The ranking
        already floats the questioned rows up here.
      */}
      {review && (
        <div className="mt-2.5 rounded-md bg-warn-soft p-3 text-sm text-on-warn-soft">
          <p>
            {review.current === '' ? '這個詞現在保留原文，建議譯成 ' : '建議改成 '}
            <strong>{review.suggestion}</strong>
          </p>
          {review.reason && <p className="mt-1">{review.reason}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={() => onTakeReview(review.suggestion)}
              className="btn-base bg-warn text-white"
            >
              採用
            </button>
            {/* No `title` here: it shadows the visible label as the button's
                accessible name, and what it would have said — that locking is
                what silences a finding for good — the header already says. */}
            <button onClick={onDismissReview} className="btn-base border border-warn">
              忽略
            </button>
          </div>
        </div>
      )}

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">類型</label>
              <select
                className="field text-sm"
                value={term.kind}
                onChange={(event) => onPatch({ kind: event.target.value as TermKind })}
              >
                {Object.entries(KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Aliases aliases={term.aliases} onChange={(aliases) => onPatch({ aliases })} />
            </div>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={term.keepOriginal}
              onChange={(event) => onPatch({ keepOriginal: event.target.checked })}
              className="size-4.5 accent-accent"
            />
            保留原文，不要翻譯
          </label>

          {/*
            The line the naming pass was given about this term, shown to the
            person who has to decide whether to trust what came back. Judging
            `parasite => 寄生體` against `parasite => 寄生蟲` takes the card in
            your head otherwise, and nobody reading a 150-term list has that.
          */}
          {snippet && (
            <div>
              <span className="label">出現於</span>
              <p className="rounded-md bg-surface px-3 py-2 text-xs leading-relaxed text-dim">
                {snippet}
              </p>
            </div>
          )}

          <div>
            <span className="label">出現位置</span>
            {hits.length === 0 ? (
              <p className="text-xs text-dim">
                內文中沒有出現。世界書關鍵字本身不計入，所以剛帶入的詞可能是 0 處。
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {hits.map((hit) => (
                  <button
                    key={hit.path}
                    onClick={() => onJump(hit.path)}
                    className="btn-quiet min-h-9 border border-line bg-surface text-xs"
                    title={hit.path}
                  >
                    {hit.label}
                    <span className="ml-1 text-dim tabular-nums">×{hit.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
