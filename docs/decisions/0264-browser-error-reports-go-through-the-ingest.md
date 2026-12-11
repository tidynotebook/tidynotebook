# 0264. Browser error reports go through the ingest

The web application can report its uncaught errors and the errors that a
route boundary holds to the browser project of Sentry. The reports are off
unless the operator sets `NOTESAPP_SENTRY_WEB_DSN`. The setup state tells
the browser whether they are on, so an installation without a DSN loads no
error SDK in the browser.

The browser never connects to Sentry. The Sentry browser client uses a
transport that sends each error event in an `errors` batch to
`POST /api/ingest`, the same route and the same browser transport as product
analytics. The server sends the report on to the DSN. So the network address
of the person does not reach Sentry, the content policy of the shell keeps
`connect-src 'self'`, and an extension that blocks the address of Sentry does
not hide a fault.

The server does not trust the browser. It keeps the fields of the scrubbing
of record 0260, removes each error message, keeps a page path only when it
is a template, and adds the account identifier, the release and the
environment itself. The user agent of the request goes with the report, so
Sentry can name the browser and its legacy browser and web crawler filters
apply. Only a signed-in account can send a report, so a stranger cannot use
the quota.

Each report counts in the one error budget of the installation, which the
server errors also use: 15 in one hour and 90 in one day, in the counter
that every replica shares. One account sends at most 10 reports in one day. A key rate limit of Sentry needs a paid plan, and these limits hold
on every plan. The browser also sends at most 3 reports of one error and 10
in all from one page, drops a repeat of the last error, and sends nothing
from an automated browser.

The browser client has no tracing, no session replay, no session tracking,
no breadcrumbs and no user feedback, and it loads after the first paint, so
the first screen does not grow by the size of the SDK. The filters drop only
noise that is not a fault of the application: frames of browser extensions,
the ResizeObserver loop message, and a request that a navigation stopped.
Every other error is a fault to repair, not to filter.

Do Not Track and Global Privacy Control stop product analytics but not the
error reports. A report is not tracking: it holds no content, no network
address and no browsing history, it goes to a processor of the operator, and
it serves the repair of the service.

The release of a report is `core@` and the build commit, the same as the
server. The build writes hidden source maps, which the server does not serve
(record 0013). The operator uploads them to the browser project before the
image serves, with `tools/upload-source-maps.mjs`, so a minified stack
resolves to the source. The release workflow holds no secret, so it does not
upload them.

Sentry matches a frame to its map by a debug ID. The build writes the ID of
each script into its map and into a manifest beside the served directory,
and it does not change the script, because a debug ID snippet in each script
costs more than the first-screen budget allows. The upload sends the scripts
and the maps unchanged, and the Sentry CLI reads the ID of each script from
its map, so the uploaded files are the served files. The server adds the IDs of
its own manifest to the `debug_meta` of a report and drops the `debug_meta`
of the browser, so the browser cannot name a map.
