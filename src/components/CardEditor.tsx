import { ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { AISettings, TermReview } from '../ai';
import {
  CardFields,
  CardModel,
  CardOrigin,
  depthPromptOf,
  readCardBytes,
  suggestFilename,
  withDepthPrompt,
} from '../card';
import {
  GlossaryTerm,
  createTerm,
  decodeTranslationMeta,
  duplicateTargets,
  encodeTranslationMeta,
  isDecided,
  scanUsage,
  simplifiedTargets,
} from '../glossary';
import { AdvancedEditor } from './AdvancedEditor';
import { BasicEditor } from './BasicEditor';
import { CardColumn, CardFacts, CardStrip } from './CardIdentity';
import { CastDialog } from './CastDialog';
import { NO_CAST } from './CastField';
import { DepthPromptEditor } from './DepthPromptEditor';
import { ExportDialog } from './ExportDialog';
import { Footer } from './Footer';
import { GlossaryEditor } from './GlossaryEditor';
import { GreetingsEditor } from './GreetingsEditor';
import { CompactHeader, MenuItem, WideHeader } from './Header';
import { LorebookEditor } from './LorebookEditor';
import { RetranslateDialog } from './RetranslateDialog';
import { SectionPane } from './SectionPane';
import { TabBar } from './TabBar';
import { TranslateDialog } from './TranslateDialog';
import { TranslateReport } from './TranslateReport';
import { Banner, Mark, SectionButtons, SectionControls, markOf } from './ui';
import { WholeCardButton } from './WholeCardButton';
import type { Endpoint } from '../hooks/useEndpoint';
import { CAST_KEY, useGlossaryTasks } from '../hooks/useGlossaryTasks';
import { useTranslationFlow } from '../hooks/useTranslationFlow';
import { clearDraft, saveDraft } from '../lib/draft';
import { downloadText } from '../lib/download';
import { cn } from '../lib/utils';
import {
  CardStore,
  EditableField,
  addTermKeys,
  lostByLeaving,
  renamedFrom,
  useCardState,
} from '../state/cardStore';
import { TAB_LABELS, TabId, openingTab, placeOf, soleSection, tabsFor } from '../state/places';
import { describeReport, issuesOf } from '../state/report';
import {
  SectionId,
  SectionIds,
  originals,
  pathOf,
  readSection,
  sourceFor,
} from '../state/sections';
import { aboutPeople, partsOf, underWay, waiting } from '../state/wholeCard';

/** The tabs that hold one plain field, and what to say while it is empty. */
const PLAIN_TABS = {
  description: { field: 'description', hint: '角色的外貌、背景與核心設定。通常是最重要的一段。' },
  personality: { field: 'personality', hint: '個性特質的摘要。' },
  scenario: { field: 'scenario', hint: '對話發生的情境。' },
  first_mes: { field: 'first_mes', hint: '角色說的第一句話。' },
  mes_example: { field: 'mes_example', hint: '示範對話，用 <START> 分隔多組。' },
  notes: { field: 'creator_notes', hint: '給使用者看的說明、注意事項、推薦設定。不會進入對話。' },
} as const;

/** The most pressing first, for a tab that stands for several sections. */
const TONES: Mark['tone'][] = ['danger', 'warn', 'accent'];
const foremost = (marks: (Mark | null)[]): Mark | null =>
  TONES.map((tone) => marks.find((mark) => mark?.tone === tone)).find((mark) => mark) ?? null;

/** Where a jump lands that is for a whole tab. */
const PANEL = 'section-panel';

const HIDDEN: Mark = { label: '藏在卡裡', tone: 'warn' };

const LEAVING = {
  work: '這張卡有還沒匯出的改動，換卡之後就找不回來了。要換嗎？',
  originals: '這張卡已經匯出了，但原文和上一版不在檔案裡，換卡之後就不能還原或接著翻。要換嗎？',
};

const REPLACE_CAST = 'AI 會重新整理一次，取代現在寫的人物關係。要繼續嗎？';

/** Everything the glossary tab needs that is not task state. */
type GlossaryPanel = Omit<
  ComponentProps<typeof GlossaryEditor>,
  'status' | 'errors' | 'progress' | 'onCancel'
>;

/**
 * The open card, and everything there is to say about it.
 *
 * It is rendered anew for every card, so whatever is kept in here belongs to
 * this one and is gone with it. There is no list of things to clear.
 */
export function CardEditor({
  store,
  settings,
  endpoint,
  wide,
  onSettings,
  onClose,
}: {
  store: CardStore;
  settings: AISettings;
  /** Shared by every card: they all draw on the same per-minute quota. */
  endpoint: Endpoint;
  wide: boolean;
  onSettings: () => void;
  onClose: () => void;
}) {
  const state = useCardState(store);
  const { dispatch } = store;
  const { model, imageBytes } = state;
  const depthPrompt = depthPromptOf(model.fields).prompt.trim();

  const [activeTab, setActiveTab] = useState<TabId>(() => openingTab(model.fields, state.ids));
  const [exportOpen, setExportOpen] = useState(false);
  /** Why a picture or a glossary could not be taken in. */
  const [problem, setProblem] = useState('');
  /** The card came with a depth prompt, and nobody has gone to look at it yet. */
  const [hiddenPrompt, setHiddenPrompt] = useState(depthPrompt !== '');
  /**
   * What the last review pass thought was wrong.
   *
   * Kept here rather than on the card: a finding is a question waiting to be
   * answered, not a property of the glossary, and one that outlived the session
   * that raised it would be answering for a card that has since moved on.
   */
  const [reviews, setReviews] = useState<TermReview[]>([]);
  /** Whether a review has run at all, which is what "found nothing" needs to mean anything. */
  const [reviewed, setReviewed] = useState(false);
  /**
   * Findings waved off by hand, held apart from the findings themselves so that
   * "the pass found nothing" and "you have answered all of them" stay two
   * different things to say.
   */
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  /** Element id a jump is heading for, cleared once the scroll has happened. */
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);
  /** The section whose edited translation is waiting to be told what to send. */
  const [asking, setAsking] = useState<SectionId | null>(null);
  /** A translation held back until somebody has looked over who is who. */
  const [held, setHeld] = useState<{ go: () => void } | null>(null);
  /** Who is who has been asked, or passed over, so there is no call to bring it up again. */
  const [castSettled, setCastSettled] = useState(false);
  /** Outcome of the last "apply glossary to lorebook keys" action. */
  const [keysNotice, setKeysNotice] = useState('');

  const panel = useRef<HTMLDivElement>(null);

  const tasks = useGlossaryTasks(endpoint, settings.targetLang);
  const flow = useTranslationFlow(store, {
    ...endpoint,
    targetLang: settings.targetLang,
    temperature: settings.temperature,
    concurrency: settings.concurrency,
  });

  // ---- draft persistence -------------------------------------------------

  const saveTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.dirty) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveDraft({
        model,
        imageBytes: imageBytes ?? undefined,
        sections: { ids: state.ids, texts: state.texts },
        exported: state.exported,
      });
    }, 800);
    return () => window.clearTimeout(saveTimer.current);
  }, [model, imageBytes, state.dirty, state.exported, state.ids, state.texts]);

  /** Swaps only the artwork. The old build reparsed the file and lost every edit. */
  const replaceImage = useCallback(async (file: File) => {
    setProblem('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Validate it before committing, so a bad file cannot corrupt the export.
      await readCardBytes(bytes, file.name).catch((error) => {
        if (!/沒有角色卡資料/.test((error as Error).message)) throw error;
      });
      dispatch({ type: 'replaceImage', bytes });
    } catch (error) {
      setProblem(`無法使用這張圖片：${(error as Error).message}`);
    }
  }, [dispatch]);

  const leave = () => {
    const lost = lostByLeaving(state);
    if (lost && !window.confirm(LEAVING[lost])) return;
    // Only an edited card has a draft. If this one was just looked at, the draft
    // is another card's, and still waiting to be picked up.
    if (state.dirty) void clearDraft();
    onClose();
  };

  // ---- translation -------------------------------------------------------

  const setField = useCallback(
    <K extends EditableField>(key: K, value: CardFields[K]) =>
      dispatch({ type: 'setField', key, value }),
    [dispatch],
  );

  /** The card as it was written, however much of it is translated by now. */
  const written = useCallback(() => {
    const now = store.getState();
    return originals(now.model.fields, now);
  }, [store]);

  const { describe } = tasks;
  const describeCast = useCallback(() => {
    const before = store.getState().glossary.cast;
    void describe(written(), (cast) => {
      setCastSettled(true);
      // Nothing found is no reason to drop what somebody wrote, and nor is an
      // answer that arrives after they have started writing it themselves.
      if (cast === '' || store.getState().glossary.cast !== before) return;
      dispatch({ type: 'glossary.setCast', cast });
    });
  }, [describe, dispatch, store, written]);

  /**
   * Start a translation, or on a card's first, settle who is who before it.
   *
   * A wrong one would be wrong in every section, so it is worth a look before it
   * is used and not after. Once there is one, or somebody has passed it over,
   * translating is a single press again.
   */
  const begin = useCallback(
    (ids: SectionId[], go: () => void) => {
      const now = store.getState();
      if (castSettled || now.glossary.cast.trim() !== '' || !aboutPeople(partsOf(now), ids)) {
        go();
        return;
      }
      setHeld({ go });
      describeCast();
    },
    [castSettled, describeCast, store],
  );

  const release = () => {
    tasks.cancel(CAST_KEY);
    setCastSettled(true);
    setHeld(null);
    held?.go();
  };

  /**
   * Translate one section from the button beside it.
   *
   * Only an edited translation needs a word first: polishing one and pasting in
   * a new original look alike from here, and want opposite things sent.
   */
  const translateSection = useCallback(
    (id: SectionId) => {
      const { model: now, ids, texts } = store.getState();
      const path = pathOf(ids, id);
      const onCard = path !== null ? readSection(now.fields, path) : null;
      if (onCard === null) return;

      if (sourceFor(texts[id], onCard).edited) setAsking(id);
      else begin([id], () => flow.translate(id));
    },
    [begin, flow, store],
  );

  const allParts = useMemo(() => partsOf(state), [state]);
  const parts = useMemo(
    () =>
      allParts.filter(({ id }) => flow.status[id] !== 'queued' && flow.status[id] !== 'running'),
    [allParts, flow.status],
  );
  const left = useMemo(() => waiting(allParts), [allParts]);
  const begun = underWay(allParts);
  /** Not worth pointing out until there is a translation for the rest to be behind. */
  const behind = useMemo(() => new Set(begun ? left : []), [begun, left]);

  const controlsOf = (id: SectionId): SectionControls => ({
    status: flow.status[id],
    error: flow.errors[id],
    texts: state.texts[id],
    issues: issuesOf(flow.doubts[id], state.texts[id]),
    behind: behind.has(id),
    onTranslate: () => translateSection(id),
    onCancel: () => flow.cancel(id),
    onRevert: () => dispatch({ type: 'section.revert', id }),
    onPrevious: () => dispatch({ type: 'section.previous', id }),
    onSettle: () => flow.settle(id),
  });

  const report = useMemo(
    () => flow.report && { ...describeReport(flow.report, state), namingFailed: flow.report.namingFailed },
    [flow.report, state],
  );

  // ---- glossary ----------------------------------------------------------

  const glossary = state.glossary.glossary;

  /** Counted in the original: once a section is translated, its terms are no longer in it. */
  const usage = useMemo(
    () => scanUsage(originals(state.model.fields, state), glossary),
    [state, glossary],
  );
  const conflicts = useMemo(() => duplicateTargets(glossary), [glossary]);
  const scriptSlips = useMemo(
    () => simplifiedTargets(glossary, settings.targetLang),
    [glossary, settings.targetLang],
  );

  // `glossary.merge` applies the precedence rules, so neither of these can do
  // more than fill blanks: a name somebody already settled stays as it is.
  const mergeTerms = useCallback(
    (terms: GlossaryTerm[]) => dispatch({ type: 'glossary.merge', terms }),
    [dispatch],
  );

  const runExtract = useCallback(
    () => void tasks.extract(written(), mergeTerms),
    [mergeTerms, tasks, written],
  );

  const runDecide = useCallback(() => {
    dispatch({ type: 'glossary.setLangs', targetLang: settings.targetLang });
    void tasks.decide(written(), glossary, mergeTerms);
  }, [dispatch, glossary, mergeTerms, settings.targetLang, tasks, written]);

  const runReview = useCallback(async () => {
    const found: TermReview[] = [];
    const finished = await tasks.review(written(), glossary, (more) => {
      // The first answer of a fresh reading supersedes the last one, along with
      // what was waved off in it. Until then those stay on screen.
      found.push(...more);
      setReviews([...found]);
      setReviewed(false);
      setDismissed(new Set());
    });
    if (finished) setReviewed(true);
  }, [glossary, tasks, written]);

  /**
   * The findings that still describe the glossary as it stands.
   *
   * A finding is about one particular translation, so the moment the term moves
   * on — taken, retyped, decided differently, or locked — it stops applying and
   * goes away without anybody having to dismiss it.
   */
  const openReviews = useMemo(() => {
    const byTerm = new Map(glossary.map((term) => [term.source, term]));
    const open = new Map<string, TermReview>();

    for (const review of reviews) {
      const term = byTerm.get(review.source);
      if (!term || term.locked || dismissed.has(review.source)) continue;
      if ((term.keepOriginal ? '' : term.target.trim()) !== review.current) continue;
      open.set(term.source, review);
    }

    return open;
  }, [dismissed, glossary, reviews]);

  /**
   * Counted from the findings still open rather than frozen when the pass
   * finished, so it cannot go on pointing at rows that no longer carry
   * anything. Which of the two empty cases it is worth saying: a review that
   * found nothing is a result, and one whose findings have all been answered is
   * a different result.
   */
  const reviewNotice = useMemo(() => {
    if (openReviews.size > 0) return `${openReviews.size} 個譯名建議改掉，已標在下面的詞條上。`;
    // Cut short, it can say what it found, but not that there was nothing else.
    if (!reviewed) return '';
    if (reviews.length === 0) return '檢查完畢，這批譯名沒有建議要改的。';
    return `已經處理完這次檢查提出的 ${reviews.length} 個建議。`;
  }, [openReviews, reviewed, reviews.length]);

  const takeReview = useCallback(
    (index: number, suggestion: string) =>
      dispatch({
        type: 'glossary.patchTerm',
        index,
        // `manual`, because somebody read it and said yes. That is the origin
        // the precedence rules protect from a later AI pass, and an accepted
        // suggestion has as much standing as a typed one.
        patch: { target: suggestion, keepOriginal: false, origin: 'manual' },
      }),
    [dispatch],
  );

  const dismissReview = useCallback(
    (source: string) => setDismissed((prev) => new Set(prev).add(source)),
    [],
  );

  const importGlossary = useCallback(
    async (file: File) => {
      setProblem('');
      try {
        const parsed = decodeTranslationMeta(JSON.parse(await file.text()));
        if (!parsed) throw new Error('檔案裡沒有詞彙表資料。');
        dispatch({ type: 'glossary.merge', terms: parsed.glossary });
        // Adopt the imported style notes only when there are none to lose.
        if (state.glossary.styleNotes.trim() === '' && parsed.styleNotes.trim() !== '') {
          dispatch({ type: 'glossary.setStyleNotes', notes: parsed.styleNotes });
        }
      } catch (error) {
        setProblem(`無法匯入詞彙表：${(error as Error).message}`);
      }
    },
    [dispatch, state.glossary.styleNotes],
  );

  /**
   * Push agreed translations into the lorebook keys without retranslating.
   *
   * Whole-card translation already does this, but a card translated before the
   * glossary existed has no other way to get it — and without it those entries
   * keep only their source-language keys and never fire again.
   */
  const applyKeysToLorebook = useCallback(() => {
    const { ids, glossary: meta } = store.getState();
    const counts = ids.lore.map((id) => addTermKeys(store, id, meta.glossary));
    const added = counts.reduce((sum, count) => sum + count, 0);
    const touched = counts.filter((count) => count > 0).length;

    setKeysNotice(
      added === 0
        ? '沒有可以附加的關鍵字——現有的關鍵字在詞彙表裡都還沒有決定譯名。'
        : `已為 ${touched} 條世界書附加 ${added} 個譯詞關鍵字。`,
    );
  }, [store]);

  const exportGlossary = useCallback(() => {
    const encoded = encodeTranslationMeta(state.glossary);
    if (!encoded) return;
    // Same shape the card carries, so a file from one card loads into another.
    downloadText(
      JSON.stringify(encoded, null, 2),
      suggestFilename(model, 'glossary.json'),
    );
  }, [model, state.glossary]);

  /**
   * Term occurrences and report entries are addressed by section path; tabs are
   * not, and a tab holding twenty lorebook entries is not somewhere a link has
   * arrived until it lands on the right one.
   */
  const jumpToPath = useCallback((path: string) => {
    const place = placeOf(path);
    if (!place) return;
    if (place.tab) setActiveTab(place.tab);
    setPendingScroll(place.anchor ?? PANEL);
  }, []);

  // The target only exists once the new tab has rendered, so the scroll waits
  // for the commit rather than happening inside the click handler.
  useEffect(() => {
    if (!pendingScroll) return;
    setPendingScroll(null);

    const target = document.getElementById(pendingScroll);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    // A tab of its own is hard to miss. Anywhere else gets a brief outline,
    // because scrolling alone leaves the reader hunting for which of twenty
    // identical-looking entries they were sent to.
    if (pendingScroll === PANEL) return;
    target.classList.add('flash');
    window.setTimeout(() => target.classList.remove('flash'), 1600);
  }, [pendingScroll, activeTab]);

  const openTab = useCallback((id: TabId) => {
    setActiveTab(id);
    // Reading far down one section should not open the next one halfway.
    if (panel.current && panel.current.getBoundingClientRect().top < 0) {
      panel.current.scrollIntoView({ block: 'start' });
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'depth') setHiddenPrompt(false);
  }, [activeTab]);

  const tabs = tabsFor(model.fields, state.ids, activeTab).map((tab) => ({
    ...tab,
    mark:
      tab.id === 'depth'
        ? hiddenPrompt
          ? HIDDEN
          : markOf({ ...controlsOf('depth_prompt'), behind: false })
        : foremost(tab.sections.map((id) => markOf(controlsOf(id)))),
  }));

  /** The section whose buttons a phone keeps within reach at the bottom. */
  const sole = soleSection(activeTab);

  const menu: MenuItem[] = [
    { label: '換一張卡', onSelect: leave },
    { label: '詞彙', current: activeTab === 'glossary', onSelect: () => openTab('glossary') },
    { label: '進階', current: activeTab === 'advanced', onSelect: () => openTab('advanced') },
    { label: '設定', onSelect: onSettings },
  ];
  const onExport = () => setExportOpen(true);

  const identity = {
    name: model.fields.name,
    renamedFrom: renamedFrom(state),
    imageBytes,
    onNameChange: (value: string) => setField('name', value),
    onReplaceImage: replaceImage,
  };
  const wholeCard = {
    progress: flow.progress,
    onStart: () => setTranslateOpen(true),
    onCancel: () => flow.cancel(),
  };

  // ---- render ------------------------------------------------------------

  return (
    <div className="flex min-h-dvh flex-col">
      {wide ? (
        <WideHeader items={menu} onExport={onExport} />
      ) : (
        <CompactHeader items={menu} onExport={onExport}>
          <CardStrip {...identity} />
        </CompactHeader>
      )}

      <main className="mx-auto w-full max-w-[84rem] flex-1 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-8 lg:py-6">
        {wide && (
          <CardColumn {...identity} controls={controlsOf('name')}>
            <div className="space-y-2">
              <WholeCardButton {...wholeCard} className="w-full" />
              {(left.length > 0 || begun) && (
                <p className="text-center text-sm text-dim">
                  {left.length > 0 ? `還有 ${left.length} 段沒翻` : '都翻好了'}
                </p>
              )}
            </div>
            <div className="border-t border-line pt-3.5">
              <CardFacts model={model} origin={state.origin} />
            </div>
          </CardColumn>
        )}

        <div className="min-w-0">
          <div className="space-y-3 p-3 empty:hidden lg:p-0 lg:pb-4">
            {problem && (
              <Banner tone="error" onDismiss={() => setProblem('')}>
                {problem}
              </Banner>
            )}

            {state.warnings.length > 0 && (
              <Banner tone="warn" onDismiss={() => dispatch({ type: 'dismissWarnings' })}>
                <ul className="space-y-1">
                  {state.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </Banner>
            )}

            {report && report.sections.length > 0 && (
              <TranslateReport
                {...report}
                onRetry={(ids) => begin(ids, () => flow.translateAll(ids))}
                onDismiss={flow.dismissReport}
                onJump={(id) => {
                  const path = pathOf(state.ids, id);
                  if (path !== null) jumpToPath(path);
                }}
              />
            )}

            {hiddenPrompt && depthPrompt !== '' && (
              <Banner tone="warn" onDismiss={() => setHiddenPrompt(false)}>
                <p>
                  這張卡藏了一段深度指令，聊天時會影響角色的反應。
                  <button
                    onClick={() => jumpToPath('depth_prompt')}
                    className="cursor-pointer font-medium underline underline-offset-3"
                  >
                    查看或清掉
                  </button>
                </p>
                <p className="mt-0.5 truncate text-xs">{depthPrompt}</p>
              </Banner>
            )}
          </div>

          <div ref={panel} id={PANEL} className="bg-surface lg:scroll-mt-20 lg:rounded-xl">
            <TabBar tabs={tabs} active={activeTab} onSelect={openTab} />

            <div className="p-4 lg:p-6">
              <TabContent
                activeTab={activeTab}
                model={model}
                origin={state.origin}
                wide={wide}
                tasks={tasks}
                setField={setField}
                dispatch={dispatch}
                controls={controlsOf}
                ids={state.ids}
                onOpen={openTab}
                glossary={{
                  meta: state.glossary,
                  usage,
                  conflicts,
                  scriptSlips,
                  unapplied: flow.unapplied,
                  reviews: openReviews,
                  reviewNotice,
                  hasLorebook: state.ids.lore.length > 0,
                  onSeed: () => dispatch({ type: 'glossary.seed' }),
                  onExtract: runExtract,
                  onDecide: runDecide,
                  onReview: runReview,
                  onTakeReview: takeReview,
                  onDismissReview: dismissReview,
                  onPatch: (index, patch) =>
                    dispatch({ type: 'glossary.patchTerm', index, patch }),
                  onAdd: (source) =>
                    dispatch({ type: 'glossary.addTerm', term: createTerm({ source }) }),
                  onRemove: (index) => dispatch({ type: 'glossary.removeTerm', index }),
                  onClear: () => dispatch({ type: 'glossary.clear' }),
                  onCast: (cast) => dispatch({ type: 'glossary.setCast', cast }),
                  onDescribeCast: () => {
                    const written = state.glossary.cast.trim() !== '';
                    if (written && !window.confirm(REPLACE_CAST)) return;
                    describeCast();
                  },
                  castNotice:
                    castSettled && tasks.status[CAST_KEY] === 'done' && state.glossary.cast === ''
                      ? NO_CAST
                      : '',
                  onStyleNotes: (notes) => dispatch({ type: 'glossary.setStyleNotes', notes }),
                  onImport: importGlossary,
                  onExport: exportGlossary,
                  onApplyKeys: applyKeysToLorebook,
                  keysNotice,
                  onJump: jumpToPath,
                }}
              />
            </div>
          </div>

          <p className="px-4 pt-4 text-xs text-dim lg:px-6">
            文字裡的 {'{{char}}'} 和 {'{{user}}'}{' '}
            聊天時會換成角色和使用者的名字，編輯時請留著。
          </p>
        </div>
      </main>

      <Footer />

      {/* On a phone, what is pressed over and over stays under the thumb. */}
      {!wide && (
        <div
          className="sticky bottom-0 z-30 flex items-center gap-1 border-t border-line bg-surface px-3 py-2"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          {sole && (
            <SectionButtons
              controls={controlsOf(sole)}
              empty={(readSection(model.fields, sole) ?? '').trim() === ''}
              className="flex-nowrap"
            />
          )}
          <WholeCardButton {...wholeCard} className={cn('ml-auto px-3', !sole && 'w-full')} />
        </div>
      )}

      <TranslateDialog
        open={translateOpen}
        parts={parts}
        terms={glossary.length}
        undecided={glossary.filter((term) => !isDecided(term) && !term.locked).length}
        onClose={() => setTranslateOpen(false)}
        onStart={(ids) => {
          setTranslateOpen(false);
          begin(ids, () => flow.translateAll(ids));
        }}
        onOpenGlossary={() => {
          setTranslateOpen(false);
          openTab('glossary');
        }}
      />

      <RetranslateDialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        onChoose={(from) => {
          setAsking(null);
          if (asking !== null) begin([asking], () => flow.translate(asking, from));
        }}
      />

      <CastDialog
        open={held !== null}
        cast={state.glossary.cast}
        status={tasks.status[CAST_KEY]}
        error={tasks.errors[CAST_KEY]}
        onChange={(cast) => dispatch({ type: 'glossary.setCast', cast })}
        onAsk={describeCast}
        onStart={release}
        onClose={() => {
          tasks.cancel(CAST_KEY);
          setHeld(null);
        }}
      />

      <ExportDialog
        open={exportOpen}
        model={model}
        imageBytes={imageBytes}
        translating={flow.remaining}
        onExported={() => dispatch({ type: 'exported' })}
        onClose={() => setExportOpen(false)}
      />
    </div>
  );
}

