import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import type { CardStore } from '../state/cardStore';
import { Doubts, RunReport, doubtsAfter, reportAfter, sectionStatuses } from '../state/report';
import type { SectionId } from '../state/sections';
import {
  FlowSettings,
  FlowSnapshot,
  TranslateFrom,
  TranslationFlow,
  createTranslationFlow,
} from '../state/translationFlow';

const IDLE: FlowSnapshot = {
  sections: {},
  results: {},
  naming: false,
  namingFailed: undefined,
  unapplied: [],
};
const idle = () => IDLE;
const never = () => () => {};

/** How far a run that was asked for as a whole has got. */
export interface RunProgress {
  done: number;
  total: number;
  /** Settling names, with no section on its way yet. */
  naming: boolean;
}

/** The open card's translation flow, as the editor sees it. It ends with the card. */
export function useTranslationFlow(store: CardStore, settings: FlowSettings) {
  const [flow, setFlow] = useState<TranslationFlow | null>(null);
  const [report, setReport] = useState<RunReport | null>(null);
  const [doubts, setDoubts] = useState<Doubts>({});
  /** Set while there is a run, and what to do about it once it is over. */
  const [run, setRun] = useState<'quiet' | 'announced' | null>(null);

  // Read when a run starts, so one under way keeps the settings it began with.
  const current = useRef(settings);
  current.current = settings;

  useLayoutEffect(() => {
    const next = createTranslationFlow(store, () => current.current);
    setFlow(next);
    return () => {
      next.close();
      setFlow(null);
    };
  }, [store]);

  const view = useSyncExternalStore(flow?.subscribe ?? never, flow?.snapshot ?? idle);
  const remaining = Object.keys(view.sections).length;

  useEffect(() => {
    if (run === null || remaining > 0) return;
    setReport((before) => reportAfter(before, view, run === 'announced'));
    setDoubts((before) => doubtsAfter(before, view));
    setRun(null);
  }, [remaining, run, view]);

  const start = useCallback(
    (ids: SectionId[], from: TranslateFrom, kind: 'quiet' | 'announced') => {
      if (!flow) return;
      flow.start(ids, from);
      // Nothing to wait for if there was nothing to do.
      if (Object.keys(flow.snapshot().sections).length === 0) return;
      setRun((already) => (already === 'announced' ? already : kind));
    },
    [flow],
  );

  /** One section, from the button beside it. */
  const translate = useCallback(
    (id: SectionId, from: TranslateFrom = 'source') => start([id], from, 'quiet'),
    [start],
  );

  /** The whole card, or whatever a report offers to try again. */
  const translateAll = useCallback(
    (ids: SectionId[]) => start(ids, 'source', 'announced'),
    [start],
  );

  const cancel = useCallback((id?: SectionId) => flow?.cancel(id), [flow]);
  const dismissReport = useCallback(() => setReport(null), []);
  /** Somebody has read what a section raised, and it is fine as it is. */
  const settle = useCallback(
    (id: SectionId) => setDoubts(({ [id]: _, ...others }) => others),
    [],
  );

  const { status, errors } = useMemo(() => sectionStatuses(view), [view]);
  const unapplied = useMemo(() => new Set(view.unapplied), [view]);

  const progress = useMemo<RunProgress | null>(() => {
    if (run !== 'announced' || remaining === 0) return null;
    const done = Object.keys(view.results).length;
    const running = Object.values(view.sections).includes('running');
    return { done, total: done + remaining, naming: view.naming && !running };
  }, [remaining, run, view]);

  return {
    status,
    errors,
    unapplied,
    /** Sections still being worked on, however they were started. */
    remaining,
    progress,
    // Out of date the moment a new run starts, and that run ends with its own.
    report: progress ? null : report,
    doubts,
    translate,
    translateAll,
    cancel,
    dismissReport,
    settle,
  };
}
