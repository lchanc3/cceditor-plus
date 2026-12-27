import { useEffect, useState } from 'react';

import {
  AISettings,
  OPENAI_PRESETS,
  REASONING_LEVELS,
  TARGET_LANGUAGES,
} from '../ai';
import { ModelPicker } from './ModelPicker';
import { Modal } from './ui';

export function SettingsDialog({
  open,
  settings,
  onClose,
  onSave,
}: {
  open: boolean;
  settings: AISettings;
  onClose: () => void;
  onSave: (settings: AISettings) => void;
}) {
  const [draft, setDraft] = useState(settings);

  // Re-seed from the saved settings each time the dialog opens, so cancelling
  // genuinely discards the edits.
  useEffect(() => {
    if (open) setDraft(settings);
  }, [open, settings]);

  const patch = (value: Partial<AISettings>) => setDraft((prev) => ({ ...prev, ...value }));

  return (
    <Modal
      open={open}
      title="設定"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="btn-quiet">
            取消
          </button>
          <button onClick={() => onSave(draft)} className="btn-primary">
            儲存
          </button>
        </>
      }
    >
      <p className="text-sm text-dim">
        金鑰只存在這個瀏覽器裡，翻譯時直接送給你選的 AI 服務，不經過其他伺服器。
      </p>

      <div>
        <label className="label" htmlFor="provider">
          AI 服務
        </label>
        <select
          id="provider"
          className="field"
          value={draft.provider}
          onChange={(event) => patch({ provider: event.target.value as AISettings['provider'] })}
        >
          <option value="gemini">Google Gemini</option>
          <option value="nanogpt">NanoGPT</option>
          <option value="openai">其他 OpenAI 相容端點</option>
        </select>
      </div>

      {draft.provider === 'gemini' && (
        <>
          <div>
            <label className="label" htmlFor="gemini-key">
              Gemini API Key
            </label>
            <input
              id="gemini-key"
              type="password"
              autoComplete="off"
              className="field"
              value={draft.gemini.apiKey}
              onChange={(event) => patch({ gemini: { ...draft.gemini, apiKey: event.target.value } })}
              placeholder="AIza…"
            />
            <p className="mt-2 text-xs text-dim">
              可於 Google AI Studio 免費取得。
            </p>
          </div>

          <ModelPicker
            settings={draft}
            value={draft.gemini.model}
            onChange={(model) => patch({ gemini: { ...draft.gemini, model } })}
            placeholder="gemini-3.5-flash-lite"
          />
        </>
      )}

      {draft.provider === 'nanogpt' && (
        <>
          <div>
            <label className="label" htmlFor="nanogpt-key">
              NanoGPT API Key
            </label>
            <input
              id="nanogpt-key"
              type="password"
              autoComplete="off"
              className="field"
              value={draft.nanogpt.apiKey}
              onChange={(event) =>
                patch({ nanogpt: { ...draft.nanogpt, apiKey: event.target.value } })
              }
            />
            <p className="mt-2 text-xs text-dim">
              在{' '}
              <a
                href="https://nano-gpt.com/api"
                target="_blank"
                rel="noreferrer"
                className="text-accent underline underline-offset-2"
              >
                nano-gpt.com/api
              </a>{' '}
              建立。瀏覽模型清單不需要金鑰，翻譯才需要。
            </p>
          </div>

          <ModelPicker
            // The list is public and asked for without the key.
            eager
            settings={draft}
            value={draft.nanogpt.model}
            onChange={(model) => patch({ nanogpt: { ...draft.nanogpt, model } })}
          />
        </>
      )}

      {draft.provider === 'openai' && (
        <>
          <div>
            <label className="label" htmlFor="openai-preset">
              常用端點
            </label>
            <select
              id="openai-preset"
              className="field"
              value={
                OPENAI_PRESETS.find((preset) => preset.baseUrl === draft.openai.baseUrl)?.baseUrl ?? ''
              }
              onChange={(event) => {
                if (event.target.value) {
                  patch({ openai: { ...draft.openai, baseUrl: event.target.value } });
                }
              }}
            >
              <option value="">自訂…</option>
              {OPENAI_PRESETS.map((preset) => (
                <option key={preset.baseUrl} value={preset.baseUrl}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="openai-url">
              Base URL
            </label>
            <input
              id="openai-url"
              className="field"
              inputMode="url"
              autoComplete="off"
              value={draft.openai.baseUrl}
              onChange={(event) => patch({ openai: { ...draft.openai, baseUrl: event.target.value } })}
              placeholder="https://api.openai.com/v1"
            />
            <p className="mt-2 text-xs text-dim">
              需包含 <code>/v1</code>。端點必須允許瀏覽器跨來源請求（CORS）。
            </p>
          </div>

          <div>
            <label className="label" htmlFor="openai-key">
              API Key
            </label>
            <input
              id="openai-key"
              type="password"
              autoComplete="off"
              className="field"
              value={draft.openai.apiKey}
              onChange={(event) => patch({ openai: { ...draft.openai, apiKey: event.target.value } })}
              placeholder="sk-…（本機服務可留空）"
            />
          </div>

          <ModelPicker
            settings={draft}
            value={draft.openai.model}
            onChange={(model) => patch({ openai: { ...draft.openai, model } })}
            placeholder="gpt-4o-mini"
          />
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="target-lang">
            翻譯目標語言
          </label>
          <input
            id="target-lang"
            list="target-lang-options"
            className="field"
            value={draft.targetLang}
            onChange={(event) => patch({ targetLang: event.target.value })}
          />
          <datalist id="target-lang-options">
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang} value={lang} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="label" htmlFor="temperature">
            Temperature：{draft.temperature.toFixed(2)}
          </label>
          <input
            id="temperature"
            type="range"
            min={0}
            max={1}
            step={0.05}
            className="w-full accent-accent"
            value={draft.temperature}
            onChange={(event) => patch({ temperature: Number(event.target.value) })}
          />
          <p className="mt-1 text-xs text-dim">越低越貼近原文，越高越自由。</p>
        </div>

        <div>
          <label className="label" htmlFor="reasoning">
            思考等級
          </label>
          <select
            id="reasoning"
            className="field"
            value={draft.reasoning}
            onChange={(event) =>
              patch({ reasoning: event.target.value as AISettings['reasoning'] })
            }
          >
            {REASONING_LEVELS.map((level) => (
              <option key={level.value} value={level.value}>
                {level.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs leading-relaxed text-dim">
            翻譯和詞彙表的每一次請求都套用。調高譯文通常更貼合語境，但每段都會變慢、也更耗
            token。端點不支援這個參數時會自動改用模型預設，不會讓整卡翻譯中斷。
          </p>
        </div>

        <div>
          <label className="label" htmlFor="concurrency">
            同時翻譯的段落數
          </label>
          <input
            id="concurrency"
            type="number"
            min={1}
            max={12}
            step={1}
            className="field text-sm"
            value={draft.concurrency}
            onChange={(event) =>
              patch({
                concurrency: Math.min(12, Math.max(1, Math.floor(Number(event.target.value) || 1))),
              })
            }
          />
          <p className="mt-1 text-xs leading-relaxed text-dim">
            整卡翻譯真正的速度旋鈕。每分鐘上限是煞車，這個是油門——
            長段落通常踩不到那個上限。調高會更快，也更容易吃到限流。
          </p>
        </div>

        <div>
          <label className="label" htmlFor="rpm">
            每分鐘請求數上限
          </label>
          <input
            id="rpm"
            type="number"
            min={0}
            max={600}
            step={1}
            className="field text-sm"
            value={draft.requestsPerMinute}
            onChange={(event) =>
              patch({ requestsPerMinute: Math.max(0, Math.floor(Number(event.target.value) || 0)) })
            }
          />
          <p className="mt-1 text-xs leading-relaxed text-dim">
            整卡翻譯會照這個速度送出請求，不會等被擋了才放慢。
            {draft.provider === 'nanogpt'
              ? 'NanoGPT 沒有統一的每分鐘上限，可以填 0（不限制）；遇到限流時會自動等待再試。'
              : 'Google AI Studio 免費層大約是 10～15，填 0 代表不限制。'}
          </p>
        </div>
      </div>
    </Modal>
  );
}