function TabContent({
  activeTab,
  model,
  origin,
  wide,
  tasks,
  setField,
  dispatch,
  controls,
  ids,
  onOpen,
  glossary,
}: {
  activeTab: TabId;
  model: CardModel;
  origin: CardOrigin | null;
  wide: boolean;
  tasks: ReturnType<typeof useGlossaryTasks>;
  setField: <K extends EditableField>(key: K, value: CardFields[K]) => void;
  dispatch: CardStore['dispatch'];
  controls: (id: SectionId) => SectionControls;
  ids: SectionIds;
  onOpen: (tab: TabId) => void;
  glossary: GlossaryPanel;
}) {
  const { fields } = model;

  switch (activeTab) {
    case 'basic':
      return (
        <BasicEditor
          model={model}
          origin={origin}
          controls={controls}
          narrow={!wide}
          onChange={setField}
        />
      );

    case 'depth':
      return (
        <DepthPromptEditor
          {...depthPromptOf(fields)}
          controls={controls('depth_prompt')}
          onChange={(patch) => setField('extensions', withDepthPrompt(fields, patch))}
        />
      );

    case 'greetings':
      return (
        <GreetingsEditor
          greetings={fields.alternate_greetings}
          ids={ids.greetings}
          controls={controls}
          onChange={(index, value) => dispatch({ type: 'greeting.set', index, value })}
          onAdd={() => dispatch({ type: 'greeting.add' })}
          onRemove={(index) => dispatch({ type: 'greeting.remove', index })}
          onMove={(index, direction) => dispatch({ type: 'greeting.move', index, direction })}
        />
      );

    case 'lorebook':
      return (
        <LorebookEditor
          book={fields.character_book}
          ids={ids.lore}
          controls={controls}
          onPatchBook={(patch) => dispatch({ type: 'lore.patchBook', patch })}
          onAdd={() => dispatch({ type: 'lore.add' })}
          onRemove={(index) => dispatch({ type: 'lore.remove', index })}
          onPatch={(index, patch) => dispatch({ type: 'lore.patch', index, patch })}
          onAddKeys={(index, field, raw) => dispatch({ type: 'lore.addKeys', index, field, raw })}
          onRemoveKey={(index, field, keyIndex) =>
            dispatch({ type: 'lore.removeKey', index, field, keyIndex })
          }
        />
      );

    case 'glossary':
      return (
        <GlossaryEditor
          {...glossary}
          status={tasks.status}
          errors={tasks.errors}
          progress={tasks.progress}
          onCancel={tasks.cancel}
        />
      );

    case 'advanced':
      return (
        <AdvancedEditor
          fields={fields}
          controls={controls}
          onChange={setField}
          onEditExtensions={(from, to) => dispatch({ type: 'extensions.edit', from, to })}
          onAddDepthPrompt={() => onOpen('depth')}
          onAddLorebook={() => {
            dispatch({ type: 'lore.add' });
            onOpen('lorebook');
          }}
        />
      );

    default: {
      const { field, hint } = PLAIN_TABS[activeTab];
      return (
        <SectionPane
          // A pane of its own each, so the scroll and the cursor are not carried over.
          key={field}
          title={TAB_LABELS[activeTab]}
          value={fields[field]}
          placeholder={hint}
          controls={controls(field)}
          onChange={(value) => setField(field, value)}
          sole
        />
      );
    }
  }
}
