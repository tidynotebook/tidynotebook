import { useRef, type ReactNode } from 'react';
import { focusOutlineInset } from './control-classes.ts';
import { transitionScrollCue } from './motion.ts';
import { useHiddenEnd } from './use-hidden-end.ts';

/**
 * The text below the title of a Settings page. In a small window with
 * large text a long one scrolls, so the form below it keeps its room. A fade
 * shows that there is more text.
 */
export function SettingsDescription({
  text,
}: {
  readonly text: string | undefined;
}): ReactNode {
  return text === undefined ? null : <Description text={text} />;
}

function Description({ text }: { readonly text: string }): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  const { scrolls, hidden } = useHiddenEnd(place);
  return (
    <div className="relative">
      <div
        ref={place}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The keyboard scrolls a box only when the box can take the focus.
        tabIndex={scrolls ? 0 : undefined}
        className={`text-secondary text-muted max-h-sheet-description lg:max-h-dialog-text overflow-y-auto ${focusOutlineInset}`}
      >
        <p>{text}</p>
      </div>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-6 max-h-1/2 bg-linear-to-t from-card to-transparent ${transitionScrollCue} ${hidden ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
}
