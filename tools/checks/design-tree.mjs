import { record } from '../workspace.mjs';

/** The one file that declares the face and the palette names. */
export const stylesheet = 'packages/ui/src/theme.css';

/**
 * What this check reads in one repository, and the rules that it applies.
 *
 * @typedef {object} DesignTree
 * @property {readonly string[]} directories The trees that the check reads.
 * @property {readonly string[]} files The files outside those trees.
 * @property {readonly string[]} themes Other stylesheets with names of the palette.
 * @property {readonly string[]} colourless The stylesheets that may hold no colour value.
 * @property {readonly string[]} features The directories that take all spacing from components.
 * @property {readonly string[]} components The directories that own spacing.
 * @property {readonly string[]} tooltips The directories that use the shared tooltip.
 * @property {readonly string[]} contentVariants The files that may style rendered content.
 * @property {Readonly<Record<string, readonly string[]>>} spacing Named spacing classes, by the start of the path.
 * @property {readonly string[]} [rules] The rules to apply. All rules apply when it is absent.
 */

/**
 * The editor adapter writes presentation in TypeScript, so it is design code
 * and it is held to the design rules.
 *
 * The published page and the legal page are documents that two files of the
 * server write, and they read the class strings of the application, so they are
 * design code as well. Nothing else of the server is. The shell document of the
 * application is the entry of every screen, and its body carries classes too.
 *
 * @type {DesignTree}
 */
export const repositoryTree = {
  directories: [
    'apps/web/src',
    'apps/docs/src',
    'packages/ui/src',
    'packages/editor/src',
  ],
  files: [
    'apps/server/src/routes/published-document.ts',
    'apps/server/src/routes/legal-document.ts',
    'apps/web/index.html',
  ],
  themes: [],
  colourless: [],
  features: ['apps/web/src/'],
  components: ['packages/ui/src/'],
  tooltips: ['apps/web/', 'packages/editor/', 'packages/ui/'],
  contentVariants: [
    'packages/ui/src/static.ts',
    'packages/ui/src/preview-surface.tsx',
    'packages/ui/src/code-figure.ts',
    'packages/ui/src/dialog-classes.ts',
    'apps/docs/src/page.ts',
  ],
  spacing: {
    'packages/ui/src/': [
      'py-menu-row',
      'py-list-row',
      'pt-list-row',
      'py-tree-row',
      'py-touch-row',
      'pt-touch-row',
      'pb-touch-row',
      'py-field-block',
      'py-dialog-edge',
      'gap-dialog-edge',
      'gap-dialog-gap',
      'gap-dialog-row',
      'pe-select-edge',
      'ps-search-room',
      'px-hairline',
      'ms-note-toolbar-edge',
      'ms-note-toolbar-touch-edge',
      '-me-icon-button-edge',
      '-me-touch-icon-button-edge',
      '-mx-hairline',
      '-me-hairline',
      'ps-control-surface',
      'pe-row-end',
      '-me-row-end',
      'pe-person-row-end',
      '-me-person-row-end',
      '-my-touch-row',
    ],
    'packages/ui/src/static.ts': ['ps-note-indent'],
  },
};

/** @param {readonly string[]} prefixes @param {string} path */
export function within(prefixes, path) {
  return prefixes.some((prefix) => path.startsWith(prefix));
}

/** @param {string} path @param {DesignTree} [tree] */
export function spacingScope(path, tree = repositoryTree) {
  return (
    within([...tree.features, ...tree.components], path) &&
    /\.(?:tsx?|css)$/.test(path) &&
    !path.endsWith('.test.ts')
  );
}
/** @typedef {{file:string,rule:string,match:string}} DesignProblem */
/** @param {DesignProblem} item */
export function problemKey(item) {
  return `${item.file}:${item.rule}:${item.match}`;
}
/** @param {Record<string, unknown>} node @returns {string} */
export function attributeName(node) {
  const name = record(node.name);
  return typeof name.name === 'string' ? name.name : '';
}
