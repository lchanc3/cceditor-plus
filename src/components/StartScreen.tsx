import { useCallback, useEffect, useRef, useState } from 'react';

import { createEmptyCard, readCardFile } from '../card';
import { Draft, clearDraft, loadDraft } from '../lib/draft';
import { CardState, openCard, reopenDraft } from '../state/cardStore';
import { Dropzone } from './Dropzone';
import { Footer } from './Footer';
import { CompactHeader, WideHeader } from './Header';
import { Banner } from './ui';

/** Where a card comes from: a file, a draft that was never exported, or nothing. */
export function StartScreen({
  wide,
  onOpen,
  onSettings,
}: {
  wide: boolean;
  onOpen: (card: CardState) => void;
  onSettings: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  /** Still the page on screen. A file read too slowly must not replace the card opened since. */
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // Read again each time this page comes up, so it offers what is really there.
  useEffect(() => {
    void loadDraft().then(setDraft);
  }, []);

  const openFile = useCallback(
    async (file: File) => {
      setBusy(true);
      setError('');
      try {
        const card = openCard(await readCardFile(file));
        if (here.current) onOpen(card);
      } catch (readError) {
        setError((readError as Error).message || '無法讀取這個檔案。');
      } finally {
        setBusy(false);
      }
    },
    [onOpen],
  );

  const Header = wide ? WideHeader : CompactHeader;

  return (
    <div className="flex min-h-dvh flex-col">
      <Header items={[{ label: '設定', onSelect: onSettings }]} />

      <main className="mx-auto w-full max-w-[84rem] flex-1 px-4 py-6 lg:px-8">
        <div className="mx-auto max-w-xl">
          <div className="space-y-3 pb-5 empty:hidden">
            {error && (
              <Banner tone="error" onDismiss={() => setError('')}>
                {error}
              </Banner>
            )}

            {draft && (
              <Banner tone="info">
                <p>
                  上次編輯的「{draft.model.fields.name || '未命名角色'}」
                  {draft.exported ? '已經匯出，還可以接著編輯。' : '還沒匯出。'}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button onClick={() => onOpen(reopenDraft(draft))} className="btn-primary">
                    繼續編輯
                  </button>
                  <button
                    onClick={() => {
                      void clearDraft();
                      setDraft(null);
                    }}
                    className="btn-quiet"
                  >
                    捨棄
                  </button>
                </div>
              </Banner>
            )}
          </div>

          <Dropzone
            busy={busy}
            onFile={openFile}
            onBlank={() => onOpen(openCard({ model: createEmptyCard() }))}
          />
        </div>
      </main>

      <Footer />
    </div>
  );
}
