import * as ui from '../src/index.ts';
import { Held, nothing, type Story } from './story.tsx';

const {
  ActionGroup,
  Button,
  Checkbox,
  Inline,
  PasswordField,
  Stack,
  TextField,
} = ui;

export const controls: readonly Story[] = [
  {
    name: 'Button',
    shows: ['Button', 'ActionGroup'],
    states: {
      Variants: () => (
        <Inline gap={2} wrap>
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="secondary" tone="danger">
            Secondary danger
          </Button>
          <Button variant="ghost" tone="danger">
            Ghost danger
          </Button>
        </Inline>
      ),
      Disabled: () => (
        <Inline gap={2} wrap>
          <Button disabled>Primary</Button>
          <Button variant="secondary" disabled>
            Secondary
          </Button>
          <Button variant="ghost" disabled>
            Ghost
          </Button>
          <Button variant="danger" disabled>
            Danger
          </Button>
        </Inline>
      ),
      Sizes: () => (
        <Inline gap={2} wrap>
          <Button variant="secondary">Default</Button>
          <Button variant="secondary" size="compact">
            Compact
          </Button>
          <Button variant="secondary" size="field" icon={<ui.CalendarIcon />}>
            Field
          </Button>
          <Button variant="secondary" size="property">
            Property
          </Button>
        </Inline>
      ),
      'With an icon': () => (
        <Inline gap={2} wrap>
          <Button icon={<ui.PlusIcon />}>New note</Button>
          <Button variant="secondary" icon={<ui.UploadIcon />}>
            Import
          </Button>
        </Inline>
      ),
      'Action group': () => (
        <ActionGroup>
          <Button variant="secondary">Cancel</Button>
          <Button>Save</Button>
        </ActionGroup>
      ),
    },
  },
  {
    name: 'Icon buttons',
    shows: ['IconButton', 'HistoryButton', 'SectionAddAction'],
    states: {
      Sizes: () => (
        <Inline gap={2}>
          {(['row', 'toolbar', 'header', 'rail'] as const).map((size) => (
            <ui.IconButton
              key={size}
              size={size}
              variant="ghost"
              label={`More (${size})`}
              glyph={<ui.MoreIcon />}
            />
          ))}
        </Inline>
      ),
      'Current and disabled': () => (
        <Inline gap={2}>
          <ui.IconButton
            variant="ghost"
            size="rail"
            current
            label="Notes"
            glyph={<ui.FileTextIcon />}
          />
          <ui.IconButton
            variant="ghost"
            disabled
            label="Bold"
            glyph={<ui.BoldIcon />}
          />
        </Inline>
      ),
      'Undo and redo': () => (
        <Inline gap={2}>
          <ui.HistoryButton
            action="undo"
            available
            apple={false}
            tabIndex={0}
            onClick={nothing}
          />
          <ui.HistoryButton
            action="redo"
            available={false}
            apple={false}
            tabIndex={0}
            onClick={nothing}
          />
        </Inline>
      ),
      'Section action': () => (
        <ui.SectionAddAction onClick={nothing}>Add task</ui.SectionAddAction>
      ),
    },
  },
  {
    name: 'Text fields',
    shows: [
      'TextField',
      'PasswordField',
      'Field',
      'TextAreaField',
      'ReadOnlyField',
      'SelectField',
      'FieldButton',
      'FieldGroup',
      'FieldValue',
    ],
    states: {
      Text: () => (
        <Held initial="">
          {(value, set) => (
            <TextField
              id="gallery-text"
              label="Name"
              hint="Other members see this name."
              placeholder="Your name"
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
      'With an error': () => (
        <Held initial="Plan">
          {(value, set) => (
            <TextField
              id="gallery-text-error"
              label="Note name"
              error="Another note is already named Plan."
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
      Password: () => (
        <Held initial="correct horse battery">
          {(value, set) => (
            <PasswordField
              id="gallery-password"
              label="Password"
              hint="Use at least 15 characters."
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
      'Text area': () => (
        <Held initial={'Two lines\nof text'}>
          {(value, set) => (
            <ui.TextAreaField
              id="gallery-area"
              label="Details"
              value={value}
              onChange={set}
            />
          )}
        </Held>
      ),
      'Read only': () => (
        <ui.ReadOnlyField
          id="gallery-read-only"
          label="Address"
          value="https://notes.example.com/p/plan"
        />
      ),
      Select: () => (
        <Held initial="week">
          {(value, set) => (
            <ui.SelectField
              id="gallery-select"
              label="Keep versions"
              value={value}
              options={[
                { value: 'week', label: 'One week' },
                { value: 'year', label: 'One year' },
              ]}
              onChange={set}
            />
          )}
        </Held>
      ),
      'Field button': () => (
        <Stack gap={2}>
          <ui.FieldGroup id="gallery-due" label="Due date">
            <ui.FieldButton aria-labelledby="gallery-due">
              <ui.FieldValue icon={<ui.CalendarIcon />}>Tomorrow</ui.FieldValue>
            </ui.FieldButton>
          </ui.FieldGroup>
          <ui.FieldButton invalid aria-label="Invalid date">
            <ui.FieldValue icon={<ui.CalendarIcon />}>No date</ui.FieldValue>
          </ui.FieldButton>
        </Stack>
      ),
    },
  },
  {
    name: 'Choices',
    shows: [
      'Checkbox',
      'Switch',
      'SwitchRow',
      'SegmentedControl',
      'Segment',
      'Stepper',
      'ChoiceRow',
    ],
    states: {
      Checkbox: () => (
        <Stack gap={3}>
          <Held initial={true}>
            {(value, set) => (
              <Checkbox
                id="gallery-check"
                label="Show completed tasks"
                checked={value}
                onChange={set}
              />
            )}
          </Held>
          <Checkbox
            id="gallery-check-invalid"
            label="Accept the terms"
            invalid
            checked={false}
            onChange={nothing}
          />
          <Checkbox
            id="gallery-check-disabled"
            label="Saving"
            disabled
            checked
            onChange={nothing}
          />
        </Stack>
      ),
      Switch: () => (
        <Stack gap={2}>
          <Held initial={true}>
            {(value, set) => (
              <ui.Switch
                label="Spell check"
                hint="The browser checks the text."
                checked={value}
                onChange={set}
              />
            )}
          </Held>
          <ui.Switch
            label="Email reminders"
            hint="The server sends no email."
            disabled
            checked={false}
            onChange={nothing}
          />
        </Stack>
      ),
      Segments: () => (
        <Held initial="Light">
          {(value, set) => (
            <ui.SegmentedControl label="Appearance">
              {['System', 'Light', 'Dark'].map((choice) => (
                <ui.Segment
                  key={choice}
                  pressed={choice === value}
                  onClick={() => set(choice)}
                >
                  {choice}
                </ui.Segment>
              ))}
            </ui.SegmentedControl>
          )}
        </Held>
      ),
      Stepper: () => (
        <Held initial={16}>
          {(value, set) => (
            <ui.Stepper
              label="Text size"
              value={value}
              unit="px"
              minimum={14}
              maximum={24}
              lessLabel="Make the text smaller"
              moreLabel="Make the text larger"
              onChange={set}
            />
          )}
        </Held>
      ),
      'Choice row': () => (
        <Stack gap={1}>
          <ui.ChoiceRow item={{ id: 'a', label: 'By name', selected: true }} />
          <ui.ChoiceRow
            item={{ id: 'b', label: 'By change', selected: false }}
          />
        </Stack>
      ),
    },
  },
  {
    name: 'Forms',
    shows: ['Form', 'SettingTextRow'],
    states: {
      'Required field': () => (
        <Held initial="">
          {(value, set) => (
            <ui.Form onSubmit={(event) => event.preventDefault()} column>
              <TextField
                id="gallery-form"
                label="Workspace name"
                required
                value={value}
                onChange={set}
              />
              <ActionGroup>
                <Button type="submit">Create</Button>
              </ActionGroup>
            </ui.Form>
          )}
        </Held>
      ),
      'A text of Settings': () => (
        <Stack gap={0} pad={0}>
          <Held initial="Plans">
            {(value, set) => (
              <ui.SettingTextRow
                id="gallery-setting-text"
                label="Name"
                value={value}
                problemOf={(text) => (text === '' ? 'Enter a name.' : '')}
                onLost={() => {}}
                onSave={(text) => {
                  set(text);
                  return Promise.resolve('');
                }}
              />
            )}
          </Held>
          <ui.SettingTextRow
            id="gallery-setting-failure"
            label="Name format"
            help="Use YYYY, MM and DD for the date."
            value="YYYY-MM-DD"
            hintOf={(text) => `Today: ${text}`}
            problemOf={() => ''}
            onLost={() => {}}
            onSave={() =>
              Promise.resolve('The server could not be reached. Try again.')
            }
          />
        </Stack>
      ),
    },
  },
];
