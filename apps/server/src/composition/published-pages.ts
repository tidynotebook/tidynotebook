/** What a published page takes from the build of the web application. */
import { resolve } from 'node:path';
import type { ServerConfig } from '../config.ts';
import type { PublishedPageAssets } from '../plugins/security-headers.ts';
import {
  builtStylesheetHrefs,
  documentStylesheetHrefs,
  publishedDiagramFrameHref,
  publishedPageScriptHref,
  statFile,
} from '../plugins/static-assets.ts';
import { linkPreviewOf } from '../plugins/web-application.ts';

export type PublishedPages = ReturnType<typeof publishedPagesOf>;

export function publishedPagesOf(config: ServerConfig, webDist: string | null) {
  let pageAssets: { readonly value: PublishedPageAssets | null } | null = null;
  return {
    /**
     * The stylesheets of the built shell document, so the page cannot drift
     * from the theme (decision 0031). A deployment that serves no built
     * assets, which is what a development run and most tests are, answers no
     * stylesheet and the page is still readable text.
     */
    stylesheets: (): readonly string[] => {
      if (webDist === null) return [];
      const document = resolve(webDist, 'index.html');
      const stats = statFile(document);
      const shell =
        stats === null ? [] : documentStylesheetHrefs(document, stats);
      // The shell stylesheet comes first, so the theme of the application wins
      // the cascade, and every other emitted stylesheet follows it. The page
      // holds no script, so it cannot load one when it finds that it needs one
      // (record 0060).
      const emitted = builtStylesheetHrefs(resolve(webDist, 'assets'));
      return [...shell, ...emitted.filter((href) => !shell.includes(href))];
    },
    /**
     * Every view of a published link carries the link preview of the shell,
     * byte for byte (design 028). The block reads the configuration only, so
     * it is built once.
     */
    linkPreview: linkPreviewOf(config, webDist),
    /**
     * A note that holds a diagram or a code block runs the one script of a
     * published page, which draws a diagram in the frame that the editor uses
     * and copies a code block (records 0158 and 0174). A deployment that
     * serves no built assets answers none, and the page shows the source of
     * each diagram and each block with no copy action. The files of one build
     * do not change while it serves, so the build is read once, at the first
     * such note.
     */
    script: (): PublishedPageAssets | null => {
      if (pageAssets !== null) return pageAssets.value;
      const script = webDist === null ? null : publishedPageScriptHref(webDist);
      pageAssets = {
        value:
          script === null ? null : { script, frame: publishedDiagramFrameHref },
      };
      return pageAssets.value;
    },
  };
}
