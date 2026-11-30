# 0254. Both sidebars follow the pointer

- Status: Accepted
- Date: 2026-11-30

## Context

The stepped left edge leaves the pointer during a drag. The fixed right region can be too narrow for task details.

## Decision

Replace the steps of record [0035](0035-the-sidebar-width-belongs-to-the-person.md) and the fixed width of record [0137](0137-every-page-shares-the-note-column-and-its-side-region.md). Both separators track pixels, support keyboard adjustment and hide on release after a drag 48 px below minimum. A double click resets the width. Store each choice on the device. The right header button and a palette action toggle the side region.

## Consequences

The default widths are 304 px left and 288 px right. When the note and gutters need more room, the right region overlays content. When the left panel alone takes too much room, it becomes a drawer. Check both sides of the 1280 px default boundary.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
