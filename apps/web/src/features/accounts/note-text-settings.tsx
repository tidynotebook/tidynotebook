/**
 * The typeface, the size and the line width of the text of a note.
 *
 * A choice applies at once to the open note and to the sample of this section,
 * which takes the same custom properties. The account gets it in the
 * background.
 */
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  defaultDisplayPreferences,
  isDefaultDisplay,
  textSizeMaximum,
  textSizeMinimum,
  type LineWidth,
  type WritingFont,
} from '@tidynotebook/core';
import {
  Button,
  Card,
  Grid,
  Notice,
  Segment,
  SegmentedControl,
  Stack,
  Stepper,
  TypefaceTile,
} from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import {
  currentDisplay,
  displaySync,
  paintChange,
  paintedDisplay,
  watchDisplay,
  type DisplayChange,
} from '../../lib/display-settings.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { track } from '../../lib/product-analytics.ts';
import { SettingRow, SettingsSection } from './settings-section.tsx';

const typefaces: readonly {
  readonly value: WritingFont;
  readonly name: string;
  readonly className: string;
}[] = [
  { value: 'sans', name: 'Sans', className: 'font-sans' },
  { value: 'serif', name: 'Serif', className: 'font-specimen-serif' },
  {
    value: 'legible',
    name: 'Easy to read',
    className: 'font-specimen-legible',
  },
  { value: 'mono', name: 'Mono', className: 'font-mono' },
];

const widths: readonly { readonly value: LineWidth; readonly name: string }[] =
  [
    { value: 'narrow', name: 'Narrow' },
    { value: 'standard', name: 'Standard' },
    { value: 'wide', name: 'Wide' },
    { value: 'full', name: 'Full' },
  ];

export function NoteTextSettings(): ReactNode {
  const { account, adoptPreferences } = useSession();
  const display =
    useSyncExternalStore(watchDisplay, paintedDisplay) ??
    currentDisplay(account?.preferences.display);
  const [problem, setProblem] = useState<string | null>(null);
  const sync = useMemo(
    () => displaySync(adoptPreferences, setProblem),
    [adoptPreferences],
  );

  const isDefault = isDefaultDisplay(display);

  function choose(change: DisplayChange): void {
    if (paintChange(display, change)) sync(change);
    else setProblem('The text settings could not be stored on this device.');
    track('settings.changed', { setting: 'other' });
  }

  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'note-text')}
      grouped
      action={
        <Button
          variant="ghost"
          size="compact"
          aria-disabled={isDefault}
          className="aria-disabled:cursor-not-allowed aria-disabled:text-muted"
          onClick={() => {
            if (!isDefault) choose(defaultDisplayPreferences);
          }}
        >
          Use the defaults
        </Button>
      }
    >
      <Stack gap={4}>
        <Stack
          gap={2}
          pad={4}
          className="rounded-md border border-edge-subtle bg-app font-note text-note text-strong"
        >
          <p className="text-note-h2 font-note-heading">Sunday at the coast</p>
          <p>
            We left before seven and had the path to ourselves. The tide was
            out, so we <em>walked across</em> to the island and back.
          </p>
        </Stack>
        <fieldset>
          <legend className="sr-only">Typeface</legend>
          <Grid gap={2} className="grid-cols-2 sm:grid-cols-4">
            {typefaces.map(({ value, name, className }) => (
              <TypefaceTile
                key={value}
                group="note-typeface"
                value={value}
                name={name}
                typefaceClassName={className}
                chosen={display.writingFont === value}
                onChoose={() => choose({ writingFont: value })}
              />
            ))}
          </Grid>
        </fieldset>
        <Card responsive>
          <SettingRow label="Text size">
            <Stepper
              label="Text size"
              value={display.textSize}
              unit="px"
              minimum={textSizeMinimum}
              maximum={textSizeMaximum}
              lessLabel="Make the text smaller"
              moreLabel="Make the text larger"
              onChange={(textSize) => choose({ textSize })}
            />
          </SettingRow>
          <SettingRow
            label="Line width"
            help="The longest line of a note on a wide screen."
            stackValueOnPhone
          >
            <div className="narrow-coarse:w-full">
              <SegmentedControl label="Line width">
                {widths.map(({ value, name }) => (
                  <Segment
                    key={value}
                    pressed={display.lineWidth === value}
                    onClick={() => choose({ lineWidth: value })}
                  >
                    {name}
                  </Segment>
                ))}
              </SegmentedControl>
            </div>
          </SettingRow>
        </Card>
        {problem === null ? null : <Notice tone="problem" message={problem} />}
      </Stack>
    </SettingsSection>
  );
}
