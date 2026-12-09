# Spacing standard

Status: active. The owner approved the standard on 2026-12-09.
Decision: [0262](../../decisions/0262-one-spacing-scale-and-proximity-tiers.md).

This page states how the interface sets the space between and inside elements,
and how `pnpm lint` enforces each rule.

## The problem

The owner found two screens where the space does not show the groups:

1. **"Open the link in your mail" after sign-up.** The card has three groups:
   the heading and its paragraph, a second paragraph, and two buttons. The card
   used one gap for all of its children, so the two buttons were as far apart
   as the groups. A person did not read the buttons as one choice.
2. **The sign-up form.** All rows used the same 12 px gap, but each checkbox
   row ("Show the password", "I accept the terms") had 8 px of its own block
   padding for a larger pointer target. The gap and the padding together made
   the space around a checkbox 20 px, and the space around a field 12 px.

The tree already had a spacing scale and the rule "parents own padding and
gaps", but three gaps let these screens through: two actions could stand in a
card with no group of their own, a hit area could add to the layout space, and
the scale check read only `apps/web/src` and `packages/ui/src`.

## Sources

- Material Design: components align to an 8 dp grid, and icons, type and some
  parts inside components align to a 4 dp grid.
  [Spacing methods](https://material.io/design/layout/spacing-methods.html).
- IBM Carbon: 13 named tokens from `$spacing-01` (2 px) to `$spacing-13`
  (160 px) replace raw margin and padding values.
  [Carbon spacing](https://carbondesignsystem.com/elements/spacing/overview/).
- Atlassian: an 8 px base unit, `space.100`. Each token is a percentage of the
  base, and `space.0` to `space.100` cover compact parts.
  [Atlassian spacing](https://atlassian.design/foundations/spacing).
- Gestalt proximity: items that are close together read as one group, and
  proximity can override colour and shape.
  [NN/g, Proximity](https://www.nngroup.com/articles/gestalt-proximity/).
- Every Layout: a parent sets the space between its children (the Stack), so a
  child keeps no outer margin.
  [The Stack](https://every-layout.dev/layouts/stack/).
- WCAG 2.2, 2.5.8: a pointer target is at least 24 by 24 CSS px, or it has
  enough space around it.
  [Target size (minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).

## Decisions

### S1. One 4 px scale

Every distance is a step of the Tailwind spacing scale, where one step is
`--spacing` (0.25 rem, 4 px). The steps are:

| Step | px  | Use                                             |
| ---- | --- | ----------------------------------------------- |
| 0    | 0   | No space                                        |
| 0.5  | 2   | Tight icon and text pair only (see below)       |
| 1    | 4   | Tight: a title and its description              |
| 2    | 8   | Related: a label and its field, an action group |
| 3    | 12  | Field: two fields of a form                     |
| 4    | 16  | Section on a phone, a page gap                  |
| 6    | 24  | Section on a wide screen, a card inset          |
| 8    | 32  | Space above a heading of a document             |
| 10   | 40  | Page step of a document                         |
| 12   | 48  | Page step of a document                         |
| 16   | 64  | Page step of a document                         |
| 20   | 80  | Page step of a document                         |

The 2 px step and the page steps match Carbon (`$spacing-01`, `$spacing-08`,
`$spacing-10`, `$spacing-11`).

The 2 px step is only for a tight pair of an icon and its text, or of a title
and a short line under it, inside one control or one row. It never separates
two controls, two rows or two groups. Some older uses do not follow this
limit yet: the 2 px gap between the rows of the sidebar tree, the folder tree
and the task navigation, and the 2 px inset of some compact controls and
badges. The lint does not check the role of the step, so a later change moves
these uses to the related step or to a named token.

A value that cannot sit on the scale is a named `--spacing-*` token in
`apps/web/src/tailwind.css`, with the reason in a comment directly above it.
Examples: `--spacing-hairline` (1 px, an optical offset that keeps a small label
in the line box) and `--spacing-footer-rule` (centers a 1 px rule in a 12 px
inset). A token that a formula derives from other tokens, such as
`--spacing-touch-row`, needs no comment.

A length in `em` or `lh` follows the type, not the layout, so the print
stylesheet and type-relative values stay as they are.

### S2. Proximity tiers

The space inside a group is smaller than the space between groups. The tiers
are:

| Tier    | Fine pointer | Coarse pointer | Example                                   |
| ------- | ------------ | -------------- | ----------------------------------------- |
| Tight   | 4 px         | 4 px           | Title and description, field and help     |
| Related | 8 px         | 8 px           | Label and field, the actions of one group |
| Field   | 12 px        | 12 px          | Two fields of a form                      |
| Section | 24 px        | 16 px          | Two groups in a card or a dialog          |

`packages/ui/src/spacing.ts` holds the same values as `helpGap`, `groupGap`,
`formGap` and `sectionGap`. The section gap equals the inset of its card, as
the design system already states.

### S3. Layout owns spacing

A parent sets the space between its children with `gap`, through `Stack`,
`Inline`, `Grid`, `Form` or `ActionGroup`. A component has no positive outer
margin. A negative margin is permitted only to take back padding, for example
a fill or a hit area that reaches past its content.

Rendered Markdown is the one exception. It is flow content with no wrapper per
block, so a block takes its space from a margin on its type, through a
`[&_x]:` or `content-*:` variant. The last block of a page keeps no bottom
margin, so the page gap alone sets the space under the text.

### S4. A hit area does not add to the layout

A larger pointer target, such as the label of a checkbox, uses padding and an
equal negative margin. The row then takes the layout space of its line, and
the parent gap alone sets the space around it. The checkbox label uses `py-1`
and `-my-1` (a 28 px target) for a fine pointer, and `py-touch-row` and
`-my-touch-row` (a 44 px target) for a coarse pointer.

Two or more checkboxes that stand one above the other go in a
`CheckboxStack`. Its gap is the field gap (12 px) for a fine pointer and
24 px for a coarse pointer, so two 44 px touch targets do not overlap.

### S5. An action group

A primary and a secondary action are one group. `ActionGroup` stacks them with
the related gap (8 px), and it is the last group of its card or form. Two
actions never stand as direct siblings in a parent that holds other groups.
`DialogFooter`, `Inline`, `Toolbar`, `Notice` and `SettingsRowActions` are
action containers already.

In a form, the fields stand in a `Stack` with the field gap, and the
`ActionGroup` follows them with the section gap of the card, so the actions
read as their own group. The actions of a form are inside the form: an action
never follows a `Form` as its sibling.

## Enforcement

`tools/check-design-rules.mjs` runs in `pnpm lint`. These rules have no allow
list. The count is the number of distinct file and value pairs that each rule
reported on `main` before the migration.

| Rule                   | Reports                                                                         | Count before | Now |
| ---------------------- | ------------------------------------------------------------------------------- | ------------ | --- |
| `spacing-scale`        | A spacing class, CSS value or style value off the scale, in every scanned tree  | 14           | 0   |
| `spacing-token`        | A named spacing class with no `--spacing-*` token                               | 0            | 0   |
| `spacing-token-reason` | A `--spacing-*` token off the 4 px grid with no comment above it                | 6            | 0   |
| `outer-margin`         | A positive margin class outside rendered Markdown                               | 13           | 0   |
| `gap-and-margin`       | A child with a margin class in a parent with a gap                              | 0            | 0   |
| `action-group`         | Two actions side by side outside an action container, or an action after a form | 5            | 0   |

The existing rules stay: `feature-spacing` and `feature-margin` keep spacing
classes out of feature code, and `child-spacing` refuses `space-x` and
`space-y`. A unit test in `packages/ui/src/control-classes.test.ts` holds the
checkbox label to S4.

The scale check of the props of a layout primitive is the TypeScript type
`SpaceValue`, which accepts only the steps.

## Changes in the migration

- Sign-up, the sent screen, join a workspace and OAuth consent put their
  actions in an `ActionGroup`.
- Sign-in, sign-up, forgot password, reset password and invitation put their
  fields in a `Stack` and their actions in an `ActionGroup` with the section
  gap. "Back to sign in" of forgot password moves into the form, 8 px under
  "Send link".
- The checkbox label takes back its padding (S4). This changes every checkbox
  row: sign-in, sign-up, invitation and password reset.
- The 2 checkboxes of sign-up and invitation stand in a `CheckboxStack`, 24 px
  apart under a coarse pointer.
- A list row uses 8 px block padding (36 px row) instead of 9 px, so it
  matches the coarse list row of `spacing.ts`.
- A code span uses 4 px inline padding and the 1 px hairline block padding,
  in the editor and on the published page. A table cell uses 8 px block
  padding in both.
- The published page and the guide set the space between their regions with
  gaps. The guide outline indents a third level heading by 24 px.
- The command palette draws a group edge inside a wrapper with top padding,
  and the format toolbar puts its end space on its frame.

## Decisions on the open questions

1. Stacked checkboxes use a 24 px gap under a coarse pointer, so their 44 px
   targets do not overlap. A fine pointer keeps the field gap (S4).
2. The 2 px step stays, as in Carbon (`$spacing-01`), only for a tight icon and
   text pair (S1).
