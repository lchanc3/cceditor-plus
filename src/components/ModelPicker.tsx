import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import {
  KeyboardEvent,
  ReactNode,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  AISettings,
  ModelFilter,
  ModelInfo,
  ModelTag,
  findModel,
  searchModels,
} from '../ai';
import { useModelList } from '../hooks/useModelList';
import { cn } from '../lib/utils';
import { Banner, Spinner } from './ui';

const TAG_LABELS: Record<ModelTag, string> = { uncensored: '無審查', roleplay: '角色扮演' };

/** Two figures are enough to compare by, and `0.10` reads as a price where `0.1` does not. */
const dollars = (value: number) => `$${value > 0 && value < 0.01 ? value.toPrecision(1) : value.toFixed(2)}`;

const tokens = (count: number) =>
  count >= 1_000_000
    ? `${Number((count / 1_000_000).toFixed(1))}M`
    : `${Math.round(count / 1000)}K`;

/**
 * Choosing a model, from the endpoint's own list where it has one.
 *
 * A name that is not on the list can always be used as typed: a private
 * deployment may serve one the list never mentions, and a list that fails to
 * load should not stand between somebody and the model they already know.
 */
export function ModelPicker({
  settings,
  value,
  placeholder,
  eager = false,
  onChange,
}: {
  settings: AISettings;
  value: string;
  placeholder?: string;
  /** Fetch the list before it is asked for. Only where that gives nothing away. */
  eager?: boolean;
  onChange: (model: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { models, loading, error, load } = useModelList(settings);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (eager) void load();
  }, [eager, load]);

  const chosen = models && value ? findModel(models, value) : undefined;

  // The button is not there to go back to until the panel has given way to it.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const close = () => setOpen(false);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span id={`${id}-label`} className="label mb-0">
          模型
        </span>
        {open && (
          <button
            onClick={() => void load(true)}
            disabled={loading}
            className="btn-quiet -my-3"
          >
            {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
            {loading ? '載入中…' : '重新載入清單'}
          </button>
        )}
      </div>

      {open ? (
        <Chooser
          labelledBy={`${id}-label`}
          models={models}
          loading={loading}
          error={error}
          value={value}
          placeholder={placeholder}
          onPick={(model) => {
            onChange(model);
            close();
          }}
          onClose={close}
        />
      ) : (
        <button
          ref={trigger}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={false}
          onClick={() => {
            setOpen(true);
            void load();
          }}
          className="field flex items-center gap-3 text-left "
        >
          <span id={`${id}-value`} className="min-w-0 flex-1">
            {value ? (
              <ModelName model={chosen ?? { id: value }} id={value} />
            ) : (
              <span className="text-dim">搜尋並選擇模型…</span>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0 text-dim" />
        </button>
      )}

      {!open && chosen && <Facts model={chosen} className="mt-2" />}
      {!open && value && models && !chosen && (
        <p className="mt-2 text-xs text-warn">
          目前的清單裡沒有這個模型，可能是名稱打錯或已經下架。仍會照這個名稱送出。
        </p>
      )}
    </div>
  );
}

function Chooser({
  labelledBy,
  models,
  loading,
  error,
  value,
  placeholder,
  onPick,
  onClose,
}: {
  labelledBy: string;
  models: ModelInfo[] | undefined;
  loading: boolean;
  error: string;
  value: string;
  placeholder?: string;
  onPick: (model: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ModelFilter>({});
  const [active, setActive] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Six hundred rows are worth letting the typing get ahead of.
  const searched = useDeferredValue(query);
  const found = useMemo(
    () => searchModels(models ?? [], searched, filter),
    [models, searched, filter],
  );

  const typed = query.trim();
  const usable = typed !== '' && !found.some((model) => model.id === typed);
  // The name as typed comes last, so Enter takes a match whenever there is one.
  const options = usable ? [...found.map((model) => model.id), typed] : found.map((model) => model.id);

  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // It opens downwards, often past the bottom edge of the dialog it is in, and
  // grows once there is a list to show.
  const ready = models !== undefined;
  useLayoutEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [ready]);

  const startOver = () => {
    setActive(0);
    list.current?.scrollTo(0, 0);
  };
  const narrow = (change: ModelFilter) => {
    setFilter((prev) => ({ ...prev, ...change }));
    startOver();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and the arrows also drive an input method, which gets them first.
    if (event.nativeEvent.isComposing) return;
    // On one of the buttons, everything but Escape means what it always does.
    if (event.key !== 'Escape' && !(event.target instanceof HTMLInputElement)) return;
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key];

    if (move !== undefined) {
      setActive((at) => Math.max(0, Math.min(options.length - 1, at + move)));
    } else if (event.key === 'Enter') {
      if (options[active] !== undefined) onPick(options[active]);
    } else if (event.key === 'Escape') {
      // Closes this, and not the settings around it.
      event.stopPropagation();
      onClose();
    } else {
      return;
    }
    event.preventDefault();
  };

  const has = (test: (model: ModelInfo) => boolean) => models?.some(test) ?? false;

  return (
    <div ref={panel} className="scroll-m-4 rounded-md border border-accent bg-field ring-1 ring-accent" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search className="size-4 shrink-0 text-dim" />
        <input
          autoFocus
          role="combobox"
          aria-labelledby={labelledBy}
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={options.length > 0 ? `${id}-${active}` : undefined}
          className="min-w-0 flex-1 bg-transparent py-2.5 outline-none placeholder:text-dim"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={`搜尋，或輸入完整名稱${placeholder ? `，例如 ${placeholder}` : ''}`}
          onChange={(event) => {
            setQuery(event.target.value);
            startOver();
          }}
        />
        <button onClick={onClose} className="btn-quiet -mr-2 shrink-0">
          收起
        </button>
      </div>

      {models && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2 text-xs">
          {has((model) => model.subscription !== undefined) && (
            <Toggle
              on={filter.subscription === true}
              onChange={(on) => narrow({ subscription: on })}
            >
              訂閱包含
            </Toggle>
          )}
          {(Object.keys(TAG_LABELS) as ModelTag[])
            .filter((tag) => has((model) => model.tag === tag))
            .map((tag) => (
              <Toggle
                key={tag}
                on={filter.tag === tag}
                onChange={(on) => narrow({ tag: on ? tag : undefined })}
              >
                {TAG_LABELS[tag]}
              </Toggle>
            ))}
          {has((model) => model.price !== undefined) && (
            <Toggle on={filter.cheapest === true} onChange={(on) => narrow({ cheapest: on })}>
              便宜的排前面
            </Toggle>
          )}
          <span className="ml-auto text-dim tabular-nums" role="status">
            {found.length} 個模型
          </span>
        </div>
      )}

      {error && (
        <div className="p-3">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
      {loading && !models && (
        <p className="flex items-center gap-2 px-3 py-4 text-xs text-dim">
          <Spinner className="size-3.5" />
          正在載入模型清單，可能要十幾秒。知道名稱的話可以直接輸入。
        </p>
      )}

      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-labelledby={labelledBy}
        className="max-h-80 overflow-y-auto overscroll-contain"
      >
        {found.map((model, index) => (
          <Row
            key={model.id}
            id={`${id}-${index}`}
            active={index === active}
            onPick={() => onPick(model.id)}
          >
            <ModelName model={model} id={model.id} current={model.id === value} />
            <Facts model={model} className="mt-1" />
          </Row>
        ))}
        {models && found.length === 0 && (
          <p className="px-3 py-3 text-xs text-dim">沒有符合的模型。</p>
        )}
        {usable && (
          <Row
            id={`${id}-${found.length}`}
            active={active === found.length}
            onPick={() => onPick(typed)}
          >
            <span className="text-sm">
              直接使用「<span className="font-mono text-accent">{typed}</span>」
            </span>
          </Row>
        )}
      </div>
    </div>
  );
}

function Row({
  id,
  active,
  onPick,
  children,
}: {
  id: string;
  active: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      onClick={onPick}
      className={cn(
        'cursor-pointer border-b border-line px-3 py-2.5 [contain-intrinsic-size:auto_4rem] [content-visibility:auto] last:border-b-0',
        active ? 'bg-accent-soft' : 'hover:bg-page',
      )}
    >
      {children}
    </div>
  );
}

function Toggle({
  on,
  onChange,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={cn(
        'state min-h-9 rounded-md border px-3 text-xs',
        on ? 'border-transparent bg-accent-soft font-medium text-on-accent-soft' : 'border-line-bright text-dim',
      )}
    >
      {children}
    </button>
  );
}

/** Its name, and under that the id that is actually sent. */
function ModelName({ model, id, current }: { model: ModelInfo; id: string; current?: boolean }) {
  return (
    <span className="block min-w-0">
      {model.label && (
        <span className="block text-sm font-bold">
          {model.label}
          {current && <span className="ml-2 text-xs font-normal text-accent">使用中</span>}
        </span>
      )}
      <span
        className={cn('block font-mono break-all', model.label ? 'text-xs text-dim' : 'text-sm')}
      >
        {id}
        {current && !model.label && <span className="ml-2 font-sans text-xs text-accent">使用中</span>}
      </span>
    </span>
  );
}

/** Whatever the endpoint said that there is to choose by. */
function Facts({ model, className }: { model: ModelInfo; className?: string }) {
  const { price, contextLength, subscription, tag, retires } = model;
  const facts = [
    price && (price.input + price.output === 0
      ? '免費'
      : `每百萬 token：輸入 ${dollars(price.input)}・輸出 ${dollars(price.output)}`),
    contextLength && `上下文 ${tokens(contextLength)}`,
  ].filter(Boolean);
  const notes = [
    subscription &&
      `訂閱包含${subscription.multiplier > 1 ? `（用量算 ${subscription.multiplier} 倍）` : ''}`,
    tag && TAG_LABELS[tag],
  ].filter(Boolean);
  if (facts.length + notes.length === 0 && !retires) return null;

  return (
    <span className={cn('flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-dim tabular-nums', className)}>
      {facts.map((fact) => (
        <span key={String(fact)}>{fact}</span>
      ))}
      {notes.map((note) => (
        <span key={String(note)} className="text-accent">
          {note}
        </span>
      ))}
      {retires && <span className="text-warn">{retires} 停止服務</span>}
    </span>
  );
}
