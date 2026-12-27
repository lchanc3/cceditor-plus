import { Modal } from './ui';

/**
 * Which text to translate, for a section whose translation was edited by hand.
 *
 * Polishing the wording and pasting in a new original look exactly alike from
 * here, and they want opposite things sent. Guessing wrong either way spends a
 * request on the wrong text, so this asks.
 */
export function RetranslateDialog({
  open,
  onClose,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (from: 'source' | 'current') => void;
}) {
  return (
    <Modal open={open} title="這段譯文你改過了" onClose={onClose}>
      <p className="text-sm text-dim">要拿哪一份去翻？</p>
      <button
        onClick={() => onChoose('source')}
        className="state block w-full rounded-lg bg-page p-4 text-left"
      >
        <span className="font-medium">從原文重翻</span>
        <span className="mt-1 block text-sm text-dim">
          重新翻譯當初的原文。你改過的這份會留在「上一版」，隨時可以換回來。
        </span>
      </button>
      <button
        onClick={() => onChoose('current')}
        className="state block w-full rounded-lg bg-page p-4 text-left"
      >
        <span className="font-medium">翻譯目前的內容</span>
        <span className="mt-1 block text-sm text-dim">
          適合你貼上了一段新的原文。目前這份會成為新的原文，舊的原文就不再保留。
        </span>
      </button>
    </Modal>
  );
}
