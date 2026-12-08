# 0259. Log records carry a typed context

Each log record carries the context of its request or job. One schema in
`@notesapp/logging` defines each context field, its form and its export
attribute. The server keeps the context in AsyncLocalStorage, so a call site
does not bind it. A new field is one schema entry.

The schema drops a value that does not have the correct form. One redaction
step changes each text field of an event, so an email address or a secret
cannot reach a record. An event field cannot have the name of a context
field.

An export sink, such as an optional telemetry adapter, reads the same
records. It cannot add a field that the log does not have.

The operation of `http.request.failed` and `http.response.rejected` moved
from an event field to the `operationId` context field. A log query that
reads `operationId` reads the same name.
