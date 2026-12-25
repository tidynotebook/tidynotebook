import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { showFoundPlace } from '@tidynotebook/editor';
import { isTouchInput } from '@tidynotebook/ui';
import { findPlace, placeOfState } from '../../lib/place-in-note.ts';
import { useActiveNote } from './active-note-context.ts';

/** Opens the note at the place that a person chose on the search page. */
export function FoundPlaceTarget() {
  const { view } = useActiveNote();
  const location = useLocation();
  const { key } = location;
  const state: unknown = location.state;

  useEffect(() => {
    const place = placeOfState(state);
    if (view === null || place === null) return;
    const range = findPlace(view.state.doc.toString(), place);
    if (range === null) return;
    showFoundPlace(view, range);
    // The focus opens the keyboard of a phone, which hides the place.
    if (!isTouchInput()) view.focus();
  }, [view, state, key]);

  return null;
}
