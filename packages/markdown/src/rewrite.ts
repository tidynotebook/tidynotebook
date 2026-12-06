/** Pure rewrites for portable references in stored Markdown. */
import { visit } from 'unist-util-visit';
import { linkDestinationRange, parseMarkdown } from './parse.ts';
import { classifyUrl } from './policy.ts';

export type ReferenceRewrite = {
  readonly text: string;
  readonly count: number;
};

/** Keeps the written target visible as text when its identity is gone. */
export const unresolvedLink = Symbol('unresolved link');

export type LegacyReferenceMap = {
  readonly notes: ReadonlyMap<string, string>;
  readonly attachments: ReadonlyMap<string, string>;
};

export type PortableMigration = ReferenceRewrite & {
  readonly deadReferences: readonly string[];
};

type Replacement = {
  readonly from: number;
  readonly to: number;
  readonly text: string;
};

function folder(path: string): readonly string[] {
  const parts = path.split('/');
  parts.pop();
  return parts;
}

/**
 * The characters that a path segment cannot hold as they are, with their
 * escape, in the order the escape runs.
 *
 * A space and a parenthesis would end a Markdown destination, `#` and `?`
 * would start a fragment and a query, `<` and `>` would start or end a
 * destination of their own, `&` can start a character reference, `|` can
 * end a table cell, and `:` can start a URL scheme. `%` comes first so
 * the other escapes stay intact.
 */
const pathEscapes: readonly (readonly [string, string])[] = [
  ['%', '%25'],
  ['&', '%26'],
  [' ', '%20'],
  ['(', '%28'],
  [')', '%29'],
  ['#', '%23'],
  ['?', '%3F'],
  ['<', '%3C'],
  ['>', '%3E'],
  [':', '%3A'],
  ['|', '%7C'],
];

/** Returns the portable path of `targetPath` seen from `sourcePath`. */
export function portableRelativePath(
  sourcePath: string,
  targetPath: string,
): string {
  const source = folder(sourcePath);
  const target = targetPath.split('/');
  let shared = 0;
  while (
    shared < source.length &&
    shared < target.length - 1 &&
    source[shared] === target[shared]
  )
    shared += 1;
  const parts = [
    ...Array.from({ length: source.length - shared }, () => '..'),
    ...target.slice(shared),
  ];
  return pathEscapes.reduce(
    (path, [character, escape]) => path.replaceAll(character, escape),
    parts.join('/'),
  );
}

export function portableLinkDestination(
  sourcePath: string,
  targetPath: string,
  fragment: string,
): string {
  return `${portableRelativePath(sourcePath, targetPath)}${fragment}`;
}

function rewrite(source: string, replacements: readonly Replacement[]): string {
  let result = source;
  for (const item of [...replacements].sort(
    (left, right) => right.from - left.from,
  ))
    result = `${result.slice(0, item.from)}${item.text}${result.slice(item.to)}`;
  return result;
}

/**
 * Rewrites the destination of every relative link and image.
 *
 * `destination` receives the path that a relative reference resolves to from
 * `sourcePath`, and the fragment as the author wrote it, with its `#` or as an
 * empty text. It answers the new destination, or `null` to keep the reference
 * as written. `unresolvedLink` keeps the reference as literal text.
 */
export function mapRelativeReferences(
  source: string,
  sourcePath: string,
  destination: (
    path: string,
    fragment: string,
  ) => string | null | typeof unresolvedLink,
): ReferenceRewrite {
  const replacements: Replacement[] = [];
  const shift = source.startsWith('\ufeff') ? 1 : 0;
  visit(parseMarkdown(source, { trackDestinations: true }), (node) => {
    if (
      node.type !== 'link' &&
      node.type !== 'image' &&
      node.type !== 'definition'
    )
      return;
    const target = classifyUrl(node.url, sourcePath);
    if (target.kind !== 'relative') return;
    const hash = node.url.indexOf('#');
    const fragment = hash === -1 ? '' : node.url.slice(hash);
    const text = destination(target.path, fragment);
    if (text === null) return;
    if (text === unresolvedLink) {
      const start = node.position?.start.offset;
      if (start === undefined) return;
      const from = start + shift + (node.type === 'image' ? 1 : 0);
      replacements.push({ from, to: from, text: '\\' });
      return;
    }
    const range = linkDestinationRange(node, shift);
    if (!range) return;
    replacements.push({ ...range, text });
  });
  return { text: rewrite(source, replacements), count: replacements.length };
}

/** Rewrites links when their source or target path moves. */
export function rewriteRelativeReferences(
  source: string,
  sourcePath: string,
  movedPaths: ReadonlyMap<string, string>,
  unresolvedPaths?: ReadonlySet<string>,
): ReferenceRewrite {
  const nextSourcePath = movedPaths.get(sourcePath) ?? sourcePath;
  return mapRelativeReferences(source, sourcePath, (path, fragment) => {
    if (unresolvedPaths?.has(path)) return unresolvedLink;
    const nextTargetPath = movedPaths.get(path) ?? path;
    if (nextSourcePath === sourcePath && nextTargetPath === path) return null;
    return portableLinkDestination(nextSourcePath, nextTargetPath, fragment);
  });
}

/** Rewrites the identifier references stored by version 0.1.0. */
export function migrateLegacyReferences(
  source: string,
  sourcePath: string,
  references: LegacyReferenceMap,
): PortableMigration {
  return prepareLegacyReferenceMigration(source, sourcePath).rewrite(
    references,
  );
}

export function prepareLegacyReferenceMigration(
  source: string,
  sourcePath: string,
) {
  const noteIds = new Set<string>();
  const attachmentIds = new Set<string>();
  const links: {
    readonly kind: 'note' | 'attachment';
    readonly id: string;
    readonly url: string;
    readonly range: ReturnType<typeof linkDestinationRange>;
  }[] = [];
  const shift = source.startsWith('\ufeff') ? 1 : 0;
  visit(parseMarkdown(source, { trackDestinations: true }), (node) => {
    if (
      node.type !== 'link' &&
      node.type !== 'image' &&
      node.type !== 'definition'
    )
      return;
    const target = classifyUrl(node.url, sourcePath);
    if (target.kind !== 'note' && target.kind !== 'attachment') return;
    const ids = target.kind === 'note' ? noteIds : attachmentIds;
    ids.add(target.id);
    links.push({
      kind: target.kind,
      id: target.id,
      url: node.url,
      range: linkDestinationRange(node, shift),
    });
  });
  return {
    noteIds,
    attachmentIds,
    rewrite: (references: LegacyReferenceMap): PortableMigration => {
      const replacements: Replacement[] = [];
      const deadReferences: string[] = [];
      for (const { kind, id, url, range } of links) {
        const paths =
          kind === 'note' ? references.notes : references.attachments;
        const targetPath = paths.get(id);
        if (targetPath === undefined) {
          deadReferences.push(url);
          continue;
        }
        if (!range) continue;
        const hash = url.indexOf('#');
        const fragment = hash === -1 ? '' : url.slice(hash);
        replacements.push({
          ...range,
          text: portableLinkDestination(sourcePath, targetPath, fragment),
        });
      }
      return {
        text: rewrite(source, replacements),
        count: replacements.length,
        deadReferences,
      };
    },
  };
}
