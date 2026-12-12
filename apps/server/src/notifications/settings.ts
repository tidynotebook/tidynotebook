import { createECDH } from 'node:crypto';

export interface VapidSettings {
  readonly subject: string;
  readonly publicKey: string;
  readonly privateKey: string;
}

export interface NotificationSettings {
  readonly vapid: VapidSettings | null;
  readonly privateHosts: readonly string[];
}

export function readNotificationSettings(
  raw: Readonly<Record<string, string | undefined>>,
): { ok: true; value: NotificationSettings } | { ok: false; issue: string } {
  const privateHosts: string[] = [];
  for (const token of (raw['TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS'] ?? '').split(
    ',',
  )) {
    const host = token.trim().toLowerCase().replace(/\.$/, '');
    if (!host) continue;
    const url = URL.parse('https://' + host);
    if (
      !url ||
      url.host !== host ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      host.includes('*')
    )
      return {
        ok: false,
        issue:
          'TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS: enter host names separated by commas.',
      };
    privateHosts.push(url.hostname.replace(/^\[|\]$/g, ''));
  }
  const publicKey = raw['TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY'],
    privateKey = raw['TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY'],
    subject = raw['TIDYNOTEBOOK_PUSH_SUBJECT'];
  if (!publicKey && !privateKey && !subject)
    return { ok: true, value: { privateHosts, vapid: null } };
  if (!publicKey || !privateKey || !subject)
    return {
      ok: false,
      issue:
        'Set TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY, TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY and TIDYNOTEBOOK_PUSH_SUBJECT together.',
    };
  const url = URL.parse(subject);
  if (
    !url ||
    url.username ||
    url.password ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'mailto:' && /^[^\s@]+@[^\s@]+$/.test(url.pathname))
    )
  )
    return {
      ok: false,
      issue:
        'TIDYNOTEBOOK_PUSH_SUBJECT: enter a contact mailto or HTTPS address.',
    };
  try {
    if (!/^[A-Za-z0-9_-]{43}$/.test(privateKey)) throw new Error();
    const key = createECDH('prime256v1');
    key.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (key.getPublicKey().toString('base64url') !== publicKey)
      throw new Error();
  } catch {
    return {
      ok: false,
      issue:
        'TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY and TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY must be a matching P-256 key pair.',
    };
  }
  return {
    ok: true,
    value: { privateHosts, vapid: { publicKey, privateKey, subject } },
  };
}
