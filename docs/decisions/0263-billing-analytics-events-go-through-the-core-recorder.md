# 0263. Billing analytics events go through the core recorder

The analytics catalog holds events whose source is billing, such as
`subscription.started`. Only the billing service of the operator knows these
facts. The core keeps the analytics choice of each account and the key of
the pseudonym, so the billing service sends each event to the operation
`recordOperatorAnalyticsEvent` of the operator API (record 0190).

The core checks the event against the catalog and the policy of the
installation, and the recorder reads the choice of the account before each
send, as for every other event. The billing service never holds the key of
the pseudonym or the key of the analytics service, and it does not need to
read the choice of the account.

The request names a key of the billing fact and its time. The recorder makes
the outgoing id from the key, so a retry of the same fact gets the same id.
The analytics service removes a copy with the same id later, so a report can
show two copies for a short time. A sink without ids, such as the log sink,
writes each copy. The fact time is the capture time for the consent
check, so an account that turned analytics on after the fact sends nothing
about it.

The answer is 204 for each valid request, also when the server drops the
event, so the billing service cannot learn the analytics choice of an
account.
