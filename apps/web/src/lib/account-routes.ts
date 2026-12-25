/** The title of the accounts page, which is also its breadcrumb part. */
export const accountsTitle = 'Users';

/**
 * The path of the page that accepts an invitation. The server writes the
 * same path into every invitation link, in
 * `apps/server/src/auth/invitations.ts`.
 */
export const invitationRoute = '/invitation';

/** The page of a sign-up under open registration. */
export const signUpRoute = '/signup';

/** The page that a verification link opens. The server writes this path. */
export const verificationRoute = '/verify';

/** The page that asks for a password reset message. */
export const forgotPasswordRoute = '/forgot-password';

/**
 * The page that a reset link opens. The server writes the same path into
 * every reset message, in `apps/server/src/auth/better-auth.ts`.
 */
export const resetPasswordRoute = '/reset-password';
