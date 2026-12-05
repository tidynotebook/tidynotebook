import type { NotificationMessage, SendResult } from './notifications.ts';

export interface NotificationServiceResponse {
  readonly status: number;
  readonly body: string;
  readonly header: (name: string) => string | undefined;
}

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
  summary?(fields: Readonly<Record<string, string>>): string;
  readonly response?: (
    reply: NotificationServiceResponse,
  ) => SendResult | undefined;
  build(
    field: (key: string) => string,
    message: NotificationMessage,
    click: string,
  ): {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signingSecret?: string;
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
  pattern = /^[A-Za-z0-9._~+/-]+=*$/,
): NotificationServiceField {
  return {
    key,
    label,
    help,
    invalid: 'Enter a valid ' + label.toLowerCase() + '.',
    secret: true,
    optional,
    normalize: (value) => (pattern.test(value) ? value : null),
  };
}

function webhookField(
  help: string,
  matches?: (url: URL) => boolean,
): NotificationServiceField {
  return {
    key: 'webhookUrl',
    label: 'Webhook address',
    help,
    invalid: matches
      ? 'Enter the HTTPS webhook address from this service.'
      : 'Enter an HTTPS address without sign-in details or a fragment.',
    secret: true,
    destination: matches === undefined,
    normalize(value) {
      const url = URL.parse(value);
      return url?.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.href.includes('#') &&
        (!matches || (!url.port && matches(url)))
        ? url.href
        : null;
    },
  };
}

function signingSecret(value: string): string | null {
  if (!value.startsWith('whsec_')) return null;
  try {
    const key = atob(value.slice(6));
    return key.length >= 24 && key.length <= 64 && btoa(key) === value.slice(6)
      ? value
      : null;
  } catch {
    return null;
  }
}

function property(value: unknown, key: string): unknown {
  return value && typeof value === 'object'
    ? Reflect.get(value, key)
    : undefined;
}

function replyJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

const accepted = { kind: 'accepted' } as const;
const refused = {
  kind: 'refused',
  reason: 'The notification service refused this message.',
} as const;
const gone = {
  kind: 'gone',
  reason: 'This channel no longer exists.',
} as const;

function retry(seconds: unknown): SendResult {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? { kind: 'retry', afterSeconds: Math.min(43_201, Math.ceil(seconds)) }
    : { kind: 'retry' };
}

function shortText(value: string, limit: number): string {
  return value.slice(0, limit).toWellFormed();
}

