/**
 * The classes of a rendered code block inside a body of prose (record 0174).
 *
 * `renderMarkdown` writes each code block as a `figure` of the class
 * `notes-code`, with its language in a `figcaption` of the class
 * `notes-code-label`. The published page and the documentation site both
 * show that figure, with the label at the top of the card and a copy control
 * at the other end of that top. This is the one recipe of the figure: the
 * place of the label, its face and colour, and the room of the top of the
 * card. Each surface puts it on the element that holds the rendered body.
 *
 * The published page is written by the server, which cannot import this
 * package, so it keeps a copy of this recipe and of the class names of
 * `@tidynotebook/markdown`. No test holds the copy to them, so change them
 * together.
 */
export const codeFigureClassName =
  'content-figure-notes-code:relative content-figure-notes-code:mx-0 content-figure-notes-code:my-4 content-pre:my-0 content-pre:pt-12 content-notes-code-label:absolute content-notes-code-label:left-4 content-notes-code-label:top-3 content-notes-code-label:z-10 content-notes-code-label:font-mono content-notes-code-label:text-secondary content-notes-code-label:text-muted';
