import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  build,
  defaultClientConditions,
  defineConfig,
  type Plugin,
} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {
  appIcons,
  rootIcons,
  emittedImages,
  iconBuiltAddress,
  iconDirectory,
  iconLinkElements,
  iconSourceAddress,
  iconSourceAddresses,
  type IconAddresses,
} from './src/pwa/icons.ts';
import { precacheWorker } from './src/pwa/precache.ts';
import { appShortcuts, shareFields, sharePath } from './src/pwa/app-entries.ts';
import { textFileTypes } from './src/pwa/text-files.ts';
import { debugIds } from './src/debug-ids.ts';
import { environmentBuild, withBuild } from './src/app-build.ts';
import {
  allowedMediaTypes,
  productName,
  productShortName,
  type AppBuild,
} from '@tidynotebook/core';
import { defaultThemeFor } from '@tidynotebook/ui';
import { devicePaletteCss, themeRegistryData } from './src/lib/first-paint.ts';
import { startFailureMarkup, startLoadingMarkup } from './src/start-failure.ts';
import { preloadOnlyUncontrolled } from './src/pwa/module-preload.ts';
import {
  fontAddresses,
  frameDocumentSource,
  inlineFontFaces,
} from './src/diagram/frame-document.ts';

// The JSX transform comes from Vite's built-in esbuild support with the
// automatic runtime, so no framework plugin is needed for the production
// build. The React plugin runs in the development server only, where it keeps
// the state of the page after an edit of a component. TypeScript package
// output stays in `dist`, while deployable browser assets use `dist/web`. This
// separation lets every Vite build clean all old hashed assets without
// deleting package declarations or compiled modules.
//
// The diagram frame is built on its own and emitted as one self-contained
// document; see `diagramFrame` below.
//
// The installed worker is compiled by `precacheWorker` in
// `src/pwa/precache.ts`, which writes the addresses of this build and the
// name of their cache into it. Registration performs no skip waiting on its
// own, so old assets stay installed while old clients remain active and the
// update applies only after local persistence succeeds. The worker takes the
// open pages only at the end of the first install, and it registers after the
// `load` event, so it never competes with the document that installs it.
// Background Sync is never used; the foreground tab drives sync.
//
// After the build, `tools/release/precompress-assets.mjs` writes a `.br` and a `.gz`
// neighbour for every compressible emitted file. The Fastify static handler
// serves the one that the browser accepts, so nothing is compressed per
// request. A `.map` file is left uncompressed: no shipped file names it.

/** Matches the editor engine packages that load with the note surface. */
const editorEngine =
  /[\\/]node_modules[\\/](?:@codemirror[\\/](?:autocomplete|commands|lang-markdown|lang-yaml|language|search|state|view)|style-mod|w3c-keyname|crelt)[\\/]/;

/**
 * Matches the script modules of the application and the workspace packages.
 * A stylesheet stays with the entry, so the build keeps the name `main` for
 * the stylesheet of the application, and a published page, which takes every
 * stylesheet in the order of its name, keeps the same cascade.
 */
const startModule =
  /[\\/](?:apps[\\/]web[\\/]src|packages[\\/][^\\/]+[\\/]dist)[\\/][^?]*\.(?:js|tsx?)$/;

/** Matches the script modules of the libraries. */
const startLibrary = /[\\/]node_modules[\\/][^?]*\.[cm]?js$/;

/** The module that `index.html` loads, which keeps the `main` chunk. */
const entryModule = '/src/main.tsx';

/**
 * Matches the modules of the application itself. The graph also names modules
 * that a package index exports and that no code uses, so a chunk that follows
 * the packages loads the editor with the frame.
 */
const applicationModule = /[\\/]apps[\\/]web[\\/]src[\\/]/;

/** The module that each page of a workspace loads first. */
const shellModule = 'src/shell/shell.tsx';

/**
 * The pages that open without the shell. A module that one of them imports
 * goes to the `frame-shared` chunk, so a sign-in does not load the workspace.
 */
const pagesWithoutShell = [
  'src/features/accounts/accounts.tsx',
  'src/features/accounts/invitation.tsx',
  'src/features/accounts/join-workspace.tsx',
  'src/features/accounts/password-reset.tsx',
  'src/features/accounts/portal.tsx',
  'src/features/accounts/sign-up.tsx',
  'src/features/oauth/oauth-pages.tsx',
  'src/shell/not-found.tsx',
];

