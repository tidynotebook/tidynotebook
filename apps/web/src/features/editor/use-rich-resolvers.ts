/** The parts of the note screen that the widgets of the text show. */
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { classifyUrl } from '@tidynotebook/markdown';
import type {
  DiagramHandle,
  ImageOpenRequest,
  RichWidgetResolvers,
} from '@tidynotebook/editor';
import { useTheme } from '../../app/theme.ts';
import { createDiagramWidget, diagramFramePath } from '../../diagram/widget.ts';

type RenderMath = (source: string, display: boolean) => string;

/** The next text shows its formulas at once, so it has its height from the start. */
let loadedMath: RenderMath | null = null;

/**
 * The renderer of a formula. KaTeX and its stylesheet load after the first
 * paint, and the answer is `null` until then.
 */
function useMathRenderer(): RenderMath | null {
  const [renderMath, setRenderMath] = useState(() => loadedMath);
  useEffect(() => {
    let cancelled = false;
    void import('../../lib/markdown.ts').then((module) => {
      loadedMath = module.renderMath;
      if (!cancelled) setRenderMath(() => loadedMath);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return renderMath;
}

/**
 * The resolvers of one open text. Their identity changes only with a part that
 * the widgets show, never with a keystroke, because a new one draws every
 * widget again (MD-10).
 */
export function useRichResolvers({
  attachmentUrls,
  pathRef,
  openImage,
}: {
  readonly attachmentUrls: ReadonlyMap<string, string>;
  /** The path of the note, which resolves its relative picture links. */
  readonly pathRef: RefObject<string>;
  readonly openImage?: ((request: ImageOpenRequest) => void) | undefined;
}): RichWidgetResolvers {
  const { resolved: theme } = useTheme();
  const renderMath = useMathRenderer();
  return useMemo(
    () => ({
      renderMath: renderMath ?? undefined,
      resolveAttachment: (destination: string): string | null => {
        const target = classifyUrl(destination, pathRef.current);
        const key =
          target.kind === 'attachment'
            ? target.id
            : target.kind === 'relative'
              ? target.path
              : null;
        return key === null ? null : (attachmentUrls.get(key) ?? null);
      },
      createDiagram: (source: string): DiagramHandle =>
        createDiagramWidget({ source, theme, framePath: diagramFramePath }),
      onOpenImage: openImage,
    }),
    [attachmentUrls, pathRef, renderMath, theme, openImage],
  );
}
