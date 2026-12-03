/** One header for every level of a phone sheet. */
import type { ReactNode, Ref } from 'react';
import { IconButton } from './icon-button.tsx';
import { CloseIcon } from './icons.tsx';
import { ContentHeader, HeaderTitle, HeaderSlot } from './content-header.tsx';
import { Inline } from './primitives.tsx';
export function DialogClose({
  onClose,
  label = 'Close dialog',
  buttonRef,
}: {
  readonly onClose: () => void;
  readonly label?: string;
  readonly buttonRef?: Ref<HTMLButtonElement> | undefined;
}): ReactNode {
  return (
    <IconButton
      buttonRef={buttonRef}
      glyph={<CloseIcon />}
      size="toolbar"
      label={label}
      onClick={onClose}
    />
  );
}

export function PhoneSheetHeader({
  title,
  titleId,
  titleRef,
  onClose,
  leading,
  trailing,
  closeRef,
  compactLeading = false,
  bodyInset = false,
  closeLabel = 'Close dialog',
}: {
  readonly title: ReactNode;
  readonly titleId?: string;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  readonly onClose: () => void;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly compactLeading?: boolean;
  readonly bodyInset?: boolean;
  readonly closeRef?: Ref<HTMLButtonElement>;
  readonly closeLabel?: string;
}): ReactNode {
  return (
    <ContentHeader
      data-sheet-drag=""
      data-scroll-edge="above"
      data-sheet-title-align={compactLeading ? 'start' : 'center'}
      padX={compactLeading && !bodyInset ? 6 : 4}
      padY={2}
      className="ui-sheet-header touch-pan-x touch-pinch-zoom"
    >
      {compactLeading && !leading ? null : (
        <HeaderSlot side="leading" targetWidth={compactLeading}>
          {leading}
        </HeaderSlot>
      )}
      <HeaderTitle align={compactLeading ? 'start' : 'center'}>
        <h2
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className="truncate text-title-header text-strong outline-none"
        >
          {title}
        </h2>
      </HeaderTitle>
      <Inline
        gap={1}
        justify="end"
        className="-me-sheet-close-offset shrink-0 coarse:-me-touch-sheet-close-offset"
      >
        {trailing ? <HeaderSlot targetWidth>{trailing}</HeaderSlot> : null}
        <span data-header-slot="trailing" className="inline-flex shrink-0">
          <DialogClose
            buttonRef={closeRef}
            onClose={onClose}
            label={closeLabel}
          />
        </span>
      </Inline>
    </ContentHeader>
  );
}
