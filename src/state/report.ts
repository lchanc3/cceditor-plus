/**
 * What is said about a translation run: beside each section while it goes, and
 * in the report once it is over.
 *
 * The report is kept by section identity and read against the card as it is now,
 * because it stays open while the card is being worked on.
 */

import { ECHOED, Outcome, landedText } from '../ai';
import { TranslationIssue, cardSections } from '../glossary';
import type { CardState } from './cardStore';
import { SectionId, SectionTexts, idAt, standingOf } from './sections';
import type { FlowSnapshot } from './translationFlow';

export type SectionStatus = 'idle' | 'queued' | 'running' | 'done' | 'error';

/** How a section's own button should look, and what to say beside it. */
export function sectionStatuses({ sections, results }: Pick<FlowSnapshot, 'sections' | 'results'>): {
  status: Record<SectionId, SectionStatus>;
  errors: Record<SectionId, string>;
} {
  const status: Record<SectionId, SectionStatus> = { ...sections };
  const errors: Record<SectionId, string> = {};

  for (const [id, outcome] of Object.entries(results)) {
    if (outcome.kind === 'unreached') {
      status[id] = 'idle';
    } else if (landedText(outcome) !== null) {
      status[id] = 'done';
    } else {
      status[id] = 'error';
      errors[id] = outcome.kind === 'failed' ? outcome.message : ECHOED;
    }
  }
  return { status, errors };
}

export type RunReport = Pick<FlowSnapshot, 'results' | 'namingFailed'>;

/** Whether an outcome is something the button beside the section cannot say. */
const needsSaying = (outcome: Outcome): boolean =>
  outcome.kind === 'doubtful' || (outcome.kind === 'unreached' && outcome.reason === 'edited');

/**
 * The report to show now that a run is over.
 *
 * `announced` is for a run somebody is waiting to hear about: the whole card, or
 * a retry from the report. A section translated on its own only gets one when
 * there is something to look at, since a report after every clean section would
 * be waved away unread within a day.
 */
export function reportAfter(
  before: RunReport | null,
  run: RunReport,
  announced: boolean,
): RunReport | null {
  const results = Object.entries(run.results);
  if (results.length === 0) return before;

  // Its own sections, tried again. A new report on those alone would drop every
  // other failure from the only place that lists them.
  if (before && results.every(([id]) => id in before.results)) {
    const news = results.filter(
      // Trying again and getting nowhere leaves the translation on the card.
      ([id, outcome]) => landedText(outcome) !== null || landedText(before.results[id]) === null,
    );
    return {
      results: { ...before.results, ...Object.fromEntries(news) },
      namingFailed: run.namingFailed ?? before.namingFailed,
    };
  }

  const outcomes = results.map(([, outcome]) => outcome);
  const worthwhile =
    announced ||
    outcomes.some(needsSaying) ||
    (run.namingFailed !== undefined && outcomes.some((outcome) => landedText(outcome) !== null));
  return worthwhile ? { results: run.results, namingFailed: run.namingFailed } : before;
}

/** What a translation raised, and the translation it raised it about. */
export interface Doubt {
  text: string;
  issues: TranslationIssue[];
}

/** By section, until somebody has looked at it. */
export type Doubts = Record<SectionId, Doubt>;

/**
 * The doubts standing once a run is over.
 *
 * Held apart from the report, which is put away as a whole and starts again with
 * the next run. A doubt belongs to the text on the card, so it goes when that
 * text is replaced or somebody says it is fine, and not before.
 */
export function doubtsAfter(before: Doubts, { results }: Pick<RunReport, 'results'>): Doubts {
  const next = { ...before };
  for (const [id, outcome] of Object.entries(results)) {
    if (landedText(outcome) === null) continue;
    if (outcome.kind === 'doubtful') next[id] = { text: outcome.text, issues: outcome.issues };
    else delete next[id];
  }
  return next;
}

/**
 * The issues to show beside a section as it stands.
 *
 * Going back to the previous version puts another text on the card, and these
 * are not about that one. Coming forward again brings them back. Editing keeps
 * them, since that is what somebody does who is putting them right.
 */
export const issuesOf = (
  doubt: Doubt | undefined,
  texts: SectionTexts | undefined,
): TranslationIssue[] => (doubt && texts?.written === doubt.text ? doubt.issues : []);

export interface ReportedSection {
  id: SectionId;
  label: string;
  outcome: Outcome;
}

/** The report as the card stands: what each section is called now, in order. */
export function describeReport(
  { results }: RunReport,
  { model, ids, texts }: CardState,
): { sections: ReportedSection[]; retryable: SectionId[] } {
  const sections: ReportedSection[] = [];
  const retryable: SectionId[] = [];

  for (const { path, label, text } of cardSections(model.fields)) {
    const id = idAt(ids, path);
    const outcome = id === null ? undefined : results[id];
    if (id === null || !outcome) continue;
    sections.push({ id, label, outcome });

    if (landedText(outcome) !== null) continue;
    // Stopped because a finished translation was being put into somebody's own
    // words. Retrying in bulk would write over them; its own button asks first.
    const polished =
      outcome.kind === 'unreached' &&
      outcome.reason === 'edited' &&
      standingOf(texts[id], text) === 'touched';
    if (!polished) retryable.push(id);
  }
  return { sections, retryable };
}
