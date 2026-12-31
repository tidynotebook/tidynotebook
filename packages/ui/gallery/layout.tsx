import { useState, type ReactNode } from 'react';
import * as ui from '../src/index.ts';
import { Held, nothing, type Story } from './story.tsx';

const { Badge, Button, Card, Inline, Inset, ListRow, Stack } = ui;

/** A page with its side region, as the application frame draws them. */
function PageFrame(): ReactNode {
  const [side, setSide] = useState<HTMLElement | null>(null);
  return (
    <ui.FrameSideTarget value={{ element: side, overlay: false }}>
      <ui.Viewport>
        <ui.ApplicationContent sideRegion>
          <ui.Page
            sections={[
              { id: 'gallery-first', title: 'First section' },
              { id: 'gallery-second', title: 'Second section' },
            ]}
          >
            <ui.PageHeader title="Settings" />
            <h2 id="gallery-first">First section</h2>
            <h2 id="gallery-second">Second section</h2>
          </ui.Page>
        </ui.ApplicationContent>
      </ui.Viewport>
      <aside ref={setSide} style={{ position: 'absolute', right: 0, top: 0 }} />
    </ui.FrameSideTarget>
  );
}

export const layout: readonly Story[] = [
  {
    name: 'Page frame',
    shows: [
      'Viewport',
      'ApplicationContent',
      'PageRegion',
      'Page',
      'FrameSide',
    ],
    states: {
      'A message in place of a page': () => (
        <ui.PageRegion>
          <ui.Notice tone="problem" message="This note is not available." />
        </ui.PageRegion>
      ),
      'With a side region': () => (
        <div style={{ position: 'relative' }}>
          <PageFrame />
        </div>
      ),
    },
  },
  {
    name: 'Rows',
    shows: ['ListRow', 'DisclosureRow', 'MetaFacts', 'WrapText'],
    states: {
      'In a list': () => (
        <ul>
          <ListRow label="Plan" leading={<ui.FileTextIcon />} />
          <ListRow label="Selected" selected />
          <ListRow label="Current" current href="#gallery" />
          <ListRow label="Disabled" as="button" disabled />
        </ul>
      ),
      'With a value and an action': () => (
        <Stack gap={0}>
          <ListRow
            as="div"
            label="Language"
            value="English"
            trailing={{ kind: 'chevron' }}
          />
          <ListRow
            as="div"
            label="Passkey"
            help="Added in June"
            trailing={{
              kind: 'action',
              label: 'Remove',
              danger: true,
              onClick: nothing,
            }}
          />
          <ListRow
            as="div"
            label="Ada"
            details={<ui.MetaFacts facts={['Owner', 'Active today']} />}
            trailing={{ kind: 'menu', label: 'Actions', onClick: nothing }}
          />
          <ListRow
            as="div"
            label="Reminders"
            trailing={{ kind: 'switch', checked: true }}
          />
        </Stack>
      ),
      Disclosure: () => (
        <ui.DisclosureRow
          as="button"
          glyph={<ui.DisclosureIcon open={false} />}
        >
          Plans
        </ui.DisclosureRow>
      ),
      'Long text': () => (
        <p>
          <ui.WrapText>
            attachments/a-very-long-name-that-has-no-space-in-it.png
          </ui.WrapText>
        </p>
      ),
    },
  },
  {
    name: 'Headings',
    shows: [
      'PageHeader',
      'PageBackProvider',
      'SectionHeading',
      'NavigationHeading',
      'ContentHeader',
      'HeaderTitle',
      'HeaderSlot',
      'PanelHeader',
      'CollapsibleSection',
    ],
    states: {
      Page: () => (
        <ui.PageHeader
          title="All notes"
          description="24 notes in this workspace."
          actions={<Button>New note</Button>}
        />
      ),
      Section: () => (
        <Stack gap={4}>
          <ui.SectionHeading label="Overdue" count={3} danger />
          <ui.SectionHeading
            label="Today"
            count={2}
            divider
            action={<Button variant="ghost">Add</Button>}
          />
          <ui.NavigationHeading>Notes</ui.NavigationHeading>
        </Stack>
      ),
      Content: () => (
        <ui.ContentHeader divider="always" padX={4} padY={2}>
          <ui.HeaderSlot side="leading">
            <ui.PanelLeftIcon />
          </ui.HeaderSlot>
          <ui.HeaderTitle>Plan</ui.HeaderTitle>
          <ui.HeaderSlot side="trailing">
            <ui.MoreIcon />
          </ui.HeaderSlot>
        </ui.ContentHeader>
      ),
      Panel: () => <ui.PanelHeader>Outline</ui.PanelHeader>,
      Collapsible: () => (
        <Held initial={true}>
          {(open, set) => (
            <ui.CollapsibleSection
              id="gallery-section"
              title="Links to this note"
              open={open}
              onToggle={set}
            >
              <p>Plan links here.</p>
            </ui.CollapsibleSection>
          )}
        </Held>
      ),
    },
  },
  {
    name: 'Surfaces',
    shows: [
      'Card',
      'Panel',
      'PreviewBlock',
      'PreviewSurface',
      'SettingsSurface',
      'SettingsRowActions',
      'CanvasImage',
      'Divider',
    ],
    states: {
      Card: () => (
        <Card>
          <Inset pad={4}>The last backup is from today.</Inset>
        </Card>
      ),
      Panel: () => (
        <ui.Panel pad={4}>
          <p>Above the line</p>
          <ui.Divider />
          <p>Below the line</p>
        </ui.Panel>
      ),
      Preview: () => (
        <Stack gap={4}>
          <ui.PreviewBlock># Plan</ui.PreviewBlock>
          <ui.PreviewSurface>
            <Inset pad={4}>The text of a template</Inset>
          </ui.PreviewSurface>
        </Stack>
      ),
      Settings: () => (
        <ui.SettingsSurface>
          <ListRow
            as="div"
            label="Password"
            control={
              <ui.SettingsRowActions>
                <Button variant="secondary">Change</Button>
              </ui.SettingsRowActions>
            }
          />
        </ui.SettingsSurface>
      ),
      Image: () => (
        <ui.CanvasImage
          alt="A gray square"
          width={64}
          height={64}
          src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='gray'/%3E%3C/svg%3E"
        />
      ),
    },
  },
  {
    name: 'Spacing',
    shows: [
      'Stack',
      'Inline',
      'Inset',
      'Grid',
      'ContentGroups',
      'IconSlot',
      'Toolbar',
      'Rail',
    ],
    states: {
      Stack: () => (
        <Stack gap={2}>
          <Badge>One</Badge>
          <Badge>Two</Badge>
        </Stack>
      ),
      Inline: () => (
        <Inline gap={2} justify="between">
          <Badge>Start</Badge>
          <Badge>End</Badge>
        </Inline>
      ),
      Grid: () => (
        <ui.Grid gap={2} pad={4} className="grid-cols-2">
          <Badge>One</Badge>
          <Badge>Two</Badge>
          <Badge>Three</Badge>
        </ui.Grid>
      ),
      Groups: () => (
        <ui.ContentGroups>
          <Inset pad={2}>First group</Inset>
          <Inset pad={2}>Second group</Inset>
        </ui.ContentGroups>
      ),
      Toolbar: () => (
        <ui.Toolbar trailing={<Button variant="ghost">Done</Button>}>
          <ui.IconButton variant="ghost" label="Bold" glyph={<ui.BoldIcon />} />
          <ui.IconButton
            variant="ghost"
            label="Italic"
            glyph={<ui.ItalicIcon />}
          />
        </ui.Toolbar>
      ),
      Rail: () => (
        <ui.Rail aria-label="Views">
          <ui.IconSlot>
            <ui.FileTextIcon />
          </ui.IconSlot>
          <ui.IconSlot>
            <ui.TaskListIcon />
          </ui.IconSlot>
        </ui.Rail>
      ),
    },
  },
  {
    name: 'Scrolling',
    shows: ['Region', 'ScrollCueRegion'],
    states: {
      'Edges of a long list': () => (
        <div style={{ height: '10rem', display: 'flex' }}>
          <ui.ScrollCueRegion scroll="y" bounded>
            {Array.from({ length: 12 }, (_, at) => (
              <p key={at}>Line {at + 1}</p>
            ))}
          </ui.ScrollCueRegion>
        </div>
      ),
    },
  },
  {
    name: 'Themes',
    shows: ['ThemePreview', 'ThemeFamilyGrid'],
    states: {
      Families: () => (
        <ui.ThemeFamilyGrid>
          {ui.themes.map((theme) => (
            <li key={theme.id}>
              <ui.ThemePreview theme={theme} />
              {theme.id}
            </li>
          ))}
        </ui.ThemeFamilyGrid>
      ),
    },
  },
  {
    name: 'Typefaces',
    shows: ['TypefaceTile'],
    states: {
      Choices: () => (
        <Held initial="font-sans">
          {(value, set) => (
            <ui.Grid gap={2} className="grid-cols-2">
              {[
                ['font-sans', 'Sans'],
                ['font-specimen-serif', 'Serif'],
              ].map(([className = '', name = '']) => (
                <ui.TypefaceTile
                  key={className}
                  group="gallery-typeface"
                  value={className}
                  name={name}
                  typefaceClassName={className}
                  chosen={value === className}
                  onChoose={() => set(className)}
                />
              ))}
            </ui.Grid>
          )}
        </Held>
      ),
    },
  },
  {
    name: 'Accents',
    shows: ['AccentTile', 'ColourInput'],
    states: Object.fromEntries(
      (['light', 'dark'] as const).map((appearance) => [
        appearance,
        () => (
          <Held initial="#236b52">
            {(value, set) => (
              <Stack gap={2}>
                <ui.Grid gap={2} className="grid-cols-2 sm:grid-cols-4">
                  {ui.accents.map(({ id, name }) => (
                    <ui.AccentTile
                      key={id}
                      group={`gallery-accent-${appearance}`}
                      value={id}
                      name={name}
                      theme={ui.withAccent(ui.defaultThemeFor(appearance), id)}
                      chosen={value === id}
                      onChoose={() => set(id)}
                    />
                  ))}
                </ui.Grid>
                <ui.ColourInput
                  label="Your colour"
                  value={value.startsWith('#') ? value : '#236b52'}
                  onChange={set}
                />
              </Stack>
            )}
          </Held>
        ),
      ]),
    ),
  },
  {
    name: 'Colour picker',
    shows: ['ColourPicker'],
    states: Object.fromEntries(
      (['#7446a8', '#ffffff', '#000000'] as const).map((initial) => [
        initial,
        () => (
          <Held<string | null> initial={initial}>
            {(value, set) => (
              <ui.FieldGroup
                id={`gallery-colour-${initial.slice(1)}`}
                label="Icon colour"
                role="group"
              >
                <ui.ColourPicker
                  id={`gallery-colour-${initial.slice(1)}`}
                  value={value ?? initial}
                  onChange={set}
                  automatic={value === null}
                  onAutomatic={(automatic) => set(automatic ? null : initial)}
                />
              </ui.FieldGroup>
            )}
          </Held>
        ),
      ]),
    ),
  },
  {
    name: 'Footer of public pages',
    shows: ['PublicFooter'],
    states: {
      Installation: () => (
        <ui.PublicFooter home="/" columns={ui.installationFooterColumns()} />
      ),
    },
  },
];
