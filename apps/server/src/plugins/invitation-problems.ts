/** What a person reads when an invitation makes no account. */
export const invitationTitles = {
  invitation_invalid: 'This invitation is not valid. Ask for a new one.',
  invitation_used:
    'This invitation was used already. Sign in to open your account.',
  registration_closed:
    'This installation takes new accounts by invitation. Ask an administrator for one.',
} as const;

export const invitationStatus = {
  // An expired, revoked or unknown invitation returns the same code.
  invitation_invalid: { status: 403, code: 'invitation_invalid' },
  invitation_used: { status: 403, code: 'invitation_used' },
  registration_closed: { status: 403, code: 'registration_closed' },
} as const;
