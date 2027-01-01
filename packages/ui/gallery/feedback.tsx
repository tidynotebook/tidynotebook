import * as ui from '../src/index.ts';
import { nothing, Opened, type Story } from './story.tsx';

const { Badge, Button, Inline, Stack } = ui;

const people = ['A', 'B', 'C', 'D', 'E'].map((initial, slot) => ({
  id: initial,
  initial,
  slot,
  color: `var(--color-live-${String(slot)})`,
  idle: slot === 1,
}));

const icons = Object.entries(ui).filter(
  (entry): entry is [string, typeof ui.PlusIcon] => entry[0].endsWith('Icon'),
);

export const feedback: readonly Story[] = [
  {
    name: 'Icons',
    shows: [],
    states: {
      'On the 16 and 20 pixel sizes': () => (
        <ui.Grid gap={2} className="grid-cols-2">
          {icons.map(([name, Icon]) => (
            <Inline key={name} gap={2}>
              <Icon size={16} />
              <Icon size={20} />
              {name}
            </Inline>
          ))}
        </ui.Grid>
      ),
    },
  },
  {
    name: 'Notice',
    shows: ['Notice', 'CardPart', 'FrameNotices'],
    states: {
      Tones: () => (
        <Stack gap={2}>
          <ui.Notice tone="info" message="This note has a newer version." />
          <ui.Notice tone="success" message="The import is complete." />
          <ui.Notice tone="problem" message="The device is full." />
        </Stack>
      ),
      'With an action': () => (
        <ui.Notice
          tone="info"
          message="This note has changes from another device."
          onDismiss={nothing}
        >
          <Button variant="secondary" size="compact">
            Review
          </Button>
        </ui.Notice>
      ),
      'Between the rows of a card': () => (
        <ui.Card responsive>
          <ui.ListRow as="div" density="setting" label="Reminders" />
          <ui.Notice
            tone="problem"
            message="The notification channels did not load."
            actionsBelow
          >
            <Button variant="secondary">Try again</Button>
          </ui.Notice>
          <ui.CardPart>A part of the card that is not a row.</ui.CardPart>
        </ui.Card>
      ),
      'In the frame': () => (
        <ui.FrameNotices note={false}>
          <ui.Notice tone="problem" message="The connection stopped." />
        </ui.FrameNotices>
      ),
    },
  },
  {
    name: 'Toast',
    shows: ['Toast', 'ToastStack'],
    states: {
      'In its place on the page': () => (
        <Opened>
          {(close) => (
            <ui.ToastStack>
              <ui.Toast message="Plan moved to Trash." onDismiss={close}>
                <Button variant="secondary" size="compact" onClick={close}>
                  Undo
                </Button>
              </ui.Toast>
              <ui.Toast message="The link is on the clipboard." />
            </ui.ToastStack>
          )}
        </Opened>
      ),
    },
  },
  {
    name: 'Progress',
    shows: [
      'Meter',
      'LoadingState',
      'SettingsLoading',
      'StatusRegion',
      'StatusLine',
    ],
    states: {
      Meter: () => (
        <Stack gap={4}>
          {[20, 90, 100].map((value) => (
            <ui.Meter
              key={value}
              label="Storage"
              value={value}
              max={100}
              text={`${String(value)} MB of 100 MB`}
            />
          ))}
          <ui.Meter
            kind="progress"
            label="Import"
            value={40}
            max={100}
            text="40 of 100 notes"
          />
        </Stack>
      ),
      'Loading a list': () => (
        <ui.LoadingState label="Loading notes" shape="list" rows={3} />
      ),
      'Loading a note': () => (
        <ui.LoadingState label="Loading note" shape="note" />
      ),
      'Loading settings': () => (
        <Opened>
          {(close) => (
            <ui.SettingsLoading listLevel onBack={close} onClose={close} />
          )}
        </Opened>
      ),
      Status: () => (
        <Stack gap={2}>
          <ui.StatusRegion message="Saved on this device" />
          <ui.StatusLine>Offline</ui.StatusLine>
        </Stack>
      ),
    },
  },
  {
    name: 'Empty state',
    shows: ['EmptyState'],
    states: {
      'With an action': () => (
        <ui.EmptyState
          icon={<ui.FileTextIcon />}
          title="No notes"
          description="Your notes show here."
          action={<Button>New note</Button>}
        />
      ),
      'Text only': () => <ui.EmptyState title="No tasks for today" />,
    },
  },
  {
    name: 'Marks',
    shows: [
      'Badge',
      'Pill',
      'PriorityMark',
      'PriorityLabel',
      'IdentityMark',
      'TileSelectedBadge',
      'PresenceAvatar',
      'PresenceAvatarStack',
      'PresenceDots',
    ],
    states: {
      Pills: () => (
        <Inline gap={2} wrap>
          <Badge>Badge</Badge>
          {(['neutral', 'accent', 'success', 'danger'] as const).map((tone) => (
            <ui.Pill key={tone} tone={tone}>
              {tone}
            </ui.Pill>
          ))}
        </Inline>
      ),
      Priority: () => (
        <Stack gap={2}>
          {[ui.PriorityMark, ui.PriorityLabel].map((Mark, index) => (
            <Inline key={index} gap={2}>
              {([1, 2, 3, 4] as const).map((priority) => (
                <Mark key={priority} priority={priority} />
              ))}
            </Inline>
          ))}
        </Stack>
      ),
      Identity: () => (
        <Inline gap={2}>
          <ui.IdentityMark>W</ui.IdentityMark>
          <ui.IdentityMark size="large">W</ui.IdentityMark>
        </Inline>
      ),
      'Selected tile': () => (
        <div style={{ position: 'relative', height: '3rem' }}>
          <ui.TileSelectedBadge>
            <ui.CheckIcon />
          </ui.TileSelectedBadge>
        </div>
      ),
      Presence: () => (
        <Stack gap={4}>
          <Inline gap={2}>
            <ui.PresenceAvatar color="var(--color-live-0)">A</ui.PresenceAvatar>
            <ui.PresenceAvatar color="var(--color-live-1)" idle>
              B
            </ui.PresenceAvatar>
            <ui.PresenceAvatar pending>C</ui.PresenceAvatar>
          </Inline>
          <ui.PresenceAvatarStack people={people.slice(0, 2)} />
          <ui.PresenceAvatarStack people={people} />
          <ui.PresenceDots
            colors={['var(--color-live-0)', 'var(--color-live-4)']}
          />
        </Stack>
      ),
    },
  },
];