/**
 * Matches the package modules that each workspace page loads with the frame,
 * and that no page without the shell loads.
 */
const framePart =
  /\/packages\/(?:core\/dist\/(?:daily-notes\/path|dates\/(?:calendar|clock|format)|files\/read|tasks\/time|templates\/model|workspaces\/collaboration)|ui\/dist\/(?:deferred-dialog|dialog-loading|held-typing))\.js$/;

/** The module of the page of tasks, which the router loads after the shell. */
const tasksPage = 'src/features/tasks/tasks-page.tsx';

/** The parts of the page of notes that a start loads after the shell. */
const notesPages = ['src/features/notes/notes-home.tsx', 'src/shell/tree.tsx'];

/**
 * Matches the package modules that the page of tasks shares with a later part.
 * The graph cannot find them, because it stops at the index of a package. A
 * new one that is not here gets a small file of its own, and then the file
 * limit of `tools/performance/bundle-budget.mjs` fails and names this constant.
 */
const taskRowsPart =
  /\/packages\/(?:core\/dist\/(?:identity\/actor|tasks\/(?:lifecycle|model|occurrence|sort|steps))|ui\/dist\/(?:priority-mark|task-row-classes))\.js$/;

/** The package module that each page loads, also a page without the shell. */
const frameSharedPart = /\/packages\/core\/dist\/files\/path\.js$/;

/** The module graph that a chunk group reads. */
type ModuleGraph = {
  getModuleInfo: (id: string) => {
    readonly importedIds: readonly string[];
    readonly dynamicallyImportedIds: readonly string[];
  } | null;
};

/** The pages and every application module that they import statically. */
function reachedModules(
  pages: readonly string[],
  graph: ModuleGraph,
): Set<string> {
  const modules = new Set(pages);
  for (const id of modules)
    for (const imported of graph.getModuleInfo(id)?.importedIds ?? [])
      if (applicationModule.test(imported) && startModule.test(imported))
        modules.add(imported);
  return modules;
}

/** Every application module that can load while `page` does not. */
function modulesWithout(
  page: string,
  entry: string,
  graph: ModuleGraph,
): Set<string> {
  const modules = new Set([entry]);
  for (const id of modules) {
    const info = graph.getModuleInfo(id);
    for (const imported of [
      ...(info?.importedIds ?? []),
      ...(info?.dynamicallyImportedIds ?? []),
    ])
      if (applicationModule.test(imported) && imported !== page)
        modules.add(imported);
  }
  return modules;
}

/**
 * Names the chunk of the application modules that a start always loads.
 *
 * `frame` holds what the shell imports, and what the page of notes and the
 * page of tasks both import. `task-rows` holds what the page of tasks shares
 * with a part that can open without it, such as the tasks of a note, and
 * `tasks-page` holds the rest of that page. The graph tells all this, so a new
 * module goes to its chunk with no change here.
 *
 * The automatic split writes many of them as small files of their own, because
 * a lazy page imports each one as well. A workspace page loads all of them
 * with the shell, so one file costs it no more code, and one file compresses
 * better than many small ones. The shell keeps its own chunk, because
 * `tools/performance/first-route.ts` finds it by name.
 */
function startChunk(
  directory: string,
): (id: string, graph: ModuleGraph) => string | null {
  const paths = (pages: readonly string[]): readonly string[] =>
    pages.map((page) => resolve(directory, page));
  const shell = resolve(directory, shellModule);
  let names: ReadonlyMap<string, string> | undefined;
  const chunkNames = (graph: ModuleGraph): ReadonlyMap<string, string> => {
    const shared = reachedModules(paths(pagesWithoutShell), graph);
    const frame = reachedModules([shell], graph);
    const notes = reachedModules(paths(notesPages), graph);
    const found = new Map<string, string>();
    const tasks = resolve(directory, tasksPage);
    const elsewhere = modulesWithout(
      tasks,
      resolve(directory, `.${entryModule}`),
      graph,
    );
    for (const id of reachedModules([tasks], graph))
      found.set(id, elsewhere.has(id) ? 'task-rows' : 'tasks-page');
    for (const id of notes) if (found.has(id)) found.set(id, 'frame');
    for (const id of frame)
      found.set(id, shared.has(id) ? 'frame-shared' : 'frame');
    found.delete(shell);
    return found;
  };
  return (id, graph) => {
    names ??= chunkNames(graph);
    if (framePart.test(id)) return 'frame';
    if (frameSharedPart.test(id)) return 'frame-shared';
    if (taskRowsPart.test(id)) return 'task-rows';
    return names.get(id) ?? null;
  };
}

