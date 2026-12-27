/**
 * Draft persistence.
 *
 * Mobile browsers evict background tabs aggressively; without this, switching
 * apps mid-edit loses the work. IndexedDB rather than localStorage because the
 * PNG artwork has to survive too — restoring a card you can only export as JSON
 * is not much of a restore.
 */

import type { CardModel } from '../card';
import type { LegacyReverts, SavedSections } from '../state/sections';

const DB_NAME = 'cceditor-plus';
const STORE = 'draft';
const KEY = 'current';

export interface Draft {
  model: CardModel;
  imageBytes?: Uint8Array;
  savedAt: number;
  /**
   * The original and the previous translation of every translated section.
   *
   * Kept here rather than in memory alone for the case it exists for: a run
   * that damaged one entry, noticed after the tab was closed and reopened. A
   * way back that does not survive that covers only the easy half of the
   * problem.
   */
  sections?: SavedSections;
  /** There is a file of it as it stands. */
  exported?: boolean;
  /** `sections`, as it was saved before sections had identities. Read, never written. */
  reverts?: LegacyReverts;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * One after the other, in the order they were asked for. Leaving a card clears
 * its draft and goes back to the page that offers one, and a save may still be
 * on its way at that point.
 */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const turn = last.then(run);
  // Every operation is best-effort: a failed draft save must never break editing.
  last = turn.catch(() => {});
  return turn;
}

export async function saveDraft(draft: Omit<Draft, 'savedAt' | 'reverts'>): Promise<void> {
  try {
    const saved: Draft = { ...draft, savedAt: Date.now() };
    await inTurn(() => withStore('readwrite', (store) => store.put(saved, KEY)));
  } catch {
    /* private browsing, quota, or no IndexedDB */
  }
}

export async function loadDraft(): Promise<Draft | null> {
  try {
    const draft = await inTurn(() =>
      withStore<Draft | undefined>('readonly', (store) => store.get(KEY)),
    );
    return draft?.model?.fields?.name === undefined ? null : draft;
  } catch {
    return null;
  }
}

export async function clearDraft(): Promise<void> {
  try {
    await inTurn(() => withStore('readwrite', (store) => store.delete(KEY)));
  } catch {
    /* nothing to do */
  }
}
