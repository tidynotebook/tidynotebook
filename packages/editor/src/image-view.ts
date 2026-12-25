import { allowsExternalImage, classifyUrl } from '@tidynotebook/markdown';

/**
 * What a picture of another host shows when it does not load.
 *
 * The words take the place of the picture and nothing else. A picture that the
 * host can open keeps its button around the words, because Copy link and Open
 * original need the address alone.
 */
export function failedImageView(view: {
  readonly alt: string;
  readonly openLabel: string | null;
}): { readonly message: string; readonly openLabel: string | null } {
  return {
    message:
      view.alt === ''
        ? 'This picture did not load.'
        : `This picture did not load: ${view.alt}`,
    openLabel: view.openLabel,
  };
}

/**
 * The accessible name of the button that opens one picture.
 *
 * The alt text is the name of the picture, so it follows the action. A
 * picture with no alt text still names what the button does.
 */
export function imageOpenLabel(alt: string): string {
  const name = alt.trim();
  return name === '' ? 'Open image' : `Open image: ${name}`;
}

/**
 * Whether a destination is a picture on another host.
 *
 * The one URL policy of `@tidynotebook/markdown` answers it, so the note surface
 * and the reference renderer agree on what counts as external.
 */
export function isExternalImage(destination: string): boolean {
  return (
    classifyUrl(destination).kind === 'external' &&
    allowsExternalImage(destination)
  );
}

export const imageStyle = {
  '.cm-np-widget-image': {
    maxWidth: '100%',
    borderRadius: 'var(--radius-md)',
  },
  // A picture that the host can open is a button around the picture. It draws
  // nothing of its own but the pointer that says a click zooms, and the one
  // focus treatment of the product.
  '.cm-np-widget-image-open': {
    display: 'inline-block',
    maxWidth: '100%',
    padding: '0',
    border: '0',
    font: 'inherit',
    color: 'inherit',
    textAlign: 'start',
    verticalAlign: 'bottom',
    background: 'transparent',
    borderRadius: 'var(--radius-md)',
    cursor: 'zoom-in',
  },
  // The picture is a block inside its button, so no line box adds a gap
  // under it, and the words of a picture that did not load keep the line
  // height of the note.
  '.cm-np-widget-image-open > .cm-np-widget-image': { display: 'block' },
};

/** What a picture of the workspace shows while this device lacks it. */
export function missingImageText(): string {
  return globalThis.navigator?.onLine === false
    ? 'This picture needs a connection.'
    : 'The attachment is not ready yet.';
}
