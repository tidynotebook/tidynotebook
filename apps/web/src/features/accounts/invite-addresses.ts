export type InviteSeatQuote = {
  readonly key: string;
  readonly free: number | null;
  readonly needed: number;
  readonly refused?: true;
};

export function splitInviteAddresses(input: string): string[] {
  return input.split(/[\s,]+/u).filter(Boolean);
}

export function retainInviteSeatQuote(
  quote: InviteSeatQuote | null,
  input: string,
): InviteSeatQuote | null {
  return quote?.refused && quote.key !== splitInviteAddresses(input).join(',')
    ? null
    : quote;
}

export function invitations(count: number, state = ''): string {
  return [count, state, count === 1 ? 'invitation' : 'invitations']
    .filter((part) => part !== '')
    .join(' ');
}

/** The title of the invite dialog, before and after the send. */
export function inviteTitle(
  workspaceName: string,
  results: readonly { readonly outcome: string }[] | null,
): string {
  if (results === null) return `Invite people to ${workspaceName}`;
  const created = results.filter(({ outcome }) => outcome === 'created').length;
  return created === 0
    ? 'No invitations sent'
    : `${invitations(created)} created`;
}
