# 0265. An open checks the local copy before it counts as current

A device shows its local copy of the notes at once, so an open never waits
for the network. A device that was away for days showed that copy as if it
were current while it caught up, and the footer said that everything was
saved. A person read old notes with no sign and could edit them.

## A check

A cold open, a change of workspace and a return to a tab that was hidden for
one minute or more start a check. The check ends when a read of the feed
comes back empty after the check started. Only an empty read proves that the
device holds every change of the server, so the local store keeps the time
of the last empty read beside the cursor, as `currentAt`. The engine
announces `current` after such a read. A tab that does not hold the lease
reads the time from the store, so the tab that reads the feed ends the check
of every tab.

While the check runs on a connection, the header says `Updating` and the
open note takes no input: the editor, the name and a paste or a drop of an
image wait, and the note says why. Work that the device already holds still
saves. The words and the stop come only after 400 ms, so a check that ends
in one round trip does not flicker. A stop is safer than a queue of edits:
an edit of a copy that is days old joins the work it never saw, and the
result is hard to read even when nothing is lost. A queue of such edits
would only move that moment to later.

When the check cannot run, because the device is offline or sync waits for
the person, the header says when the device was last current, such as
`Updated 3 days ago`, and the note takes edits as offline edits always did.

## A long backlog answers with a snapshot

A device that is behind read the feed page by page, 100 records each, and
applied each record to its copy. Every save of another device is one record,
so the cost grew with the days away and not with the size of the workspace.
For a workspace of 200 notes with a network round trip of 80 ms, the replay
of 4,000 records took 6.3 s and that of 12,000 records took 25.3 s, of which
11.3 s was local work. A snapshot of the same workspace took 1.0 s.

`getChanges` therefore answers `snapshot_required` when the backlog after
the cursor is longer than `catchUpReplayLimit`: twice the live files of the
workspace, and never less than ten pages. The server counts the backlog only
when one page does not reach the high-water cursor, and the count stops one
record past the limit, so a device that is current pays nothing more. Every
client already answers `snapshot_required` with a fresh snapshot that keeps
its drafts and its queue, as for a cursor that predates the retained window,
so the answer needs no new client and no new protocol version.