/** The built location of the diagram frame, matching the development path. */
const framePath = 'src/diagram/frame.html';

/** The placeholder that the theme data replaces inside the shell document. */
const themePlaceholder = '__TIDYNOTEBOOK_THEMES__';

/** The placeholder of the product name in the title and the description. */
const productNamePlaceholder = '__TIDYNOTEBOOK_PRODUCT_NAME__';

/** The placeholder of the first browser interface colour of the shell. */
const themeColourPlaceholder = '__TIDYNOTEBOOK_THEME_COLOUR__';

/** The served name of the installed application manifest. */
const manifestPath = 'manifest.webmanifest';

/** The placeholder that the icon links of the shell replace. */
const iconLinkPlaceholder = '__TIDYNOTEBOOK_ICON_LINKS__';

/**
 * The placeholders of the two screens of a start that failed before the
 * first render (`src/start-failure.ts`).
 */
const startFailurePlaceholders = {
  load: '__TIDYNOTEBOOK_FAILURE_LOAD__',
  stop: '__TIDYNOTEBOOK_FAILURE_STOP__',
} as const;

/** One icon of the installed application manifest. */
export type WebManifestIcon = {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose: string;
};

/** The installed application manifest, before it is serialized. */
export type WebManifestDocument = {
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: string;
  readonly orientation: string;
  readonly background_color: string;
  readonly theme_color: string;
  readonly icons: readonly WebManifestIcon[];
  readonly shortcuts: readonly {
    readonly name: string;
    readonly url: string;
  }[];
  readonly share_target: {
    readonly action: string;
    readonly method: string;
    readonly enctype: string;
    readonly params: {
      readonly title: string;
      readonly text: string;
      readonly url: string;
      readonly files: readonly {
        readonly name: string;
        readonly accept: readonly string[];
      }[];
    };
  };
  readonly file_handlers: readonly {
    readonly action: string;
    readonly accept: Readonly<Record<string, readonly string[]>>;
  }[];
};

/**
 * The installed application manifest.
 *
 * The interface colour is the page background of the default dark theme, so
 * the manifest cannot drift from the registry. A theme change repaints the
 * `theme-color` element of the live document as well.
 *
 * The shape is declared here, where the value is built, so a reader of the
 * text does not have to claim one.
 */
export function webManifestDocument(
  addresses: IconAddresses,
): WebManifestDocument {
  const theme = defaultThemeFor('dark');
  return {
    name: productName,
    short_name: productShortName,
    description: 'Offline notes with versioned history.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: theme.tokens.background,
    theme_color: theme.tokens.background,
    icons: appIcons
      .filter((icon) => icon.purpose !== null)
      .map((icon) => ({
        src: addresses[icon.file] ?? '',
        sizes: icon.sizes ?? 'any',
        type: icon.type,
        purpose: String(icon.purpose),
      })),
    shortcuts: appShortcuts,
    share_target: {
      action: sharePath,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        title: shareFields.title,
        text: shareFields.text,
        url: shareFields.url,
        files: [
          {
            name: shareFields.files,
            accept: [
              ...allowedMediaTypes,
              ...Object.entries(textFileTypes).flat(2),
            ],
          },
        ],
      },
    },
    file_handlers: [{ action: sharePath, accept: textFileTypes }],
  };
}

/** The installed application manifest, serialized. */
export function webManifest(addresses: IconAddresses): string {
  return `${JSON.stringify(webManifestDocument(addresses), null, 2)}\n`;
}

/** The one application stylesheet, which the palette below joins. */
const applicationStylesheet = resolve(import.meta.dirname, 'src/tailwind.css');

/**
 * Appends the palette of a page with no script to the one stylesheet.
 *
 * A published page and a legal page load this stylesheet and hold no script,
 * so the stylesheet itself states the Default palette of each preference of
 * the device. The text comes from the registry at the build, so
 * `src/tailwind.css` holds no colour value for it. It runs before the Tailwind
 * compiler, which then treats it as any other rule.
 */
