import * as ui from '../src/index.ts';
import { nothing, Opened, type Story } from './story.tsx';

const { Button, Inline, Inset, ListRow } = ui;

const menuItems: ui.MenuItem[] = [
  { id: 'open', label: 'Open', icon: <ui.FileTextIcon />, onSelect: nothing },
  { id: 'move', label: 'Move', icon: <ui.MoveIcon />, disabled: true },
  {
    id: 'trash',
    label: 'Move to Trash',
    icon: <ui.TrashIcon />,
    danger: true,
    group: 'end',
    onSelect: nothing,
  },
];

export const overlays: readonly Story[] = [
  {
    name: 'Menu',
    shows: ['Menu', 'AnchoredMenu', 'MenuInformation'],
    states: {
      'From a button': () => (
        <Inline gap={4}>
          <ui.Menu label="Note actions" items={menuItems}>
            Actions
          </ui.Menu>
          <ui.Menu
            label="More"
            icon={<ui.MoreIcon />}
            trigger="toolbar"
            items={menuItems}
            information={<ui.MenuInformation>24 words</ui.MenuInformation>}
          />
        </Inline>
      ),
      'With a search': () => (
        <ui.Menu
          label="Workspaces"
          items={['Home', 'Work', 'Travel'].map((label) => ({
            id: label,
            label,
            selected: label === 'Home',
            onSelect: nothing,
          }))}
          search={{
            label: 'Search workspaces',
            empty: (query) => `No workspace matches ${query}.`,
          }}
        >
          Home
        </ui.Menu>
      ),
      'At a place': () => (
        <Opened>
          {(close, anchor) => {
            const box = anchor.current?.getBoundingClientRect();
            return box === undefined ? null : (
              <ui.AnchoredMenu
                label="Row actions"
                items={menuItems}
                anchor={box}
                onClose={close}
              />
            );
          }}
        </Opened>
      ),
    },
  },
  {
    name: 'Dialog',
    shows: [
      'Dialog',
      'Sheet',
      'DialogBody',
      'DialogFooter',
      'DialogHeaderAction',
      'DialogClose',
      'DialogLoading',
      'FixedDialogLayout',
      'PhoneSheetHeader',
    ],
    states: {
      'With actions': () => (
        <Opened>
          {(close) => (
            <ui.Dialog
              open
              onClose={close}
              title="Delete the workspace"
              titleId="gallery-dialog"
            >
              <ui.FixedDialogLayout>
                <ui.DialogBody>
                  <p>All notes of the workspace are deleted.</p>
                </ui.DialogBody>
                <ui.DialogFooter>
                  <Button variant="secondary" onClick={close}>
                    Cancel
                  </Button>
                  <Button variant="danger" onClick={close}>
                    Delete
                  </Button>
                </ui.DialogFooter>
              </ui.FixedDialogLayout>
            </ui.Dialog>
          )}
        </Opened>
      ),
      'With a header action': () => (
        <Opened>
          {(close) => (
            <ui.Dialog
              open
              onClose={close}
              headerActions
              title="Task"
              titleId="gallery-dialog-header"
            >
              <ui.DialogHeaderAction>
                <Button variant="ghost" onClick={close}>
                  Save
                </Button>
              </ui.DialogHeaderAction>
              <ui.DialogBody>
                <p>The action is in the header.</p>
              </ui.DialogBody>
            </ui.Dialog>
          )}
        </Opened>
      ),
      'While the code loads': () => (
        <Opened>
          {(close) => <ui.DialogLoading title="Settings" onClose={close} />}
        </Opened>
      ),
      'Phone header': () => (
        <ui.PhoneSheetHeader
          title="Task"
          onClose={nothing}
          trailing={<Button variant="ghost">Save</Button>}
        />
      ),
      Close: () => <ui.DialogClose onClose={nothing} />,
    },
  },
  {
    name: 'Popover',
    shows: ['Popover', 'FieldPopover', 'Picker'],
    states: {
      'Beside a field': () => (
        <Opened>
          {(close, anchor) => (
            <ui.FieldPopover
              id="gallery-popover"
              label="Repeat"
              anchor={anchor}
              onClose={close}
              footer={<Button onClick={close}>Save</Button>}
            >
              <Inset pad={2}>Each week on Monday</Inset>
            </ui.FieldPopover>
          )}
        </Opened>
      ),
      Picker: () => (
        <Opened>
          {(close, anchor) => (
            <ui.Picker
              id="gallery-picker"
              label="Due date"
              anchor={anchor}
              onClose={close}
              actions={<Button onClick={close}>Set date</Button>}
            >
              <p>Tomorrow</p>
            </ui.Picker>
          )}
        </Opened>
      ),
    },
  },
  {
    name: 'Command palette',
    shows: [
      'CommandFrame',
      'CommandHeader',
      'CommandResults',
      'CommandList',
      'CommandGroupLabel',
      'CommandMessage',
      'CommandFooter',
    ],
    states: {
      'With results': () => (
        <ui.CommandFrame>
          <ui.CommandHeader>
            <ui.SearchIcon />
            Plan
          </ui.CommandHeader>
          <ui.CommandResults>
            <ui.CommandGroupLabel first>Notes</ui.CommandGroupLabel>
            <ui.CommandList>
              <ListRow label="Plan" leading={<ui.FileTextIcon />} selected />
              <ListRow label="Plan copy" leading={<ui.FileTextIcon />} />
            </ui.CommandList>
          </ui.CommandResults>
          <ui.CommandFooter>2 results</ui.CommandFooter>
        </ui.CommandFrame>
      ),
      'With no result': () => (
        <ui.CommandFrame>
          <ui.CommandMessage>No note matches.</ui.CommandMessage>
        </ui.CommandFrame>
      ),
    },
  },
];
