/**
 * The component gallery of `pnpm dev`, at `/gallery`.
 *
 * Each appearance is a frame with its own document, so an overlay, an
 * identifier and a media query of one theme never reach the other. The
 * address holds the whole choice. This folder is outside every source of the
 * stylesheet, so a class that only the gallery names does not reach the
 * product.
 */
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  applyThemeToDocument,
  defaultThemeFor,
  findThemeFamily,
  installTooltips,
  ListRow,
  NavigationHeading,
  SectionHeading,
  SelectField,
  Stack,
  themeFamilies,
  themeOfFamily,
  trackFocusInput,
} from '../src/index.ts';
import * as ui from '../src/index.ts';
import { controls } from './controls.tsx';
import { feedback } from './feedback.tsx';
import { layout } from './layout.tsx';
import { overlays } from './overlays.tsx';
import type { Story } from './story.tsx';

const storyGroups: Readonly<Record<string, readonly Story[]>> = {
  Controls: controls,
  Feedback: feedback,
  Overlays: overlays,
  Layout: layout,
};
const choice = new URLSearchParams(window.location.search);
const stories = Object.values(storyGroups).flat();
const story = stories.find(({ name }) => name === choice.get('story'));
const family = findThemeFamily(choice.get('family') ?? '');
const frame = choice.get('frame');

function address(changes: Readonly<Record<string, string>>): string {
  const next = new URLSearchParams(choice);
  for (const [name, value] of Object.entries(changes)) next.set(name, value);
  return `?${next.toString()}`;
}

/** The components of the package that no story shows. */
function missing(): string[] {
  const shown = new Set<string>(stories.flatMap(({ shows }) => shows));
  return Object.entries(ui)
    .filter(
      ([name, value]) =>
        typeof value === 'function' &&
        /^[A-Z]/.test(name) &&
        !name.endsWith('Icon') &&
        !shown.has(name),
    )
    .map(([name]) => name);
}

function States({ shown }: { readonly shown: Story }): ReactNode {
  return (
    <Stack gap={8} pad={4}>
      {Object.entries(shown.states).map(([name, State]) => (
        <section key={name} aria-label={name}>
          <Stack gap={2}>
            <SectionHeading label={name} />
            <State />
          </Stack>
        </section>
      ))}
    </Stack>
  );
}

function Navigation(): ReactNode {
  const without = missing();
  return (
    <nav
      aria-label="Components"
      style={{ width: '15rem', flexShrink: 0, overflowY: 'auto' }}
    >
      <Stack gap={4} pad={2}>
        <SelectField
          id="gallery-family"
          label="Theme"
          value={family?.id ?? 'default'}
          options={themeFamilies.map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
          onChange={(id) => window.location.assign(address({ family: id }))}
        />
        {Object.entries(storyGroups).map(([group, items]) => (
          <div key={group}>
            <NavigationHeading>{group}</NavigationHeading>
            <ul>
              {items.map(({ name }) => (
                <ListRow
                  key={name}
                  label={name}
                  href={address({ story: name })}
                  current={name === (story ?? stories[0])?.name}
                />
              ))}
            </ul>
          </div>
        ))}
        {without.length === 0 ? null : (
          <p>No example yet: {without.join(', ')}</p>
        )}
      </Stack>
    </nav>
  );
}

function Gallery(): ReactNode {
  const name = (story ?? stories[0])?.name ?? '';
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <Navigation />
      {(['light', 'dark'] as const).map((appearance) => (
        <iframe
          key={appearance}
          title={`${name}, ${appearance}`}
          src={address({ story: name, frame: appearance })}
          style={{ flex: 1, minWidth: 0, border: 0 }}
        />
      ))}
    </div>
  );
}

const appearance = frame === 'dark' ? 'dark' : 'light';
applyThemeToDocument(
  family === null
    ? defaultThemeFor(appearance)
    : themeOfFamily(family, appearance),
);
trackFocusInput(document);
installTooltips();

const root = document.getElementById('root');
if (root === null) throw new Error('The gallery root is missing.');
createRoot(root).render(
  <StrictMode>
    {frame !== null && story !== undefined ? (
      <States shown={story} />
    ) : (
      <Gallery />
    )}
  </StrictMode>,
);
