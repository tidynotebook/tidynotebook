/** Pure rewrites for portable references in stored Markdown. */
import { visit } from 'unist-util-visit';
import { linkDestinationRange, parseMarkdown } from './parse.ts';
import { classifyUrl } from './policy.ts';

export type ReferenceRewrite = {
  readonly text: string;
  readonly count: number;
};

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

/** A relative link or image, as the parse of its note found it. */
export type RelativeReference = {
  /** The path that the reference resolves to. */
  readonly path: string;
  /** The fragment as the author wrote it, with its `#`, or an empty text. */
  readonly fragment: string;
  /** Where the source holds the destination, when the source shows it. */
  readonly range: { readonly from: number; readonly to: number } | null;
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
 * destination of their own, `&` can start a character reference, and `:`
 * would make the path read as an address with a scheme. `%` comes first so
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

function rewrite(source: string, replacements: readonly Replacement[]): string {
  const parts: string[] = [];
  let end = 0;
  for (const item of [...replacements].sort(
    (left, right) => left.from - right.from,
  )) {
    parts.push(source.slice(end, item.from), item.text);
    end = item.to;
  }
  return `${parts.join('')}${source.slice(end)}`;
}

/** Finds every relative link and image of a note at `sourcePath`. */
export function relativeReferences(
  source: string,
  sourcePath: string,
): readonly RelativeReference[] {
  const references: RelativeReference[] = [];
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
    references.push({
      path: target.path,
      fragment: hash === -1 ? '' : node.url.slice(hash),
      range: linkDestinationRange(node, shift) ?? null,
    });
  });
  return references;
}

function replaceReferences(
  source: string,
  references: readonly RelativeReference[],
  destination: (path: string, fragment: string) => string | null,
): ReferenceRewrite {
  const replacements: Replacement[] = [];
  for (const { path, fragment, range } of references) {
    const text = destination(path, fragment);
    if (text !== null && range !== null) replacements.push({ ...range, text });
  }
  return { text: rewrite(source, replacements), count: replacements.length };
}

/**
 * Rewrites the destination of every relative link and image.
 *
 * `destination` receives the path that a relative reference resolves to from
 * `sourcePath`, and the fragment as the author wrote it, with its `#` or as an
 * empty text. It answers the new destination, or `null` to keep the reference
 * as written. Every other destination and every other character of the source
 * stays as it is.
 */
export function mapRelativeReferences(
  source: string,
  sourcePath: string,
  destination: (path: string, fragment: string) => string | null,
): ReferenceRewrite {
  return replaceReferences(
    source,
    relativeReferences(source, sourcePath),
    destination,
  );
}

/**
 * Rewrites links when their source or target path moves.
 *
 * The source goes to `nextSourcePath`, or else to where `movedPaths` sends its
 * path. An older version needs its own destination, because another note can
 * have its path now.
 */
export function rewriteRelativeReferences(
  source: string,
  sourcePath: string,
  movedPaths: ReadonlyMap<string, string>,
  nextSourcePath?: string,
): ReferenceRewrite {
  return moveReferences(
    source,
    sourcePath,
    relativeReferences(source, sourcePath),
    movedPaths,
    nextSourcePath,
  );
}

/** {@link rewriteRelativeReferences}, with the references of an earlier parse. */
export function moveReferences(
  source: string,
  sourcePath: string,
  references: readonly RelativeReference[],
  movedPaths: ReadonlyMap<string, string>,
  nextSourcePath = movedPaths.get(sourcePath) ?? sourcePath,
): ReferenceRewrite {
  return replaceReferences(source, references, (path, fragment) => {
    const nextTargetPath = movedPaths.get(path) ?? path;
    if (nextSourcePath === sourcePath && nextTargetPath === path) return null;
    return `${portableRelativePath(nextSourcePath, nextTargetPath)}${fragment}`;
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
          text: `${portableRelativePath(sourcePath, targetPath)}${fragment}`,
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
