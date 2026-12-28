# Design rules

Follow these rules when you change the interface of the app. A reviewer must be
able to answer yes to each rule that applies. `pnpm lint` checks some of them.

## Stability

1. Text has the same font size, weight, line height and position in view and in
   edit. The Markdown marks that a note shows at the caret are the one exception.
2. Opening or closing a menu or a dialog, hover, focus and a changed value move
   nothing. A section or an editor that opens in place moves only what is below
   it.
3. A loading state has the shape and the place of the content that replaces it.

## Look

4. Each colour, type size, space, radius, shadow and control style comes from
   `packages/ui`. `packages/ui/src/theme.css` and `packages/ui/src/themes/` hold
   the values, and a feature adds none of its own.
5. Text and controls are readable in each theme, in light and dark, and with the
   contrast colours of the operating system. `packages/ui/src/theme.ts` holds
   the minimum contrast.
6. Colour is never the only sign of a state or a meaning. A word, a mark or a
   shape says the same.
7. Motion comes from `packages/ui/src/motion.ts` and stops when the system asks
   for reduced motion. A control does not move or change its size when a person
   points at it or presses it.

## Input

8. On a touch screen, the touch area of each button and row is at least as high
   as `--spacing-touch-target`. An action that shows on hover is always visible
   there.
9. Each screen works on a phone 360 px wide, also with a browser text size of
   200 percent. No control leaves the screen or covers another one.
10. The keyboard reaches each action. The focus ring shows only when a person
    moves the focus with a navigation key.
11. Escape closes the top menu or dialog, and so does Back on a phone when the
    browser supports it. The focus then returns to the control that opened it, or
    to the next item when that control is gone.
12. A screen or a dialog has one primary button at most. In a dialog that shows
    Cancel, Cancel comes before it.

## Words

13. A move to Trash is named **Move to Trash**, not **Delete**, and offers
    **Undo**. A removal for good asks first and says what goes.
14. An empty state has a title, one sentence and one action at most, and no box
    around it.
15. An error says what happened and what to do next, without a code or an
    identifier. An error of a field stands at that field.
16. Labels use sentence case, and no text has a long dash.
