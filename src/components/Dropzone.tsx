import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';

import { cn } from '../lib/utils';
import { Spinner } from './ui';

export function Dropzone({
  busy,
  onFile,
  onBlank,
}: {
  busy: boolean;
  onFile: (file: File) => void;
  onBlank: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          handleFiles(event.dataTransfer.files);
        }}
        className={cn(
          'rounded-xl border-2 border-dashed bg-surface',
          dragging ? 'border-accent bg-accent-soft' : 'border-line-bright',
          busy && 'pointer-events-none opacity-60',
        )}
      >
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="state flex w-full flex-col items-center gap-3 rounded-xl px-6 py-12 text-center sm:py-16"
        >
          {busy ? (
            <Spinner className="size-8 text-accent" />
          ) : (
            <Upload className="size-8 text-accent" />
          )}
          <span className="text-2xl">開啟角色卡</span>
          <span className="text-sm text-dim">點一下選檔案，或把檔案拖進來。PNG 和 JSON 都可以。</span>
        </button>

        <input
          ref={inputRef}
          type="file"
          accept=".png,.json,image/png,application/json"
          className="hidden"
          onChange={(event) => {
            handleFiles(event.target.files);
            // Reset so picking the same file twice still fires a change event.
            event.target.value = '';
          }}
        />
      </div>

      <div className="flex justify-center">
        <button onClick={onBlank} className="btn-ghost">
          從空白卡片開始
        </button>
      </div>

      <p className="text-center text-sm text-dim">
        只有按下翻譯或 AI 的按鈕時，卡片的文字才會送到你自己設定的 AI 服務。
      </p>
    </div>
  );
}
