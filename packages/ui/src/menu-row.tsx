import type { ReactNode } from 'react';
import { rowClassName } from './control-classes.ts';
import { CheckIcon, ChevronRightIcon } from './icons.tsx';
import { Divider, Inline, Stack } from './primitives.tsx';

/** One row of a menu. */
export type MenuItem = {
  /** A value that is unique inside one menu. */
  readonly id: string;
  readonly label: string;
  readonly detail?: string | undefined;
  /** Other names that the search field of the menu finds. */
  readonly keywords?: readonly string[] | undefined;
  /** A short value shown on the right, such as the current theme. */
  readonly hint?: ReactNode | undefined;
  readonly icon?: ReactNode | undefined;
  readonly disabled?: boolean | undefined;
  /** Draws the row with the danger token. */
  readonly danger?: boolean | undefined;
  /**
   * Marks the row as the one in force, for a menu that chooses between
   * alternatives rather than running actions.
   *
   * A menu that sets this on any row states the choice to assistive software:
   * the marked row carries `menuitemradio` and `aria-checked`, so a person
   * hears which one is open before they move off it.
   */
  readonly selected?: boolean | undefined;
  /**
   * The set this row belongs to. Rows of one group sit together, and a
   * hairline separates one group from the next.
   */
  readonly group?: string | undefined;
  readonly onSelect?: () => void;
  /** Place this action beside the preceding item in a popover. */
  readonly inlineAction?: boolean;
  readonly submenu?: readonly MenuItem[];
  /** Load an action when a pointer or keyboard shows intent. */
  readonly onIntent?: () => void;
};

const menuLeadingSlot = 'w-5 shrink-0';

/** One row of an open menu, in either region. */
export function MenuRow({
  item,
  onRun,
  leadingSlot,
  showFocus = true,
  tabIndex = -1,
}: {
  readonly item: MenuItem;
  readonly showFocus?: boolean;
  readonly leadingSlot?: boolean;
  readonly tabIndex?: number;
  readonly onRun: (item: MenuItem) => void;
}): ReactNode {
  const choice = item.selected !== undefined;
  return (
    <button
      type="button"
      role={choice ? 'menuitemradio' : 'menuitem'}
      aria-checked={item.selected}
      aria-haspopup={item.submenu ? 'menu' : undefined}
      aria-label={item.detail === undefined ? undefined : item.label}
      aria-description={
        item.detail !== undefined && typeof item.hint === 'string'
          ? `${item.hint}, ${item.detail}`
          : item.detail
      }
      tabIndex={tabIndex}
      data-menu-row={item.id}
      data-menu-input={showFocus ? 'keyboard' : 'pointer'}
      className={rowClassName({
        danger: item.danger,
        density: 'menu',
        className: `${item.inlineAction ? 'shrink-0 text-accent!' : 'w-full text-left'} ${showFocus ? '' : 'focus-visible:outline-none'}`,
      })}
      disabled={item.disabled}
      onPointerEnter={item.onIntent}
      onFocus={item.onIntent}
      onClick={() => onRun(item)}
    >
      {item.icon === undefined && !leadingSlot ? null : (
        <span
          className={`inline-flex items-center justify-center ${leadingSlot ? menuLeadingSlot : 'shrink-0'}`}
          aria-hidden="true"
        >
          {item.icon}
        </span>
      )}
      <span data-menu-label="" className="min-w-0 flex-1">
        <span className="block wrap-anywhere">{item.label}</span>
        {item.detail === undefined ? null : (
          <span className="block wrap-anywhere text-secondary text-muted">
            {item.detail}
          </span>
        )}
      </span>
      {item.hint === undefined ? null : (
        <span className="shrink-0 text-secondary text-muted">{item.hint}</span>
      )}
      {choice || item.submenu ? (
        <span
          data-menu-check
          className="inline-flex size-4 shrink-0"
          aria-hidden="true"
        >
          {item.submenu ? (
            <ChevronRightIcon />
          ) : item.selected ? (
            <CheckIcon />
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

export function ChoiceRow({
  item,
}: {
  readonly item: MenuItem & { readonly selected: boolean };
}): ReactNode {
  return (
    <MenuRow
      item={item}
      leadingSlot={item.icon !== undefined}
      tabIndex={0}
      onRun={(choice) => choice.onSelect?.()}
    />
  );
}

export function MenuInformation({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}): ReactNode {
  return (
    <Stack gap={1} className={className} role="presentation">
      <Divider />
      <Inline gap={2} padX={{ fine: 2, coarse: 3 }} padY={1}>
        <span aria-hidden="true" className={menuLeadingSlot} />
        {children}
      </Inline>
    </Stack>
  );
}