function slackText(text: string) {
  return {
    type: 'plain_text',
    text: text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;'),
    emoji: false,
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
  {
    kind: 'pushover',
    name: 'Pushover',
    description: 'Get task reminders through Pushover.',
    fields: [
      tokenField(
        'userKey',
        'User key',
        'Copy the user key from your Pushover account.',
        false,
        /^[A-Za-z0-9]{30}$/,
      ),
      tokenField(
        'applicationToken',
        'Application token',
        'Create an application in Pushover and copy its API token.',
        false,
        /^[A-Za-z0-9]{30}$/,
      ),
    ],
    build(field, message, click) {
      return jsonRequest('https://api.pushover.net/1/messages.json', {
        user: field('userKey'),
        token: field('applicationToken'),
        title: shortText(message.title, 250),
        message: message.body,
        priority: message.priority === 1 ? 1 : 0,
        url: click,
        url_title: 'Open task',
      });
    },
    response({ status, body, header }) {
      if (status === 429) {
        const reset = Number(header('x-limit-app-reset')) - Date.now() / 1000;
        if (reset > 0) return retry(reset);
      }
      if (status >= 200 && status < 300)
        return property(replyJson(body), 'status') === 1 ? accepted : refused;
      return undefined;
    },
  },
  {
    kind: 'telegram',
    name: 'Telegram',
    description: 'Get task reminders from a bot in a Telegram chat.',
    fields: [
      tokenField(
        'botToken',
        'Bot token',
        'Create a bot with BotFather and copy its token.',
        false,
        /^\d+:[A-Za-z0-9_-]+$/,
      ),
      {
        key: 'chatId',
        label: 'Chat ID',
        help: 'Enter the numeric chat ID or the public channel @username.',
        invalid: 'Enter a valid Telegram chat ID or channel @username.',
        normalize: (value) =>
          (/^-?[1-9]\d{0,15}$/.test(value) &&
            Number.isSafeInteger(Number(value))) ||
          /^@[A-Za-z0-9_]{1,32}$/.test(value)
            ? value
            : null,
      },
    ],
    build(field, message, click) {
      const chat = field('chatId');
      // Telegram detects mentions and commands even without a parse mode.
      const text = (message.title + '\n' + message.body)
        .replace(/(?<![\p{L}\p{N}_])@(?=[A-Za-z0-9_])/gu, '@\u200b')
        .replace(/(?<![\p{L}\p{N}_/<>])\/(?=[A-Za-z0-9_])/gu, '/\u200b');
      return jsonRequest(
        'https://api.telegram.org/bot' + field('botToken') + '/sendMessage',
        {
          chat_id: chat.startsWith('@') ? chat : Number(chat),
          text,
          link_preview_options: { is_disabled: true },
          reply_markup: {
            inline_keyboard: [[{ text: 'Open task', url: click }]],
          },
        },
      );
    },
    response({ status, body }) {
      const reply = replyJson(body);
      const error = property(reply, 'error_code');
      const seconds = property(property(reply, 'parameters'), 'retry_after');
      if (status === 429 || error === 429) {
        if (typeof seconds === 'number' && seconds > 0) return retry(seconds);
        return status === 429 ? undefined : retry(undefined);
      }
      if (status === 404) return refused;
      if (status >= 200 && status < 300) {
        if (typeof error === 'number' && error >= 500) return retry(undefined);
        return property(reply, 'ok') === true ? accepted : refused;
      }
      return undefined;
    },
  },
  {
    kind: 'discord',
    name: 'Discord',
    description: 'Post task reminders in a Discord channel.',
    fields: [
      webhookField(
        'Copy the webhook address from the Discord channel settings.',
        (url) =>
          url.hostname === 'discord.com' &&
          !url.search &&
          /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(
            url.pathname,
          ),
      ),
    ],
    build(field, message, click) {
      return jsonRequest(field('webhookUrl') + '?wait=true', {
        allowed_mentions: { parse: [] },
        embeds: [
          {
            author: { name: shortText(message.title, 256) },
            description: message.body,
            title: 'Open task',
            url: click,
          },
        ],
      });
    },
    response({ status, body }) {
      const reply = replyJson(body);
      const code = property(reply, 'code');
      if (status === 429) {
        const seconds = property(reply, 'retry_after');
        return typeof seconds === 'number' && seconds > 0
          ? retry(seconds)
          : undefined;
      }
      if (code === 10003 || code === 10015) return gone;
      if (code === 50027) return refused;
      if (status >= 200 && status < 300 && code !== undefined) return refused;
      return undefined;
    },
  },
  {
    kind: 'slack',
    name: 'Slack',
    description: 'Post task reminders in a Slack channel.',
    fields: [
      webhookField(
        'Copy the incoming webhook address from the Slack app settings.',
        (url) =>
          ['hooks.slack.com', 'hooks.slack-gov.com'].includes(url.hostname) &&
          !url.search &&
          /^\/services\/(?:[A-Za-z0-9_-]+\/){2}[A-Za-z0-9_-]+$/.test(
            url.pathname,
          ),
      ),
    ],
    build(field, message, click) {
      const text = slackText(message.title + '\n' + message.body);
      return jsonRequest(field('webhookUrl'), {
        text: text.text,
        parse: 'none',
        mrkdwn: false,
        unfurl_links: false,
        unfurl_media: false,
        blocks: [
          {
            type: 'section',
            text,
            accessory: {
              type: 'button',
              action_id: 'open_task',
              text: slackText('Open task'),
              url: click,
            },
          },
        ],
      });
    },
    response({ status, body }) {
      const value = body.trim();
      if (
        [
          'no_active_hooks',
          'no_service',
          'no_service_id',
          'no_team',
          'team_disabled',
          'channel_is_archived',
          'channel_not_found',
        ].includes(value)
      )
        return gone;
      if (value === 'invalid_token') return refused;
      if (status >= 200 && status < 300)
        return value === 'ok' ? accepted : refused;
      return undefined;
    },
  },
  {
    kind: 'teams',
    name: 'Microsoft Teams',
    description: 'Post task reminders through Microsoft Teams Workflows.',
    fields: [
      webhookField(
        'Copy the webhook address from a Teams workflow that allows anyone to call it.',
        (url) =>
          url.hostname.endsWith('.api.powerplatform.com') &&
          /^\/powerautomate\/automations\/direct\/(?:cu\/\d+\/)?workflows\/[a-f0-9-]+\/triggers\/[A-Za-z0-9_-]+\/paths\/invoke\/?$/.test(
            url.pathname,
          ) &&
          !!url.searchParams.get('sig'),
      ),
    ],
    build(field, message, click) {
      return jsonRequest(field('webhookUrl'), {
        type: 'message',
        attachments: [
          {
            contentType: 'application/vnd.microsoft.card.adaptive',
            contentUrl: null,
            content: {
              type: 'AdaptiveCard',
              version: '1.2',
              body: [message.title, message.body].map((text) => ({
                type: 'RichTextBlock',
                inlines: [{ type: 'TextRun', text }],
              })),
              actions: [
                { type: 'Action.OpenUrl', title: 'Open task', url: click },
              ],
            },
          },
        ],
      });
    },
    response({ status, body }) {
      const error = property(replyJson(body), 'error');
      const code = property(error, 'code');
      if (
        status === 200 &&
        (code === 'TooManyRequests' ||
          body.includes('Microsoft Teams endpoint returned HTTP error 429'))
      )
        return retry(undefined);
      if (code === 'WorkflowNotFound' || code === 'WorkflowTriggerIsNotEnabled')
        return gone;
      if (status >= 200 && status < 300 && error !== undefined) return refused;
      return undefined;
    },
  },
  {
    kind: 'webhook',
    name: 'Webhook',
    description: 'Send task reminders to an HTTPS address.',
    fields: [
      webhookField('Enter the HTTPS address that receives your webhook.'),
      {
        key: 'signingSecret',
        label: 'Signing secret',
        help: 'Leave this empty unless your receiver verifies Standard Webhooks signatures. For signed requests, enter a secret that starts with whsec_.',
        invalid: 'Enter whsec_ followed by 24 to 64 random bytes in base64.',
        secret: true,
        optional: true,
        normalize: signingSecret,
      },
    ],
    build(field, message, click) {
      const secret = field('signingSecret');
      return {
        ...jsonRequest(field('webhookUrl'), {
          type: 'task.reminder',
          timestamp: new Date(message.timestamp ?? 0).toISOString(),
          data: {
            title: message.title,
            body: message.body,
            url: click,
            priority: message.priority,
          },
        }),
        ...(secret ? { signingSecret: secret } : {}),
      };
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
