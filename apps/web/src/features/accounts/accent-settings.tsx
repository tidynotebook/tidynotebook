import type { ReactNode } from 'react';
import {
  accents,
  AccentTile,
  Card,
  ColourInput,
  Grid,
  Notice,
  SectionHeading,
  Stack,
  themeAccent,
  withAccent,
  type Theme,
} from '@tidynotebook/ui';
import { SettingRow } from './settings-section.tsx';
import { useDisplaySettings } from './use-display-settings.ts';

const choices = [{ id: themeAccent, name: 'Theme colour' }, ...accents];

const accentMembers = ['accent'] as const;

/** The accent of the app, on the theme and the mode in force. */
export function AccentSettings({
  theme,
}: {
  readonly theme: Theme;
}): ReactNode {
  const { display, problem, choose } = useDisplaySettings(accentMembers);
  const { accentFill } = withAccent(theme, display.accent).tokens;
  const own = display.accent.startsWith('#') ? display.accent : null;
  return (
    <Stack gap={2} as="fieldset" pad={0} className="border-0">
      <legend className="sr-only">Accent</legend>
      <SectionHeading label="Accent" divider />
      <Grid gap={2} className="grid-cols-2 sm:grid-cols-4">
        {choices.map(({ id, name }) => (
          <AccentTile
            key={id}
            group="accent"
            value={id}
            name={name}
            theme={withAccent(theme, id)}
            chosen={display.accent === id}
            onChoose={() => choose({ accent: id })}
          />
        ))}
        <AccentTile
          group="accent"
          value="own"
          name="Your colour"
          theme={own === null ? null : withAccent(theme, own)}
          chosen={own !== null}
          onChoose={() => choose({ accent: accentFill.toLowerCase() })}
        />
      </Grid>
      {own === null ? null : (
        <Card responsive>
          <SettingRow
            label="Your colour"
            help="The app makes the colour lighter or darker where it is hard to read."
          >
            <ColourInput
              label="Your colour"
              value={own}
              onChange={(accent) => choose({ accent })}
            />
          </SettingRow>
        </Card>
      )}
      {problem === null ? null : <Notice tone="problem" message={problem} />}
    </Stack>
  );
}
