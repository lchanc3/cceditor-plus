import type { TaskStatus } from '../hooks/useGlossaryTasks';
import { CastField, NO_CAST } from './CastField';
import { Banner, Modal, Spinner } from './ui';

/**
 * The stop before a card's first translation: who is who, to be looked over.
 *
 * It never stands in the way. While the model is still reading, and when it has
 * failed, translating without it is one press.
 */
export function CastDialog({
  open,
  cast,
  status,
  error,
  onChange,
  onAsk,
  onStart,
  onClose,
}: {
  open: boolean;
  cast: string;
  status: TaskStatus | undefined;
  error: string | undefined;
  onChange: (cast: string) => void;
  onAsk: () => void;
  onStart: () => void;
  onClose: () => void;
}) {
  const reading = status === 'running';
  const failed = status === 'error';
  const blank = cast.trim() === '';

  return (
    <Modal
      open={open}
      title="先確認人物關係"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="btn-quiet">
            取消
          </button>
          {failed && (
            <button onClick={onAsk} className="btn-ghost">
              再試一次
            </button>
          )}
          <button onClick={onStart} className={reading ? 'btn-ghost' : 'btn-primary'}>
            {reading || (failed && blank) ? '略過，直接翻譯' : '開始翻譯'}
          </button>
        </>
      }
    >
      {reading ? (
        <p className="flex items-center gap-2 py-6 text-sm text-dim" role="status">
          <Spinner />
          AI 正在讀整張卡，整理誰是誰…
        </p>
      ) : (
        <>
          {failed && <Banner tone="error">{error}</Banner>}
          <p className="text-sm text-dim">
            {!blank
              ? '每一段翻譯都會照這份內容決定性別和稱謂。AI 可能會弄錯，請看一下誰大誰小。'
              : failed
                ? '可以再試一次、自己寫，或是先略過。'
                : `${NO_CAST}有要補充的可以自己寫。`}
          </p>
          <CastField
            value={cast}
            onChange={onChange}
            hint="名字照原文寫就好，譯名由「詞彙」決定。之後也能在「詞彙」修改。"
          />
        </>
      )}
    </Modal>
  );
}
