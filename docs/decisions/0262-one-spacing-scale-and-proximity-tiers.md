# 0262. One spacing scale and proximity tiers

Every distance of the interface is a step of one 4 px scale. A value that
cannot sit on the scale is a named `--spacing-*` token with its reason in a
comment.

The space inside a group is smaller than the space between groups: 4 px for a
title and its description, 8 px for related items and for the actions of one
group, 12 px for the fields of a form, and the card inset between sections. A
parent sets the space between its children with a gap, and a component has no
positive outer margin. A larger pointer target takes back its padding with an
equal negative margin, so it does not add to the layout. Checkboxes that stand
one above the other are 24 px apart under a coarse pointer, so their touch
targets do not overlap. A primary and a
secondary action are one `ActionGroup`, the last group of a card or a form.

`tools/check-design-rules.mjs` enforces these rules in `pnpm lint` with no
allow list. The [spacing standard](../design/2026-12-spacing/README.md) holds
the values, the sources and the rules.
