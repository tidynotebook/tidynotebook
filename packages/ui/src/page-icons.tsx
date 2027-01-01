import type { ReactNode } from 'react';
import { type IconProps, IconFrame } from './icons.tsx';

/** A magnifier with a plus, for a closer zoom of a picture. */
export function ZoomInIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="11" y1="8" x2="11" y2="14" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </IconFrame>
  );
}

/** A magnifier with a minus, for a wider zoom of a picture. */
export function ZoomOutIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </IconFrame>
  );
}

/** A box with an arrow out of it, for a page that opens in a new tab. */
export function ExternalLinkIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </IconFrame>
  );
}

/** A minus icon, for one step less. */
export function MinusIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
    </IconFrame>
  );
}

/** An open eye, for a control that shows a hidden value. */
export function EyeIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </IconFrame>
  );
}

/** The same eye with a line through it, for a control that hides the value. */
export function EyeOffIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
      <line x1="4" y1="20" x2="20" y2="4" />
    </IconFrame>
  );
}

/** A chevron down icon. */
export function ChevronDownIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <polyline points="6 9 12 15 18 9" />
    </IconFrame>
  );
}

/** A curved arrow for the local history of the open note. */
export function UndoIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </IconFrame>
  );
}

/** The forward action of the same local history. */
export function RedoIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </IconFrame>
  );
}

/** A paint palette for appearance. */
export function PaletteIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.2-2.5H18A3 3 0 0 0 21 12a9 9 0 0 0-9-9Z" />
      <circle cx="7.5" cy="10" r=".5" />
      <circle cx="10" cy="6.5" r=".5" />
      <circle cx="14.5" cy="7" r=".5" />
      <circle cx="17.5" cy="10.5" r=".5" />
    </IconFrame>
  );
}

/** A report that needs attention. */
export function FlagIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M5 22V3m0 1c5-4 9 4 15 0v11c-6 4-10-4-15 0" />
    </IconFrame>
  );
}

/** A cloud with a line through it, for a device with no connection. */
export function CloudOffIcon(props: IconProps): ReactNode {
  return (
    <IconFrame {...props}>
      <path d="M5.8 5.8A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.3-.2" />
      <path d="M21.5 16.5A4.5 4.5 0 0 0 17.5 10h-1.8A7 7 0 0 0 10 5.1" />
      <path d="m2 2 20 20" />
    </IconFrame>
  );
}
