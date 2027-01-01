/** The parts of the palette around its list: the field, a step and the keys. */
import type { ReactNode, RefObject } from 'react';
import { maxQueryLength } from '@tidynotebook/core';
import {
  bareFieldClassName,
  Button,
  ChevronLeftIcon,
  CommandFooter,
  CommandHeader,
  commandLayoutClasses,
  CommandMessage,
  DialogClose,
  EmptyState,
  IconButton,
  Inline,
  Inset,
  isComposingKey,
  LoadingState,
  Notice,
  SearchIcon,
  useCommandSheet,
} from '@tidynotebook/ui';
import type {
  PaletteAction,
  PaletteChoices,
  PalettePick,
} from '../lib/palette-items.ts';
import { everyActionIcon } from './every-action-icon.tsx';
import { KeyHint } from './key-hint.tsx';

/** What the keys of the field do with the list under it. */
export type PaletteKeys = {
  /** Marks the next row, or the one before it. */
  readonly move: (by: 1 | -1) => void;
  readonly moveToEnd: (end: 'first' | 'last') => void;
  readonly run: () => void;
  /** Opens the marked note in a new tab. */
  readonly runInTab: () => void;
  /** Lists the actions of the marked note, or answers false for another row. */
  readonly more: () => boolean;
  /** Leaves the open step, or `null` when no step is open. */
  readonly back: (() => void) | null;
};

export function PaletteField({
  inputRef,
  query,
  onQuery,
  placeholder,
  expanded,
  activeId,
  keys,
  onClose,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly placeholder: string;
  readonly expanded: boolean;
  readonly activeId: string | undefined;
  readonly keys: PaletteKeys;
  readonly onClose: () => void;
}): ReactNode {
  const sheet = useCommandSheet();
  const { back } = keys;
  const onKeyDown = (event: React.KeyboardEvent): void => {
    // Enter and the arrows choose a word while an input method is open.
    if (isComposingKey(event.nativeEvent)) return;
    const modified =
      event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
    const empty = query === '';
    if (event.key === 'ArrowDown') keys.move(1);
    else if (event.key === 'ArrowUp') keys.move(-1);
    else if (event.key === 'Home' && empty && !modified)
      keys.moveToEnd('first');
    else if (event.key === 'End' && empty && !modified) keys.moveToEnd('last');
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey))
      keys.runInTab();
    else if (event.key === 'Enter') keys.run();
    else if (event.key === 'Tab' && !modified && keys.more()) {
      // The dialog moves the focus with Tab when no note is marked.
      event.stopPropagation();
    } else if (event.key === 'Backspace' && empty && back !== null) back();
    else return;
    event.preventDefault();
  };
  return (
    <CommandHeader>
      {sheet && back !== null ? (
        // The keyboard of a phone can send no Backspace from an empty field.
        <IconButton
          glyph={<ChevronLeftIcon />}
          size="toolbar"
          label="Back"
          onClick={() => {
            back();
            inputRef.current?.focus();
          }}
        />
      ) : (
        <span className="inline-flex shrink-0 text-muted" aria-hidden="true">
          <SearchIcon />
        </span>
      )}
      <input
        ref={inputRef}
        // The dialog gives the focus one frame later, and a key can come first.
        autoFocus
        type="text"
        className={`${bareFieldClassName()} ${commandLayoutClasses.field}`}
        value={query}
        maxLength={maxQueryLength}
        // The whole text of the first list does not fit a phone.
        placeholder={sheet && back === null ? 'Search' : placeholder}
        aria-label={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls="command-palette-list"
        aria-activedescendant={activeId}
        autoComplete="off"
        onChange={(event): void => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {sheet ? <DialogClose label="Close search" onClose={onClose} /> : null}
    </CommandHeader>
  );
}

/** One sentence about the list, or nothing for an empty text. */
export function ListMessage({ text }: { readonly text: string }): ReactNode {
  return text === '' ? null : (
    <CommandMessage role="status">{text}</CommandMessage>
  );
}

/** What a step of an action shows in place of its choices, or nothing. */
export function StepState({
  action,
  step,
  choices,
  matches,
  onFill,
}: {
  readonly action: PaletteAction | null;
  readonly step: PalettePick;
  readonly choices: PaletteChoices;
  readonly matches: number;
  /** Runs the one action that fills an empty list. */
  readonly onFill: (run: () => void) => void;
}): ReactNode {
  if (choices.status !== 'ready')
    return (
      <Inset padX={4} padY={2} as="div">
        {choices.status === 'loading' ? (
          <LoadingState shape="list" rows={3} label={choices.label} />
        ) : (
          <Notice tone="info" message={choices.message} />
        )}
      </Inset>
    );
  if (choices.choices.length > 0)
    return matches === 0 ? (
      <CommandMessage>{step.noMatch}</CommandMessage>
    ) : null;
  // A list that is not complete states so above and claims no empty folder.
  if (choices.notice !== null) return null;
  const fill = step.empty.action;
  return (
    <EmptyState
      icon={action === null ? undefined : everyActionIcon(action.icon, 20)}
      title={step.empty.title}
      description={step.empty.description}
      action={
        fill === null ? undefined : (
          <Button
            variant="secondary"
            size="compact"
            onClick={() => onFill(fill.run)}
          >
            {fill.label}
          </Button>
        )
      }
    />
  );
}

function Hint({
  keys,
  children,
}: {
  readonly keys: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Inline gap={1} as="span" align="center">
      <KeyHint keys={keys} />
      {children}
    </Inline>
  );
}

/** The band under the list: what the search does now, and the keys. */
export function PaletteStatus({
  status,
  verb,
  onNote,
  inStep,
}: {
  readonly status: string;
  /** What Enter does. */
  readonly verb: string;
  /** True while a note of the list is marked. */
  readonly onNote: boolean;
  readonly inStep: boolean;
}): ReactNode {
  const sheet = useCommandSheet();
  return (
    <CommandFooter>
      <span role="status" className="min-w-0 truncate">
        {status}
      </span>
      {sheet ? null : (
        <Inline gap={3} as="span" align="center" className="shrink-0">
          <Hint keys="Up arrow + Down arrow">Select</Hint>
          <Hint keys="Enter">{verb}</Hint>
          {onNote ? <Hint keys="Tab">Actions</Hint> : null}
          {inStep ? <Hint keys="Backspace">Back</Hint> : null}
          <Hint keys="Escape">Close</Hint>
        </Inline>
      )}
    </CommandFooter>
  );
}