function devicePalette(): Plugin {
  return {
    name: 'tidynotebook-device-palette',
    enforce: 'pre',
    transform(code: string, id: string): string | null {
      if (id.split('?')[0] !== applicationStylesheet) return null;
      return `${code}\n${devicePaletteCss()}`;
    },
  };
}

/**
 * Moves the preload links of the entry into a script that adds them only on
 * a load that no service worker controls. It runs after Vite wrote the links
 * into the shell.
 */
function entryPreload(): Plugin {
  return {
    name: 'tidynotebook-entry-preload',
    transformIndexHtml: {
      order: 'post',
      handler: (html: string): string => preloadOnlyUncontrolled(html),
    },
  };
}

/**
 * Emits every icon under a name that follows its bytes, and writes the
 * theme registry into the shell document and the manifest.
 *
 * The palette outputs are generated from `@tidynotebook/ui`, so a colour lives in
 * exactly one place: adding a theme changes one data file and nothing here
 * (audit UI-48). The icon addresses are generated from `appIcons`, so the
 * shell document and the manifest cannot name an icon the build does not
 * write, and a new drawing reaches every browser at once.
 *
 * The development server holds no build, so it answers the source address of
 * each icon and the manifest that names those addresses.
 */
function themeAssets(directory: string, appBuild: AppBuild): Plugin {
  /** The address of each icon of this build, filled before the shell. */
  let addresses: IconAddresses = iconSourceAddresses();

  /** The bytes of each icon, read once. */
  const bytes = new Map<string, Uint8Array>();

  /** Whether this run emits files. The development server emits none. */
  let emits = false;

  return {
    name: 'tidynotebook-theme-assets',
    configResolved(resolved): void {
      emits = resolved.command === 'build';
    },
    // The icons are read and named here, so the shell transform and the
    // manifest below both read one filled map. The development server holds
    // no emitted file, so it keeps the source address of each icon and the
    // middleware below answers it.
    async buildStart(): Promise<void> {
      if (!emits) return;
      const built: Record<string, string> = {};
      for (const icon of emittedImages) {
        const source = await readFile(
          resolve(directory, iconDirectory, icon.file),
        );
        bytes.set(icon.file, source);
        built[icon.file] = iconBuiltAddress(
          icon.file,
          createHash('sha256').update(source).digest('hex'),
        );
      }
      addresses = built;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html: string): string {
        return withBuild(html, appBuild)
          .replaceAll(productNamePlaceholder, productName)
          .replace(themePlaceholder, () => themeRegistryData())
          .replace(
            themeColourPlaceholder,
            () => defaultThemeFor('dark').tokens.background,
          )
          .replace(iconLinkPlaceholder, () => iconLinkElements(addresses))
          .replace('__TIDYNOTEBOOK_START_LOADING__', () => startLoadingMarkup())
          .replace(startFailurePlaceholders.load, () =>
            startFailureMarkup('load'),
          )
          .replace(startFailurePlaceholders.stop, () =>
            startFailureMarkup('stop'),
          );
      },
    },
    configureServer(server): void {
      server.middlewares.use((request, response, next): void => {
        const url = (request.url ?? '').split('?')[0] ?? '';
        if (url.startsWith(`/${manifestPath}`)) {
          response.setHeader('content-type', 'application/manifest+json');
          response.end(webManifest(addresses));
          return;
        }
        const icon = emittedImages.find(
          (one) =>
            iconSourceAddress(one.file) === url ||
            rootIcons.some(
              (root) => root.file === one.file && `/${root.path}` === url,
            ),
        );
        if (icon === undefined) {
          next();
          return;
        }
        response.setHeader('content-type', icon.type);
        readFile(resolve(directory, iconDirectory, icon.file)).then(
          (source) => {
            response.end(source);
          },
          () => {
            next();
          },
        );
      });
    },
    generateBundle(): void {
      for (const icon of emittedImages) {
        const source = bytes.get(icon.file);
        const fileName = addresses[icon.file];
        if (source === undefined || fileName === undefined)
          throw new Error(`The build read no bytes for ${icon.file}.`);
        this.emitFile({
          type: 'asset',
          fileName: fileName.slice(1),
          source,
        });
      }
      for (const icon of rootIcons) {
        const source = bytes.get(icon.file);
        if (source === undefined) throw new Error(`Missing icon: ${icon.file}`);
        this.emitFile({ type: 'asset', fileName: icon.path, source });
      }
      this.emitFile({
        type: 'asset',
        fileName: manifestPath,
        source: webManifest(addresses),
      });
    },
  };
}

