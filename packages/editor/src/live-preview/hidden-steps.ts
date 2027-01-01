import {
  EditorSelection,
  Prec,
  type Extension,
  type RangeSet,
} from '@codemirror/state';
import {
  Direction,
  keymap,
  type Command,
  type Decoration,
  type EditorView,
} from '@codemirror/view';

type HiddenMarks = (view: EditorView) => RangeSet<Decoration>;

/**
 * Extends the selection, and steps over hidden marks at one time.
 *
 * A range opens no inline construct, so each press inside its marks would seem
 * to do nothing. A press that meets no hidden mark goes to the next binding.
 */
const extendOver =
  (hiddenIn: HiddenMarks, isRight: boolean, byGroup: boolean): Command =>
  (view) => {
    const hidden = hiddenIn(view);
    const { selection } = view.state;
    const isLeftToRight =
      view.textDirectionAt(selection.main.head) === Direction.LTR;
    const isForward = isRight === isLeftToRight;
    let hasStepped = false;
    const ranges = selection.ranges.map((range) => {
      const moved = byGroup
        ? view.moveByGroup(range, isForward)
        : view.moveByChar(range, isForward);
      let { head } = moved;
      hidden.between(moved.head, moved.head, (from, to) => {
        if (from >= moved.head || to <= moved.head) return;
        head = moved.head > range.head ? to : from;
        hasStepped = true;
      });
      return EditorSelection.range(range.anchor, head);
    });
    if (!hasStepped) return false;
    view.dispatch({
      selection: EditorSelection.create(ranges, selection.mainIndex),
      scrollIntoView: true,
      userEvent: 'select',
    });
    return true;
  };

/**
 * The keys that step over hidden marks.
 *
 * The marks are no atomic ranges of the editor, because each command that
 * deletes takes a whole atomic range. A person would lose the address of a link
 * with one press and not see it.
 */
export function hiddenSteps(hiddenIn: HiddenMarks): Extension {
  const bindings = [true, false].flatMap((isRight) => {
    const arrow = isRight ? 'ArrowRight' : 'ArrowLeft';
    return [
      { key: `Shift-${arrow}`, run: extendOver(hiddenIn, isRight, false) },
      {
        key: `Mod-Shift-${arrow}`,
        mac: `Alt-Shift-${arrow}`,
        run: extendOver(hiddenIn, isRight, true),
      },
    ];
  });
  // Above the default keymap, which has a command for each of these keys.
  return Prec.high(keymap.of(bindings));
}
