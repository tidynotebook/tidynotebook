/** One header for every level of a phone sheet. */
import type { ReactNode, Ref } from 'react';
import { IconButton } from './icon-button.tsx';
import { CloseIcon } from './icons.tsx';
import { ContentHeader, HeaderTitle, HeaderSlot } from './content-header.tsx';
import { Inline } from './primitives.tsx';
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
      padX={compactLeading && !bodyInset ? 6 : 4}
      className="ui-sheet-header touch-pan-x touch-pinch-zoom"
    >
      {compactLeading ? null : (
        <HeaderSlot side="leading">{leading}</HeaderSlot>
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
      <Inline gap={0} justify="end" className="shrink-0">
        {trailing ? <HeaderSlot targetWidth>{trailing}</HeaderSlot> : null}
        <HeaderSlot side="trailing">
          <IconButton
            buttonRef={closeRef}
            glyph={<CloseIcon />}
            size="header"
            label={closeLabel}
            onClick={onClose}
          />
        </HeaderSlot>
      </Inline>
    </ContentHeader>
  );
}