/**
 * Emits the diagram frame as one self-contained document.
 *
 * The frame runs sandboxed without `allow-same-origin`, so its origin is
 * opaque and every request it makes is cross origin. A normal build splits
 * Mermaid into chunks that the frame then cannot load, which is exactly the
 * failure QA-04 recorded. This plugin builds the frame entry with code
 * splitting disabled and writes the script and stylesheet into the HTML.
 * The frame makes no further network requests.
 *
 * The frame entry imports `src/tailwind.css` as the application does, and
 * the nested build compiles it with the same Tailwind plugin, so the frame
 * sets its text in the face of the product and holds no style of its own. A
 * face file of `public/fonts` would be a cross origin request as well, so each
 * one travels inside the stylesheet (`src/diagram/frame-document.ts`).
 *
 * The nested build sets `configFile: false`, so it never loads this
 * configuration again and cannot recurse.
 */
function diagramFrame(directory: string): Plugin {
  return {
    name: 'tidynotebook-diagram-frame',
    apply: 'build',
    async generateBundle(): Promise<void> {
      const result = await build({
        configFile: false,
        root: directory,
        logLevel: 'warn',
        plugins: [tailwindcss()],
        build: {
          write: false,
          target: 'es2024',
          minify: true,
          // One stylesheet beside the script, which the plugin writes into
          // the document, and no code that injects a style at run time.
          cssCodeSplit: false,
          rollupOptions: {
            input: resolve(directory, 'src/diagram/frame-main.ts'),
            output: { format: 'iife', codeSplitting: false },
          },
        },
      });
      const outputs = (Array.isArray(result) ? result : [result]).flatMap(
        (one) => ('output' in one ? one.output : []),
      );
      const code = outputs
        .filter((chunk) => chunk.type === 'chunk')
        .map((chunk) => chunk.code)
        .join('\n');
      const styles = outputs
        .filter(
          (asset) => asset.type === 'asset' && asset.fileName.endsWith('.css'),
        )
        .map((asset) => String(asset.type === 'asset' ? asset.source : ''))
        .join('\n');
      const fonts = new Map<string, string>();
      for (const address of fontAddresses(styles)) {
        const bytes = await readFile(
          resolve(directory, 'public', `.${address}`),
        );
        fonts.set(address, bytes.toString('base64'));
      }
      const template = await readFile(
        resolve(directory, 'src/diagram/frame.html'),
        'utf8',
      );
      const source = frameDocumentSource(
        template,
        inlineFontFaces(styles, fonts),
        code,
      );
      this.emitFile({ type: 'asset', fileName: framePath, source });
    },
  };
}

/**
 * The name of the one script of a published page, before its hash.
 *
 * `publishedPageScriptHref` in `apps/server/src/plugins/static-assets.ts`
 * finds the file by this name. No test holds the two together, so change
 * them together.
 */
export const publishedPageScriptName = 'published-page';

/**
 * Emits the one script of a published page as one file, which draws its
 * diagrams and copies its code blocks.
 *
 * The content policy of a published page names this one file by its address,
 * so the script cannot load a chunk of its own. This plugin builds the entry
 * alone with code splitting disabled, as `diagramFrame` does, and emits it
 * under a name that carries the hash of its bytes, so the browser keeps it as
 * long as it likes.
 */
function publishedPageScript(directory: string): Plugin {
  return {
    name: 'tidynotebook-published-page-script',
    apply: 'build',
    async generateBundle(): Promise<void> {
      const result = await build({
        configFile: false,
        root: directory,
        logLevel: 'warn',
        build: {
          write: false,
          target: 'es2024',
          minify: true,
          rollupOptions: {
            input: resolve(directory, 'src/published/page.ts'),
            output: { format: 'iife', codeSplitting: false },
          },
        },
      });
      const code = (Array.isArray(result) ? result : [result])
        .flatMap((one) => ('output' in one ? one.output : []))
        .filter((chunk) => chunk.type === 'chunk')
        .map((chunk) => chunk.code)
        .join('\n');
      if (code === '')
        throw new Error('The script of a published page is empty.');
      const hash = createHash('sha256')
        .update(code)
        .digest('base64url')
        .slice(0, 8);
      this.emitFile({
        type: 'asset',
        fileName: `assets/${publishedPageScriptName}-${hash}.js`,
        source: code,
      });
    },
  };
}

