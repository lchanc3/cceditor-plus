import { ReactNode, useId } from 'react';

export const NO_CAST = 'AI 讀完了，沒有找到需要先說清楚的人物關係。';

/** Who is who, one person to a line. The same field before a translation and in the glossary. */
export function CastField({
  value,
  onChange,
  hint,
  action,
}: {
  value: string;
  onChange: (cast: string) => void;
  hint: string;
  action?: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="label" htmlFor={id}>
          人物關係
        </label>
        {action}
      </div>
      <textarea
        id={id}
        rows={Math.min(8, Math.max(3, value.split('\n').length + 1))}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="例如：Anna：女，30 歲，Ben 的姐姐。"
        className="field resize-y text-sm leading-relaxed"
      />
      <p className="mt-1 text-xs text-dim">{hint}</p>
    </div>
  );
}
