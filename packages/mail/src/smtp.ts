/** One SMTP server, with the password opened. */
export type SmtpServer = {
  readonly host: string;
  readonly port: number;
  /** TLS from the first byte, an upgrade that must happen, or no protection. */
  readonly security: 'tls' | 'starttls' | 'none';
  readonly username: string | null;
  readonly password: string | null;
};

/**
 * The longest waits of one message, in milliseconds. A mail server that does
 * not answer must not hold a test message or the stop of the process for the
 * two minutes that the library waits by default.
 */
const mailTimeouts = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
} as const;

/** What the transport library receives for one mail server. */
export function smtpOptions(server: SmtpServer): {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly requireTLS: boolean;
  readonly ignoreTLS: boolean;
  readonly auth?: { readonly user: string; readonly pass: string };
  readonly connectionTimeout: number;
  readonly greetingTimeout: number;
  readonly socketTimeout: number;
} {
  return {
    host: server.host.startsWith('[') ? server.host.slice(1, -1) : server.host,
    port: server.port,
    // TLS from the first byte, an upgrade that must happen, or no protection
    // at all, so a STARTTLS server that drops the upgrade sends nothing.
    secure: server.security === 'tls',
    requireTLS: server.security === 'starttls',
    ignoreTLS: server.security === 'none',
    ...(server.username === null
      ? {}
      : { auth: { user: server.username, pass: server.password ?? '' } }),
    ...mailTimeouts,
  };
}