const appBuild = environmentBuild(process.env);

export default defineConfig(({ command }) => ({
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    // A source map is emitted but no shipped file names it, so no browser
    // downloads one and an operator who keeps the build can still resolve a
    // stack trace.
    sourcemap: 'hidden',
    target: 'es2024',
    // Every asset is emitted as a file of its own. An inlined asset becomes a
    // `data:` URL, and the content policy of the shell permits a font only
    // from the origin, so an inlined font is blocked and the console reports
    // a policy violation. A file also stays cacheable on its own.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { main: 'index.html' },
      output: {
        // Keep the editor and its static dependencies in one chunk. This
        // keeps the shared runtime helpers out of the editor chunk, so
        // opening All notes does not load the editor. The optional fence
        // parsers keep their dynamic imports.
        codeSplitting: {
          groups: [
            {
              name: 'notice-coordinator',
              test: /\/packages\/sync\/dist\/notice-coordinator\.js$/,
              includeDependenciesRecursively: false,
            },
            { name: 'editor', test: editorEngine },
            // The frame shares these controls with the route. One chunk lets the
            // browser download and decompress their shared code once.
            {
              name: 'ui-frame',
              test: /\/packages\/ui\/dist\/(?:controls|control-classes|layout|layout-classes|primitives|field-classes|frame-classes|frame-side|icons|motion|loading|notice|menu|dialog|application-content|typography|overlay-position)\.js$/,
            },
            // The start needs none of these parts, and a note needs most of
            // them. One file saves a note six small requests.
            {
              name: 'ui-page',
              test: /\/packages\/ui\/dist\/(?:choice-controls|fields|form-field-classes|menu-choice|meta-facts|note-classes|page-icons|page-primitives|strip-classes)\.js$/,
              includeDependenciesRecursively: false,
            },
            // An open note and the palette draw the glyphs that no start needs.
            {
              name: 'later-icons',
              test: /\/(?:packages\/ui\/dist\/(?:text-icons|table-icons)\.js|src\/shell\/every-action-icon\.tsx)$/,
              includeDependenciesRecursively: false,
            },
            // Every start loads the static imports of the entry, so one file
            // for the libraries and one for the application code cost no
            // route more bytes. Each file is compressed alone, and the many
            // small files of the automatic split cost about 13 KiB of gzip.
            // The entry stays in `main`, and no library imports application
            // code, so the start files import no chunk that imports them.
            {
              name: 'start-libraries',
              tags: ['$initial'],
              test: startLibrary,
              includeDependenciesRecursively: false,
            },
            {
              name: 'start',
              tags: ['$initial'],
              test: (id) => startModule.test(id) && !id.endsWith(entryModule),
              includeDependenciesRecursively: false,
            },
            {
              name: startChunk(import.meta.dirname),
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
  // The development server reads the workspace packages from source, so an
  // edit in one of them reaches the browser with no build.
  ...(command === 'serve'
    ? { resolve: { conditions: ['source', ...defaultClientConditions] } }
    : {}),
  server: {
    port: 5173,
  },
  worker: {
    plugins: () => [
      {
        name: 'tidynotebook-worker-markdown',
        enforce: 'pre',
        resolveId(source, importer): string | undefined {
          if (source !== 'decode-named-character-reference' || !importer)
            return undefined;
          // The default decoder needs no DOM. The browser export uses one.
          return createRequire(importer).resolve(source);
        },
      },
    ],
  },
  plugins: [
    // First, so the Tailwind compiler reads the palette with the stylesheet.
    devicePalette(),
    tailwindcss(),
    themeAssets(import.meta.dirname, appBuild),
    ...(command === 'serve' ? [react()] : []),
    ...(command === 'build' ? [entryPreload()] : []),
    ...(command === 'build' ? [diagramFrame(import.meta.dirname)] : []),
    ...(command === 'build' ? [publishedPageScript(import.meta.dirname)] : []),
    ...(command === 'build' ? [debugIds()] : []),
    // Last, because its hook reads every emitted file of the build, including
    // the application manifest and the diagram frame that the two plugins
    // above emit.
    ...(command === 'build' ? [precacheWorker(appBuild)] : []),
  ],
}));
