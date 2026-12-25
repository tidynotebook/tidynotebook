import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HeaderSlot,
  IconButton,
} from '@tidynotebook/ui';

/** The arrows of the week. The first page starts with today. */
export function WeekPages({
  week,
  show,
}: {
  week: number;
  show: (week: number) => void;
}) {
  const first = week === 0;
  return (
    <>
      <HeaderSlot targetWidth>
        <IconButton
          size="header"
          variant="ghost"
          label="Previous week"
          // A disabled button would lose the focus of the person who pressed it.
          aria-disabled={first || undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:text-muted"
          glyph={<ChevronLeftIcon />}
          onClick={first ? undefined : () => show(week - 1)}
        />
      </HeaderSlot>
      <HeaderSlot targetWidth>
        <IconButton
          size="header"
          variant="ghost"
          label="Next week"
          glyph={<ChevronRightIcon />}
          onClick={() => show(week + 1)}
        />
      </HeaderSlot>
    </>
  );
}
