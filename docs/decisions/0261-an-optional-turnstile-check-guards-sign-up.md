# 0261. An optional Turnstile check guards sign-up

A sign-up sends a message, and a hosted installation limits the sign-up
messages of one day for the whole installation. A script that solves the
proof of work of record 0115 for many addresses can use that limit, and real
people then cannot sign up until the next day.

An installation can turn on the Cloudflare Turnstile check of a sign-up with
`NOTESAPP_SIGNUP_TURNSTILE=on` and the two keys of a widget. The check is off
by default, so a self-hosted installation loads nothing from Cloudflare and
sends nothing to it. The proof of work stays in both cases.

With the check on, the setup state gives the browser the site key, and the
sign-up form shows the widget. The sign-up sends the token of the widget. The
server sends the token, the secret key and the client address that it resolved
to the siteverify service with `fetch`, with a deadline of five seconds, and
no package of Cloudflare. The server checks the token before the proof of work
and before it reads the address, so the refusal `human_check_failed` is the
same for every address.

A service that does not answer refuses the sign-up. A check that passed in an
outage would remove the protection at the time a script can see it.

The content policy of the application shell names
`https://challenges.cloudflare.com` for scripts and frames only when the check
is on.
