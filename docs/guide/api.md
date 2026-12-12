# API keys

An API key lets a program use your account without your password. The
[API reference](../../packages/api-contract/openapi.yaml) lists every
operation.

## Create a key

1. In **Settings** > **API keys and apps**, select **Create API key**.
2. Enter a program name and an expiry, then select **Create key**.
3. Copy the key. The app shows it only once.

A key has all the access of your account, including permanent deletion. Store
it in a secret store, never in source code. An account can have 25 keys.

## Send a request

Send the key in the `Authorization` header. This example lists your
workspaces:

```bash
curl --fail-with-body \
  --header "Authorization: Bearer $TIDY_NOTEBOOK_API_KEY" \
  https://app.tidynotebook.com/api/workspaces
```

On a self-hosted server, use its address. Then list the notes of a workspace:

```bash
curl --fail-with-body \
  --header "Authorization: Bearer $TIDY_NOTEBOOK_API_KEY" \
  "https://app.tidynotebook.com/api/workspaces/$WORKSPACE_ID/files?limit=10"
```

A `401` means a wrong or expired key. A `403` means that your role in the
workspace does not allow the action.

## API conventions

- **Errors:** a refusal is a problem body with a stable `code`. See
  [API problem types](problems.md) for every code.
- **Pages:** a list returns `nextCursor`. Pass it as `cursor` with the same
  filters. `null` means the last page.
- **Retries:** a write takes a mutation ID. Send the same request with the same
  ID after a lost response to get the saved result.
- **Conditional writes:** give the revision that you read, such as
  `seenRevision` or `expectedHead`. A changed item returns `stale_revision`.
- **Changes:** `listWorkspaceChanges` returns ordered note and task changes.
  Keep its cursor to poll. A cursor older than 90 days returns `410`.

## Revoke a key

Select **Revoke** on the key in **Settings** > **API keys and apps**. Access
stops at once.

A password reset, or disabling or deleting the account, revokes all keys.
