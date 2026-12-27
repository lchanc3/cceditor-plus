import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';

import type { SectionId } from '../state/sections';
import { SectionPane } from './SectionPane';
import { EmptyHint, SectionControls } from './ui';

export function GreetingsEditor({
  greetings,
  ids,
  controls,
  onChange,
  onAdd,
  onRemove,
  onMove,
}: {
  greetings: string[];
  /** Which greeting each one is. */
  ids: SectionId[];
  controls: (id: SectionId) => SectionControls;
  onChange: (index: number, value: string) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
}) {
  return (
    <div className="space-y-8">
      {greetings.length === 0 && (
        <EmptyHint>這張卡沒有其他開場白。加上之後，聊天時可以切換著用。</EmptyHint>
      )}

      {greetings.map((greeting, index) => (
        <SectionPane
          key={ids[index]}
          id={`greeting-${index}`}
          title={`其他開場白 ${index + 1}`}
          value={greeting}
          controls={controls(ids[index])}
          onChange={(value) => onChange(index, value)}
          extra={
            <>
              <button
                onClick={() => onMove(index, -1)}
                disabled={index === 0}
                className="btn-quiet px-2"
                aria-label="上移"
              >
                <ChevronUp className="size-4" />
              </button>
              <button
                onClick={() => onMove(index, 1)}
                disabled={index === greetings.length - 1}
                className="btn-quiet px-2"
                aria-label="下移"
              >
                <ChevronDown className="size-4" />
              </button>
              <button
                onClick={() => onRemove(index)}
                className="btn-quiet px-2 text-danger"
                aria-label="移除這則開場白"
              >
                <Trash2 className="size-4" />
              </button>
            </>
          }
        />
      ))}

      <button onClick={onAdd} className="btn-ghost">
        <Plus className="size-4" />
        新增開場白
      </button>
    </div>
  );
}
