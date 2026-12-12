/**
 * The one script of a published page (records 0158 and 0174).
 *
 * The server writes a published page with no script, and it names this file
 * only when the note holds a diagram, a code block, or inline math. The content policy of
 * that page names this file by its exact address, and the frame document of a
 * diagram only for a note that holds one, so nothing else runs. The build
 * emits this module alone, with no import, as
 * `assets/published-page-<hash>.js` (`publishedPageScript` in
 * `apps/web/vite.config.ts`).
 *
 * With no script, a reader reads the source of each diagram and each code
 * block with its language.
 */
import { observeInlineMathScroll, trackFocusInput } from '@tidynotebook/ui';
import { startCodeCopy } from './code-copy.ts';
import { startDiagrams } from './diagrams.ts';

trackFocusInput(document);
startDiagrams();
startCodeCopy();
observeInlineMathScroll(document);
