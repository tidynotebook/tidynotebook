import type { NotificationMessage } from './notifications.ts';

export interface NotificationServiceField {
  readonly key: string;
  readonly label: string;
  readonly help: string;
  readonly invalid: string;
  readonly optional?: boolean;
  readonly secret?: boolean;
  readonly destination?: boolean;
  readonly initial?: string | (() => string);
  normalize(value: string): string | null;
}

export interface NotificationService {
  readonly kind: string;
  readonly name: string;
  readonly description: string;
  readonly notice?: string;
  readonly fields: readonly NotificationServiceField[];
  summary(fields: Readonly<Record<string, string>>): string;
  build(
    field: (key: string) => string,
    message: NotificationMessage,
    click: string,
  ): {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
  };
}

function serverField(
  help: string,
  initial?: string,
  root = false,
): NotificationServiceField {
  return {
    key: 'server',
    label: 'Server address',
    help,
    invalid: root
      ? 'Enter the root HTTPS address of the server.'
      : 'Enter an HTTPS address without sign-in details, a query or a fragment.',
    destination: true,
    ...(initial === undefined ? {} : { initial }),
    normalize(value) {
      const url = URL.parse(value);
      if (
        !url ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.href.includes('?') ||
        url.href.includes('#') ||
        (root && url.href !== url.origin + '/')
      )
        return null;
      return root ? url.origin : url.href.replace(/\/+$/, '');
    },
  };
}

function tokenField(
  key: string,
  label: string,
  help: string,
  optional = false,
): NotificationServiceField {
  return {
    key,
    label,
    help,
    invalid: 'Enter a valid ' + label.toLowerCase() + '.',
    secret: true,
    optional,
    normalize: (value) => (/^[A-Za-z0-9._~+/-]+=*$/.test(value) ? value : null),
  };
}

function newTopic(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return 'tidy-' + Array.from(bytes, (byte) => alphabet[byte & 31]).join('');
}

function jsonRequest(
  url: string,
  body: unknown,
  headers?: Record<string, string>,
) {
  return {
    url,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

function serverSummary(fields: Readonly<Record<string, string>>) {
  return fields['server']?.replace(/^https:\/\//, '') ?? '';
}

export const notificationServices: readonly NotificationService[] = [
  {
    kind: 'bark',
    name: 'Bark',
    description: 'Get task reminders on your iPhone.',
    notice:
      'Bark sends task reminders as Time Sensitive. Allow Time Sensitive Notifications for Bark on your iPhone.',
    fields: [
      tokenField(
        'deviceKey',
        'Device key',
        'Copy the device key from Bark on your iPhone.',
      ),
      serverField(
        'Use the Bark server or enter your own HTTPS address.',
        'https://api.day.app',
      ),
    ],
    summary: serverSummary,
    build(field, message, click) {
      return jsonRequest(field('server') + '/push', {
        device_key: field('deviceKey'),
        title: message.title,
        body: message.body,
        level: 'timeSensitive',
        url: click,
      });
    },
  },
  {
    kind: 'gotify',
    name: 'Gotify',
    description: 'Get task reminders through Gotify.',
    fields: [
      serverField('Enter the HTTPS address of your Gotify server.'),
      tokenField(
        'applicationToken',
        'Application token',
        'Create an application in Gotify and copy its token.',
      ),
    ],
    summary: serverSummary,
    build(field, message, click) {
      return jsonRequest(
        field('server') + '/message',
        {
          title: message.title,
          message: message.body,
          priority: { 1: 8, 2: 5, 3: 3, 4: 3 }[message.priority],
          extras: { 'client::notification': { click: { url: click } } },
        },
        { 'X-Gotify-Key': field('applicationToken') },
      );
    },
  },
  {
    kind: 'ntfy',
    name: 'ntfy',
    description: 'Get task reminders through ntfy.',
    fields: [
      serverField(
        'For a private server, ask the operator to allow its host.',
        'https://ntfy.sh',
        true,
      ),
      {
        key: 'topic',
        label: 'Topic',
        help: 'Anyone who knows a public topic can read it. Use a long random name or protect the topic on the server.',
        invalid:
          'Use 1 to 64 letters, numbers, underscores or hyphens for the topic.',
        initial: newTopic,
        normalize: (value) =>
          /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null,
      },
      tokenField(
        'accessToken',
        'Access token',
        'Enter a token for a protected topic.',
        true,
      ),
    ],
    summary(fields) {
      return serverSummary(fields) + ', topic ' + (fields['topic'] ?? '');
    },
    build(field, message, click) {
      const token = field('accessToken');
      return jsonRequest(
        field('server') + '/',
        {
          topic: field('topic'),
          title: message.title,
          message: message.body,
          priority: { 1: 5, 2: 4, 3: 3, 4: 3 }[message.priority],
          click,
        },
        token ? { Authorization: 'Bearer ' + token } : undefined,
      );
    },
  },
];

export function notificationService(
  kind: string,
): NotificationService | undefined {
  return notificationServices.find((service) => service.kind === kind);
}

export function normalizeNotificationField(
  field: NotificationServiceField,
  input: unknown,
): string | null {
  if (typeof input !== 'string') return null;
  const value = field.secret ? input : input.trim();
  if (value.length === 0 || value.length > 2048) return null;
  const normalized = field.normalize(value);
  return normalized && normalized.length <= 2048 ? normalized : null;
}
