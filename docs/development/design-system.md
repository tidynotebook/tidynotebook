# Design system

This page owns the UI composition, spacing, density and depth contract for every surface.

## Rules

Use Tailwind in `packages/ui` components. Features compose them without spacing, size or depth rules.
Use one spacing scale and the named size roles. `apps/web/src/tailwind.css` owns all tokens in `@theme`. Width selects layout. Pointer type selects input behavior. Width and pointer type together select density. A component defines its densities with one rule set.

- Fine uses the default sizes.
- Narrow coarse applies below the 768 px breakpoint. Its touch targets are 44 px.
- Wide coarse starts at 768 px. It uses fine type and 40 px touch targets.

The 40 px target meets the 24 px minimum in WCAG 2.5.8. The design uses 40 px
on wide touch screens, below the 44 px size in WCAG 2.5.5 at level AAA.
[WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
[WCAG 2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)

Use `coarse:` and `fine:` for input behavior. Use `narrow-coarse:` and
`wide-coarse:` for sizes and spacing that depend on both input and width.

Parents own padding and gaps; children have no outer margins. Keep padding symmetric,
with `pad`, or symmetric `padX` and `padY`.

Every control with a fill has equal space between its content and each side
of the fill, including on hover. Content must not touch a fill edge. An
optical slot can extend the fill without moving its content.

Rows get height from a line box and equal vertical padding. Do not use a
minimum height to add blank space. Keep glyphs on the padding line. Extend a
pointer target outward without moving its glyph. Keep one leading content
edge in each container. Nesting adds the shared indent step. A leaf keeps an
empty disclosure slot. Calendar cells keep control height in equal columns. The shared checkout frame recipe uses `min-h-checkout-frame` to reserve the initial vendor frame height.

Use the page link density for a full-row link and the list density for rows with a separate touch control.
The sidebar stops adding indent at level 4 to keep names readable. Tree order and disclosure controls show the structure, and assistive technology receives the full depth.

Keep items closer than groups. The group gap equals the container padding.
The note formatting toolbar uses the same item gap between all tools. Below 768 px, the tools stay in one horizontally scrollable row. At 768 px and above, groups wrap when the tools exceed the column width.
The app header, sidebar and Settings headers keep their hairlines at rest.
Other fixed regions show a hairline only if adjacent content overflows. Shadows show only under hidden content.
Hairlines and shadows stay outside the layout. They must not add a flex or
grid item. Sheet headers keep Back on the left and Close in the right slot.

Overlay and raised-card state tokens keep at least 1.2:1 surface contrast.

## Tokens and CSS

`apps/web/src/tailwind.css` owns spacing, sizes, radius, shadows, surfaces and type roles. Use Tailwind tokens, not spacing variables or arbitrary values.

Typed spacing steps are `0`, `0.5`, `1`, `2`, `3`, `4`, `6`, `8` and `12`,
or a `fine` and `coarse` pair. Wide coarse takes the `fine` spacing in a pair.
Use the page, panel, card, raised card and overlay surfaces. Menus and popovers
use the overlay surface, edge and shadow. Scroll edges use
`shadow-edge-top` and `shadow-edge-bottom`. Theme overrides keep these roles
valid for custom themes.

`state-overlay` and `state-raised` set only inherited hover and selected tokens.
Named content variants style markup that React does not render, such as rendered Markdown. Only the shared content surfaces use them.
CSS can hold only theme tokens, named content and pointer variants, the base reset and
the iOS viewport rule. Do not add layout utilities, screen selectors,
doubled-class selectors or inline spacing styles. Runtime overlay and viewport coordinates and virtual list offsets are browser geometry, not spacing choices.

## Type scale

Use one role per text element. The stylesheet sets size, line height and weight together. Note content has its own 16 px body scale.

| Role                              | Utility             | Fine size / line / weight | Narrow coarse size / line / weight | Use                                                                        |
| --------------------------------- | ------------------- | ------------------------- | ---------------------------------- | -------------------------------------------------------------------------- |
| Page title                        | `text-title-page`   | 20 px / 28 px / 600       | 20 px / 28 px / 600                | Gives each page a distinct title.                                          |
| Header title                      | `text-title-header` | 16 px / 24 px / 600       | 16 px / 24 px / 600                | Fits dialog and panel headers. Also marks the first preview heading.       |
| Body and value                    | `text-body`         | 14 px / 20 px / 400       | 14 px / 20 px / 400                | Keeps body, values, input text and preview text at the same readable size. |
| Label                             | `text-label`        | 14 px / 20 px / 500       | 14 px / 20 px / 500                | Marks controls and other preview headings with weight.                     |
| Secondary, small UI text and code | `text-secondary`    | 13 px / 20 px / 400       | 13 px / 20 px / 400                | Keeps help, descriptions, task facts and code readable.                    |
| Group heading                     | `text-group`        | 12 px / 16 px / 600       | 12 px / 16 px / 600                | Marks the start of a group in a compact line.                              |
| Key cap                           | `text-key-cap`      | 11 px / 16 px / 400       | 11 px / 16 px / 400                | Fits a short key name inside a text line.                                  |
| Avatar initials                   | `text-avatar`       | 11 px / 16 px / 600       | 11 px / 16 px / 600                | Keeps initials distinct inside small avatars.                              |

## Component anatomy

One-line rows get their height from the line box and equal vertical padding. Extra lines increase the row height. Use monospace for code previews and key caps.

| Part                                  | Fine                                                                                                     | Narrow coarse                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Dialog                                | 24 px inset and section gap, 12 px radius, 24 px title line                                              | Uses the sheet                                                                                                        |
| Popover                               | 8 px radius, 4 px inset and group gap, 1 px edge                                                         | 8 px radius, 4 px inset and group gap, 1 px edge                                                                      |
| Overlay placement                     | Align to the trigger or caret. Stay in the content column and at least 8 px inside the visible viewport. | Use the same bounds for caret completion. Open single-choice pickers as sheets.                                       |
| Sheet                                 | Uses the dialog                                                                                          | 16 px body inset, 12 px top radius, 24 px title line                                                                  |
| Sheet header                          | 8 px clearance above and below the 28 px Close target                                                    | 8 px clearance above and below the 44 px Close target. Compact sheets align the title to the leading content inset.   |
| App header                            | 44 px height                                                                                             | 56 px height around 44 px targets                                                                                     |
| Page header                           | 28 px title line, 4 px title to description, 16 px action gap                                            | 28 px title line, 4 px title to description, 16 px action gap                                                         |
| List row                              | 20 px line, 9 px vertical padding. Compact tree rows use 4 px                                            | 44 px target, 12 px per side for a one-line tree row. Rows with a separate touch control use 4 px around that control |
| Group heading                         | 16 px line, 8 px to the rule when shown                                                                  | 16 px line, 8 px to the rule when shown                                                                               |
| Property button                       | 28 px height, 4 px side padding and gap, 12 px glyph                                                     | 44 px height, 4 px side padding and gap, 12 px glyph                                                                  |
| Menu row                              | 20 px line, 4 px vertical and 8 px side padding                                                          | 20 px line, 12 px vertical and side padding                                                                           |
| Leading choice slot                   | 20 px for a glyph or member avatar                                                                       | 20 px for a glyph or member avatar                                                                                    |
| Choice indicator                      | 16 px slot at the trailing inset                                                                         | 16 px slot at the trailing inset                                                                                      |
| Dialog close                          | 28 px target, 16 px glyph. Header rule is at least 4 px away                                             | 44 px target, 16 px glyph. Header rule is at least 4 px away                                                          |
| Section addition                      | 28 px bordered control with an Add glyph                                                                 | 44 px target                                                                                                          |
| Segmented control                     | Painted track, 4 px inset and gap                                                                        | Painted track, 4 px inset and gap                                                                                     |
| Key cap                               | 16 px height and line, 4 px side padding, 1 px edge                                                      | 16 px height and line, 4 px side padding, 1 px edge                                                                   |
| Footer actions                        | 32 px controls, 8 px action gap, 24 px dialog inset                                                      | 44 px primary control, 16 px side inset, 12 px vertical inset plus safe area                                          |
| Button and input                      | 32 px height. Compact button uses 28 px                                                                  | 44 px height                                                                                                          |
| Inline, row action and toolbar glyphs | 16 px                                                                                                    | 16 px                                                                                                                 |
| Row action and toolbar target         | 28 px by 28 px                                                                                           | 44 px by 44 px                                                                                                        |
| Leading editor toolbar target         | Align the glyph to the editor text column on wide screens.                                               | Center the glyph in the full target below 768 px. Use 2 px of leading padding on wider screens.                       |

## Components

- `Stack` owns a vertical gap and alignment.
- `Inline` owns a horizontal gap, alignment, justification and wrapping.
- `Inset` owns symmetric padding.
- `Region` separates fixed and scrolling areas. Scroll sentinels set
  `data-edge-top` and `data-edge-bottom` on adjacent fixed regions. Hairlines
  use `border-edge-subtle` when content overflows, or `data-edge-always` marks
  a sidebar edge. `shadow-edge-top` and `shadow-edge-bottom` follow sentinels and
  change with `duration-120`. Reduced motion removes the transition.
- `Divider` has no margin. Its parent owns the space.
- `ListRow` owns leading and trailing slots, label, help and value. It centers
  content vertically. Densities are `tree`, `setting` and `menu`; `indent` adds
  empty disclosure slots. Trailing types are `chevron`, `value`, `switch`,
  `action`, `menu` or none.
- `IconButton` uses `row`, `toolbar`, `header` or `rail` size. Its target grows
  around a fixed glyph box.
- `Button` uses `compact` or `default` size and a semantic variant.
- `SectionHeading` holds a label, optional count and optional action. Its
  parent owns the gap to the group.
- `Card` is a raised, rounded container without padding. Its rows own their
  padding. Dividers between rows align with the inner row edge. Draw each rule on a straight edge apart from the rounded fill. Keep row controls 4 px from the rule.
- `Panel` owns equal padding and a stack whose group gap equals that padding.
- `Toolbar` is an inline group of icon buttons with the item gap. Its floating variant owns the overlay surface and position.
- `PreviewBlock` owns the preview surface, subtle edge, radius and equal inset.
- `Field`, `TextField`, `SelectField` and `TextAreaField` share label, control,
  help and error spacing. A form is a stack of fields.
- `SwitchRow` is a setting row whose whole surface toggles its switch.
- `Pill` states a fact in small type. Neutral uses the quiet surface; accent, success and danger use their tone surface, a tone dot and strong text.
  A toned pill states its tone with its dot and its words. Its surface is decoration and has no surface contrast rule, also on a raised card.
- `Meter` uses accent fill and says "Almost full" from 90 percent. At the limit it says "Limit reached" with danger fill and text.
  Meter kind progress shows a task that advances, such as a bounded wait. It keeps the accent fill and its supplied words at every value.
- `Notice`, `EmptyState`, `Toast` and `Tooltip` use equal padding.
- `Sheet` owns the phone header, scrolling body and pinned footer. Header
  glyphs align with the body inset. Its footer has one full-width primary
  button and adds the safe area at the bottom.
- `Dialog` owns equal desktop padding and title, body and footer gaps. The command frame owns block insets and gaps; regions own equal side insets (desktop 6, phone 4) for row fills.
  The query field owns equal block padding. Its divider stays outside layout.
  The phone handle and safe area are outside the content inset. The handle area is 24 px high. If there is no Back button, the title starts at the body inset. Use DialogFooter for form actions. Keep it outside the scrolling body and align inline actions to the end.
- `Menu` and `Popover` own equal padding, the overlay surface and menu rows. Open at the trigger edge. Keep the surface within the content column and visible viewport.
  Pinned rows in a menu sheet share the width and content edge of the scrolling rows.
- A single-choice picker uses a sheet on a narrow coarse pointer. A choice takes effect and closes the picker. Put multi-field actions in the shared footer.
  When a desktop picker has actions, its fields scroll separately from its footer.

Command result rows keep their content at the dialog inset. Their optical fills extend to 4 px from the phone sheet edge.

## Sidebar

A panel contains fixed top, scrolling tree and fixed status regions. Padding
belongs inside each region. The top holds the phone header, workspace switcher
and toolbar. Only the tree scrolls. The status footer has no extra panel
padding below it. Phone safe area belongs below the status line.

The drawer fills the phone width. Sidebar disclosures keep targets in the row and fills inside its focus outline,
clear of folder icons. Leaf slots align icons. Phone names have at most two
lines. Names use ellipses and full
accessible names. Desktop tooltips show full names. Phone menus stay visible;
fine pointer menus show on hover and focus. Other views keep an empty menu slot.

Rail buttons share one size role. The rail owns padding and item gap; the
status line uses the panel inset and its own line height.

## Note editor

The note scroll edges stay outside the text layout. Put the word count on the
label edge of the right panel, with an empty disclosure slot. At widths that
hide the panel, put the count on the label edge at the end of Note actions,
below a divider. Use secondary text in both places. The menu uses the
available height below its trigger. Its scroll edge shows a
shadow while content is hidden. Use the sidebar status line for connection
problems. Use a toast for a change to Viewer.

## Page lists

Pages reached from the rail have no back control before the title. A list
page has one content edge for its title and rows. Keep the title on its own.
When the list is empty, use the `Page` empty-state slot. It centers the shared
`EmptyState` in the free area under the title, with an icon, title and one help
line. Put the explanation there instead of repeating it below the page title.

## Settings

Order settings by scope: the Profile card, Security, Preferences, Workspace,
then Administration (administrators only). Its account list is Users, with
the `accounts` deep link. Profile has no second entry in a group. Keep the
workspace name with its group and Appearance and editor as the default.
Deep links name their section regardless of group order.

Desktop navigation uses the sidebar density. Its account card has equal
padding. Desktop content is a scrolling region with a stack of flat row
groups and full-width dividers. Phone groups use cards. Their headings align
with the outer card edge. Headings above tiles align with the tiles.
Section headings have no separate inset. Desktop navigation headings keep the row content edge.
Keep vertical padding outside the Settings scroller and side padding inside; rows and tiles use inset focus outlines, with the phone safe area below the bottom inset.

Every visible Settings header has a horizontal divider, including the root,
loading, topic, form, picker and confirmation headers. The shared edge token
paints it outside layout, even when content fits. Only hidden content adds a shadow.

Title blocks have one group gap after them. Rows center their content and align text left. Phone action rows have no second filled or outlined button.

Keep short edits and forms on the section. Long pickers, editors and confirms can use a sub-level.

Forms use one edge and `fine:max-w-lg`, with full phone width. Only a fixed
`w-28` short field can sit beside its long field. Other fields share both edges. Use `SectionHeading` groups, `gap-6`, and fields `gap-3`.
All levels use the container header and footer roles. Back, Close and Cancel discard drafts. Primary actions retain their
verb or value-edit label. Focus stays in the modal and returns to its trigger.

## Checks

`tools/check-design-rules.mjs` runs in `pnpm lint`. It refuses feature
margins except `m-0`, child space utilities, padding and gap utilities,
minimum heights, arbitrary values and inline spacing. Shared UI code can use
only scale steps. The CSS check refuses layout utilities, screen descendant selectors and doubled-class selectors.

`tools/design-system-allow.json` records cases with a reason and can only shrink. New exceptions require a component variant and a contract update. Run `node tools/check-design-rules.mjs --prune` to remove entries that no longer match.

### Diagrams

Keep inline diagram text readable. Fit to the note column down to a scale of
0.75, then use horizontal scrolling. Show an edge fade while more content is
outside the column. Keep vertical note scrolling available over a diagram.
Cap an inline diagram at 800 px, or 60 percent of the dynamic viewport on a
coarse pointer. Put one Expand action above the drawing, outside its content.

The expanded diagram uses the image viewer controls on an opaque page surface.
Open at Fit when the scale is at least 0.625. Otherwise show the start at 100
percent. The percent button resets to 100 percent. Fit, zoom, pan, pinch and
Close remain available. Close returns focus to Expand without moving the note.
Render the vector in a second opaque-origin sandbox. Exchange bounded geometry
only. Note source cannot set renderer configuration. Older diagrams with inline
configuration or YAML configuration show source instead of applying that
configuration. Diagrams that exceed the fixed source, time or size limits also
show source with a retry action.

## Frame geometry

The frame measures the note column with its current gutters. When both panels
fit, the content sits between them. When only the left panel fits, the right
region can open over the content. When the left panel also needs more space,
navigation opens in a drawer. The device stores each chosen width.

Only the frame size hook sets `--frame-sidebar-width` and `--frame-side-width`.
The sidebar and side region use these properties. Each separator supports
pointer and keyboard input. The default widths are 304 px and 288 px.
