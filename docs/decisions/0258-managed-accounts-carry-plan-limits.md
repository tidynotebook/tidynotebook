# 0258. Managed accounts carry plan limits

The operator sets plan limits with the existing revision check. The core
stores rules for an account without storing plan names, prices or billing
state. An account without managed limits uses its installation settings.

When a managed owner loses collaboration, its existing members can still
read and export. The database uses a viewer role for access and keeps the
stored roles so the owner can restore editing. The owner can still work in
the workspace. Live rooms and new invitations require collaboration.

A workspace count limit applies to new workspaces. A publishing limit stops
new links and public access. A reminder channel limit stops external
deliveries. The existing workspaces, links and channel settings stay in
the database.
