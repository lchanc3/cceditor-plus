import { useState } from 'react';

import type { DepthPrompt } from '../card';
import { SectionPane } from './SectionPane';
import { SectionControls, markOf } from './ui';

const ROLE_LABEL: Record<DepthPrompt['role'], string> = {
  system: '系統',
  user: '使用者',
  assistant: '角色',
};

export function DepthPromptEditor({
  prompt,
  depth,
  role,
  controls,
  onChange,
}: DepthPrompt & {
  controls: SectionControls;
  onChange: (patch: Partial<DepthPrompt>) => void;
}) {
  const [cleared, setCleared] = useState('');
  const there = prompt.trim() !== '';

  return (
    <div className="space-y-3">
      <SectionPane
        title="深度指令"
        value={prompt}
        placeholder="寫給模型看的指令，聊天時會插進對話。角色描述裡看不到它。"
        controls={controls}
        // It is not one of those the whole card is waiting for.
        mark={markOf({ ...controls, behind: false }) ?? (there ? { label: '藏在卡裡', tone: 'warn' } : null)}
        onChange={(value) => onChange({ prompt: value })}
        sole
        note={
          (there || cleared !== '') && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-lg bg-warn-soft px-4 py-3 text-sm text-on-warn-soft">
              <p className="min-w-0 flex-1 basis-64">
                {there
                  ? '這段藏在卡片裡，聊天時會插進對話，影響角色的反應。整卡翻譯預設不翻它，因為翻過可能就失效。'
                  : '深度指令已經清掉了。'}
              </p>
              {there ? (
                <button
                  onClick={() => {
                    setCleared(prompt);
                    onChange({ prompt: '' });
                  }}
                  className="btn-base ml-auto border border-warn"
                >
                  清掉
                </button>
              ) : (
                <button
                  onClick={() => onChange({ prompt: cleared })}
                  className="btn-base ml-auto border border-warn"
                >
                  放回來
                </button>
              )}
            </div>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-dim">
        <label className="flex items-center gap-2">
          深度
          <input
            type="number"
            min={0}
            step={1}
            className="field w-20 text-sm"
            value={depth}
            onChange={(event) =>
              onChange({ depth: Math.max(0, Math.floor(Number(event.target.value) || 0)) })
            }
          />
        </label>
        <span>
          {depth === 0 ? '接在最新一則訊息之後' : `插在倒數第 ${depth} 則訊息之前`}，以「
          {ROLE_LABEL[role]}」的身分。
        </span>
      </div>
    </div>
  );
}
