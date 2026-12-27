import { useSyncExternalStore } from 'react';

/** Tailwind's `lg`, where the card gets a column of its own. */
const query = window.matchMedia('(min-width: 64rem)');

const subscribe = (listener: () => void) => {
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/**
 * Whether there is room for two columns.
 *
 * For the few things that are built differently rather than laid out
 * differently. Rendering both and hiding one would put two name fields on the
 * page, under one id.
 */
export const useWide = () => useSyncExternalStore(subscribe, () => query.matches);
