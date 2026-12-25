import './print-note.css';
import '../../lib/markdown.ts';
import { convertWikiLinks, renderMarkdown } from '@tidynotebook/markdown';
import type { LocalStore } from '@tidynotebook/sync';
import { applyTheme, defaultThemeFor, themeProperties } from '@tidynotebook/ui';
import {
  createDiagramFrame,
  diagramFramePath,
  paletteNames,
} from '../../diagram/frame.ts';
import { createAttachmentLoader } from '../../lib/attachment-content.ts';
import { cleanPictureBlob } from '../../lib/clean-picture.ts';
import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';
import {
  drawsDiagram,
  publishedDiagramSelector,
} from '../../lib/published-diagrams.ts';
import { createAttachmentReader, type OwnedUrl } from './attachment-reader.ts';

const imageWaitMs = 8000;
const printTheme = defaultThemeFor('light');
const printColors = new Map(themeProperties(printTheme));
const diagramPalette = paletteNames.map((name) => printColors.get(name) ?? '');

function waitForImages(root: HTMLElement, signal: AbortSignal): Promise<void> {
  const decode = Promise.all(
    Array.from(root.querySelectorAll('img'), async (image) => {
      try {
        await image.decode();
      } catch {
        image.replaceWith(image.alt);
      }
    }),
  );
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(imageWaitMs)]);
  return new Promise((resolve) => {
    const finish = (): void => {
      timeout.removeEventListener('abort', finish);
      for (const image of root.querySelectorAll('img'))
        if (image.naturalWidth === 0) image.replaceWith(image.alt);
      resolve();
    };
    if (timeout.aborted) finish();
    else {
      timeout.addEventListener('abort', finish, { once: true });
      void decode.then(finish);
    }
  });
}

function renderDiagrams(
  root: HTMLElement,
  dispose: (() => void)[],
): Promise<void[]> {
  return Promise.all(
    Array.from(
      root.querySelectorAll<HTMLElement>(publishedDiagramSelector),
      (source) =>
        new Promise<void>((resolve) => {
          const text = source.textContent ?? '';
          if (!drawsDiagram(text)) {
            resolve();
            return;
          }
          const frame = createDiagramFrame({
            source: text,
            theme: printTheme.appearance,
            palette: diagramPalette,
            framePath: diagramFramePath,
            expanded: true,
            onSize: (size) => {
              // A diagram frame must fit on one sheet of paper.
              const room = root.clientWidth;
              frame.setScale(
                Math.min(
                  1,
                  (room - size.paddingX * 2) / size.width,
                  (room - size.paddingY * 2) / size.height,
                ),
              );
              source.hidden = true;
              resolve();
            },
            onFailure: () => {
              frame.dispose();
              resolve();
            },
          });
          dispose.push(() => {
            frame.dispose();
            resolve();
          });
          source.before(frame.element);
        }),
    ),
  );
}

export type PrintNoteInput = {
  readonly text: string;
  readonly path: string;
  readonly workspaceId: string;
  readonly store: LocalStore;
  readonly accountId: string;
  readonly recentAttachments: ReadonlyMap<string, string>;
};

export async function printNote(
  input: PrintNoteInput & { readonly signal: AbortSignal },
): Promise<void> {
  input.signal.throwIfAborted();
  const owned = new Map<string, OwnedUrl>();
  // A PDF keeps the data of its pictures, and it often goes to other people.
  const loader = createAttachmentLoader(input.workspaceId, cleanPictureBlob);
  const attachmentSignal = AbortSignal.any([
    input.signal,
    AbortSignal.timeout(imageWaitMs),
  ]);
  const reader = createAttachmentReader({
    listFiles: () =>
      input.store.listLocalFiles(input.accountId, input.workspaceId),
    load: (id) => loader.loadAttachment(id, attachmentSignal),
    recent: input.recentAttachments,
    owned,
    changed: () => {},
  });
  const article = document.createElement('article');
  article.dataset.notePrint = '';
  article.className = 'font-note text-note';
  const disposeDiagrams: (() => void)[] = [];
  const cleanup = (): void => {
    reader.stop();
    for (const dispose of disposeDiagrams) dispose();
    for (const entry of owned.values()) entry.dispose();
    article.remove();
  };
  input.signal.addEventListener('abort', cleanup, { once: true });
  try {
    const imageKeys = new Map<string, string>();
    // Paper has no links, so a link in double brackets needs no note.
    const { text } = convertWikiLinks(input.text, input.path, () => null, true);
    const [html] = await Promise.all([
      renderMarkdown(text, {
        sourcePath: input.path,
        attachmentHref: (key) => {
          // Blob URLs belong to this document. Apply them after sanitization.
          const placeholder = '/print-image/' + String(imageKeys.size);
          imageKeys.set(placeholder, key);
          return placeholder;
        },
        noteHref: () => null,
      }),
      reader.read(input.text, input.path),
    ]);
    input.signal.throwIfAborted();
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    for (const image of parsed.body.querySelectorAll('img')) {
      const key = imageKeys.get(image.getAttribute('src') ?? '');
      if (key !== undefined) {
        const url = owned.get(key)?.url;
        if (url === undefined) {
          image.replaceWith(image.alt);
          continue;
        }
        image.src = url;
      }
      image.loading = 'eager';
    }
    for (const details of parsed.body.querySelectorAll('details'))
      details.open = true;

    applyTheme(
      {
        setAttribute: (name, value) => article.setAttribute(name, value),
        setProperty: (name, value) => article.style.setProperty(name, value),
      },
      printTheme,
    );
    const title = document.createElement('h1');
    title.textContent = displayNoteName(baseNameOf(input.path));
    article.append(
      title,
      ...Array.from(parsed.body.childNodes, (node) =>
        document.importNode(node, true),
      ),
    );
    for (const [tag, role] of Object.entries({
      h1: 'text-note-h1',
      h2: 'text-note-h2',
      h3: 'text-note-h3',
      h4: 'text-note-h4',
      h5: 'text-note-h5',
      h6: 'text-note-h6',
    })) {
      for (const heading of article.querySelectorAll(tag))
        heading.classList.add(role);
    }
    for (const heading of article.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, .notes-alert-title',
    )) {
      const words = document.createElement('strong');
      words.append(...heading.childNodes);
      heading.append(words);
    }
    document.body.append(article);
    await Promise.all([
      waitForImages(article, input.signal),
      renderDiagrams(article, disposeDiagrams),
    ]);
    input.signal.throwIfAborted();

    await new Promise<void>((resolve) => {
      const finish = (): void => {
        window.removeEventListener('afterprint', finish);
        input.signal.removeEventListener('abort', finish);
        resolve();
      };
      window.addEventListener('afterprint', finish, { once: true });
      input.signal.addEventListener('abort', finish, { once: true });
      try {
        window.print();
      } catch (error) {
        finish();
        throw error;
      }
    });
  } finally {
    input.signal.removeEventListener('abort', cleanup);
    cleanup();
  }
}
