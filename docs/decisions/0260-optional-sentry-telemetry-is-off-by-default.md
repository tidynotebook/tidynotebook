# 0260. Optional Sentry telemetry is off by default

The server can send errors, traces, logs and metrics to Sentry. It loads the
SDK only when `NOTESAPP_SENTRY_DSN` holds a value. An installation without a
DSN sends nothing and does not load the SDK.

The server code reports through one telemetry port and the OpenTelemetry API.
Only the adapter module imports the vendor SDK, so another platform needs
only a new adapter.

The adapter turns off each data collection category of the SDK and scrubs
each item before it leaves the process. The scrubbing keeps a closed list of
fields and attributes and drops every other one, because each release of the
SDK can add a new attribute, such as a full URL or a peer address. A request
is named by its route template only. An error keeps its type and stack and
loses its message, because a message can hold note text. Log records reach
Sentry only through the typed log of record 0259.
