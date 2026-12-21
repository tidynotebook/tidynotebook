import { WidgetType, type EditorView } from '@codemirror/view';
import { taskMarkPoints } from '@tidynotebook/markdown';
import { focusOutline, glyph } from '@tidynotebook/ui';
import { taskToggleAt } from '../commands.ts';
import { taskBoxClassName, taskHitClassName } from '../list-marker.ts';

/**
 * The check mark inside a task box that is done.
 *
 * The box is a native checkbox with its own appearance removed, so the mark
 * is an element beside it: an input can hold no child, and a generated
 * `::before` does not render on an input in every browser. The adapter shows
 * this element while the box beside it is checked and paints it in the label
 * colour of the ink fill.
 *
 * The drawing is the line of `CheckIcon` on the one grid of the icon set,
 * which `glyph` of `@tidynotebook/ui` draws. Its points come from
 * `@tidynotebook/markdown`, which draws the same mark on the published page.
 */
function taskCheckMark(): SVGElement {
  return glyph('cm-np-task-mark', [
    { kind: 'polyline', points: taskMarkPoints },
  ]);
}

/**
 * A real checkbox for one task item.
 *
 * The widget uses its current document position so it can keep its input
 * when edits move the task or change its state.
 *
 * The box is a drawn control (record 0033): the native box paints the accent
 * of the operating system and nothing in the palette reaches it, so the
 * appearance is removed and `editor-theme.ts` draws the box and its mark from
 * the theme. The input itself stays, so the role, the state, the tab order
 * and the read only state all come from the platform.
 *
 * The box owns its events (record 0132). The editor ignores every event
 * inside it, so a press never starts a selection or moves the caret. The
 * toggle runs on the native input's change event, or on a click in the
 * larger hit area around it. A touch that becomes a scroll does neither.
 */
export class TaskCheckboxWidget extends WidgetType {
  readonly checked: boolean;
  readonly label: string;
  readonly disabled: boolean;

  constructor(checked: boolean, label: string, disabled: boolean) {
    super();
    this.checked = checked;
    this.label = label;
    this.disabled = disabled;
  }

  override eq(other: TaskCheckboxWidget): boolean {
    return (
      other.checked === this.checked &&
      other.label === this.label &&
      other.disabled === this.disabled
    );
  }

  private updateInput(box: HTMLInputElement): void {
    box.checked = this.checked;
    box.setAttribute('aria-label', this.label);
    box.disabled = this.disabled;
  }

  override updateDOM(shell: HTMLElement): boolean {
    const box = shell.querySelector('input');
    if (box === null) return false;
    this.updateInput(box);
    return true;
  }

  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = `cm-np-task ${focusOutline}`;
    this.updateInput(box);
    const shell = document.createElement('span');
    shell.className = taskBoxClassName;
    const hit = document.createElement('span');
    hit.className = taskHitClassName;
    hit.setAttribute('aria-hidden', 'true');
    shell.append(hit, box, taskCheckMark());
    const toggle = (): void => {
      if (view.state.readOnly) return;
      const spec = taskToggleAt(view.state, view.posAtDOM(shell));
      if (spec === null) return;
      view.dispatch(view.state.update(spec));
    };
    // A press keeps the focus and the caret where they are, so a tap on the
    // box of a phone opens no keyboard and puts no caret beside the box.
    shell.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    box.addEventListener('change', toggle);
    shell.addEventListener('click', (event) => {
      if (event.target !== box) toggle();
    });
    // Enter does not click a checkbox, and a person expects it to act on the
    // focused box. Space already clicks it.
    box.addEventListener('keydown', (event: KeyboardEvent): void => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      toggle();
    });
    return shell;
  }
}
