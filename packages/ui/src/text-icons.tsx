/** The icons of the text tools and of the actions that no start screen shows. */
import type { ReactNode } from 'react';
import { IconFrame, type IconProps } from './icons.tsx';

/** Lines centred on one axis, for a column aligned to the centre. */
export function AlignCenterIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6h16" />
      <path d="M7 12h10" />
      <path d="M5.5 18h13" />
    </IconFrame>
  );
}

/** Lines that start at one edge, for a column aligned to the left. */
export function AlignLeftIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6h16" />
      <path d="M4 12h10" />
      <path d="M4 18h13" />
    </IconFrame>
  );
}

/** Lines that end at one edge, for a column aligned to the right. */
export function AlignRightIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6h16" />
      <path d="M10 12h10" />
      <path d="M7 18h13" />
    </IconFrame>
  );
}

/** An arrow that points to the left, for a column that moves left. */
export function ArrowLeftIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M19 12H5" />
      <polyline points="12 5 5 12 12 19" />
    </IconFrame>
  );
}

/** An arrow that points to the right, for a column that moves right. */
export function ArrowRightIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M5 12h14" />
      <polyline points="12 5 19 12 12 19" />
    </IconFrame>
  );
}

/** A heavy capital B, for bold text. */
export function BoldIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M7 5h5.5a3.5 3.5 0 0 1 0 7H7z" />
      <path d="M7 12h6.5a3.5 3.5 0 0 1 0 7H7z" />
    </IconFrame>
  );
}

/** Two angle brackets, for inline code. */
export function CodeIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <polyline points="8 7 3 12 8 17" />
      <polyline points="16 7 21 12 16 17" />
    </IconFrame>
  );
}

/** Three lines that get shorter, for the filters of a list. */
export function FilterIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="7" y1="12" x2="17" y2="12" />
      <line x1="10" y1="18" x2="14" y2="18" />
    </IconFrame>
  );
}

/** A capital H with a 1, for a heading of the first level. */
export function Heading1Icon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6v12" />
      <path d="M12 6v12" />
      <path d="M4 12h8" />
      <path d="M17 11l2.5-2v9" />
    </IconFrame>
  );
}

/** A capital H with a 2, for a heading of the second level. */
export function Heading2Icon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6v12" />
      <path d="M12 6v12" />
      <path d="M4 12h8" />
      <path d="M16.5 11c0-1.2 1-2 2.2-2s2.3.8 2.3 2c0 2.4-4.5 3.6-4.5 7h4.5" />
    </IconFrame>
  );
}

/** A capital H with a 3, for a heading of the third level. */
export function Heading3Icon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 6v12" />
      <path d="M12 6v12" />
      <path d="M4 12h8" />
      <path d="M16.5 9h4.5l-2.6 3.3c1.5 0 2.6 1 2.6 2.5S19.9 17.5 18.6 17.5c-1 0-1.7-.4-2.1-1" />
    </IconFrame>
  );
}

/** A marker pen above a line, for highlighted text. */
export function HighlightIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M9.5 11.5l6-7.5 4 3.5-6 7.5z" />
      <path d="M9.5 11.5l-1.5 4 1.5 1.5 4-2" />
      <path d="M4 20h16" />
    </IconFrame>
  );
}

/** A slanted capital I, for italic text. */
export function ItalicIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M10 5h8" />
      <path d="M6 19h8" />
      <path d="M14 5l-4 14" />
    </IconFrame>
  );
}

/** Three lines with a number before them, for an ordered list. */
export function OrderedListIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 5h1v5" />
      <path d="M4 10h2" />
      <path d="M4 15.5c0-.8.7-1.5 1.5-1.5S7 14.6 7 15.4c0 1.4-3 2-3 3.6h3" />
      <path d="M11 6h9" />
      <path d="M11 12h9" />
      <path d="M11 18h9" />
    </IconFrame>
  );
}

export function PrintIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
      <path d="M6 12h2" />
    </IconFrame>
  );
}

/** A bar beside three lines, for a block quote. */
export function QuoteIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 5v14" />
      <path d="M9 7h11" />
      <path d="M9 12h11" />
      <path d="M9 17h7" />
    </IconFrame>
  );
}

/** Two arrows show the replace controls. */
export function ReplaceIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M4 7h12l-3-3" />
      <path d="M20 17H8l3 3" />
    </IconFrame>
  );
}

/** A box with an arrow out of its top, for the share window of the system. */
export function ShareIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M8 9H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-2" />
      <polyline points="8 6 12 2 16 6" />
      <line x1="12" y1="2" x2="12" y2="14" />
    </IconFrame>
  );
}

/** A capital S with a line through it, for struck through text. */
export function StrikethroughIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M16.5 7.5C15.8 6 14.2 5 12 5 9.2 5 7.5 6.4 7.5 8.3c0 1.5 1 2.6 3.2 3.2" />
      <path d="M4 12h16" />
      <path d="M7.5 16.5C8.2 18 9.8 19 12 19c2.8 0 4.5-1.4 4.5-3.3 0-.9-.3-1.6-1-2.2" />
    </IconFrame>
  );
}

/** A grid of two columns under a header row, for a table. */
export function TableIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M12 4v16" />
    </IconFrame>
  );
}

/**
 * A layout of three blocks: a template, the text that a note copies in.
 */
export function TemplateIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <rect x="3" y="3" width="18" height="7" rx="1" />
      <rect x="3" y="14" width="9" height="7" rx="1" />
      <rect x="16" y="14" width="5" height="7" rx="1" />
    </IconFrame>
  );
}

/** A tray with an arrow out of it, for an import or an upload. */
export function UploadIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </IconFrame>
  );
}
