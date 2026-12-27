import { X } from 'lucide-react';
import { Fragment, ReactNode } from 'react';

import type { FailureReason, Outcome } from '../ai';
import { cn } from '../lib/utils';
import type { ReportedSection } from '../state/report';
import type { SectionId } from '../state/sections';

const FAILURE_LABELS: Record<FailureReason, string> = {
  filtered: '（內容過濾）',
  tooLong: '（超出長度）',
  throttled: '（限流）',
  error: '',
};

/** The five kinds, in the words CONTEXT.md gives them and the order they are read in. */
const KIND_LABELS: [Outcome['kind'], string][] = [
  ['done', '翻好了'],
  ['doubtful', '有疑慮'],
  ['echoed', '沒翻到'],
  ['failed', '失敗'],
  ['unreached', '沒輪到'],
];

/** The results of one kind, narrowed so that kind's own fields can be read. */
function ofKind<K extends Outcome['kind']>(results: ReportedSection[], kind: K) {
  return results.filter(
    (result): result is ReportedSection & { outcome: Extract<Outcome, { kind: K }> } =>
      result.outcome.kind === kind,
  );
}

/**
 * What the last translation run did.
 *
 * Everything is listed rather than thrown away, because partial success is the
 * normal outcome: character cards trip content filters routinely, and nineteen
 * good translations should not be lost to the twentieth. The retry button is
 * limited to the sections that have no translation to show for it — re-running
 * everything would spend tokens on the ones already finished.
 */
export function TranslateReport({
  sections: results,
  retryable,
  namingFailed,
  onRetry,
  onDismiss,
  onJump,
}: {
  sections: ReportedSection[];
  /** Those a bulk retry may touch, which is not quite all that have nothing to show. */
  retryable: SectionId[];
  /** Why some names were not settled before the text was translated. */
  namingFailed: string | undefined;
  onRetry: (ids: SectionId[]) => void;
  onDismiss: () => void;
  onJump: (id: SectionId) => void;
}) {
  const doubtful = ofKind(results, 'doubtful');
  const echoed = ofKind(results, 'echoed');
  const failed = ofKind(results, 'failed');
  const unreached = ofKind(results, 'unreached');

  const edited = unreached.filter((r) => r.outcome.reason === 'edited');
  const cancelled = unreached.some((r) => r.outcome.reason === 'cancelled');
  const stopped = unreached.some((r) => r.outcome.reason === 'stopped');

  const converted = results.reduce(
    (sum, { outcome }) => sum + ('converted' in outcome ? outcome.converted : 0),
    0,
  );

  const tone = failed.length > 0 ? 'error' : results.every((r) => r.outcome.kind === 'done') ? 'ok' : 'warn';
  const tones = {
    error: 'bg-danger-soft text-on-danger-soft',
    warn: 'bg-warn-soft text-on-warn-soft',
    ok: 'bg-accent-soft text-on-accent-soft',
  } as const;

  const counts = KIND_LABELS.map(([kind, label]) => [ofKind(results, kind).length, label] as const)
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count} 段${label}`);

  const link = ({ id, label }: ReportedSection) => (
    <button
      onClick={() => onJump(id)}
      className="cursor-pointer font-medium underline underline-offset-3"
    >
      {label}
    </button>
  );
  const section = (result: ReportedSection, children: ReactNode) => (
    <li key={result.id}>
      {link(result)}
      {children}
    </li>
  );

  return (
    <div className={cn('rounded-lg px-4 py-3 text-sm', tones[tone])}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-bold">
            {cancelled ? '翻譯已取消' : stopped ? '翻譯提前停止' : '翻譯完成'}：{counts.join('，')}
          </p>

          {converted > 0 && (
            <p>譯文裡混進的 {converted} 個簡體字已轉成繁體。</p>
          )}

          {cancelled && (
            <p>取消前翻完的段落已經寫入，其餘維持原樣。</p>
          )}

          {stopped && (
            <p>
              連續的錯誤看起來會影響每一段（金鑰、模型名稱或連線問題），因此提前停止，沒有把剩下的請求送出去。
            </p>
          )}

          {namingFailed && (
            <p>
              翻譯前的定名沒有全部完成：{namingFailed}
              少了譯名的詞由模型在各段自己翻，可能前後不一致，相關的世界書條目也只有原文關鍵字，
              讀者打譯文裡的詞不會觸發它們。到「詞彙」按「AI 決定譯名」，再按「套用譯詞到世界書關鍵字」，
              可以補上關鍵字；要讓譯文也一致，得重翻用到那些詞的段落。
            </p>
          )}

          {failed.some((r) => r.outcome.reason === 'throttled') && (
            <p>
              端點回報了速率限制。已自動放慢並重試，但配額是按時間窗計算的——過一分鐘再重試失敗的段落通常就會過。
              免費方案的每分鐘請求數很容易在長卡片上用完。
            </p>
          )}

          {failed.length + echoed.length + edited.length > 0 && (
            <ul className="space-y-1.5">
              {failed.map((result) =>
                section(
                  result,
                  <span>
                    {FAILURE_LABELS[result.outcome.reason]} — {result.outcome.message}
                  </span>,
                ),
              )}
              {echoed.map((result) =>
                section(
                  result,
                  <span> — 模型把原文原封退了回來，卡片維持原樣。</span>,
                ),
              )}
              {edited.map((result) =>
                section(
                  result,
                  <span> — 翻譯途中你改了這一段，所以保留你的內容。</span>,
                ),
              )}
            </ul>
          )}

          {doubtful.length > 0 && (
            <p>
              已經寫進卡片，但要你看一下：
              {doubtful.map((result, index) => (
                <Fragment key={result.id}>
                  {index > 0 && '、'}
                  {link(result)}
                </Fragment>
              ))}
            </p>
          )}

          {retryable.length > 0 && (
            <button onClick={() => onRetry(retryable)} className="btn-base border border-current">
              只重試這 {retryable.length} 段
            </button>
          )}
        </div>

        <button onClick={onDismiss} className="tap state -m-2.5 flex shrink-0 items-center justify-center rounded-lg">
          <X className="size-4" />
          <span className="sr-only">關閉</span>
        </button>
      </div>
    </div>
  );
}
