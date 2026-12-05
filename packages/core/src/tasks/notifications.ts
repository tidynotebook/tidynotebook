import type { Priority } from './model.ts';

export interface NotificationMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly tag: string;
  readonly priority: Priority;
  readonly timestamp?: number;
  readonly badge?: number;
}

export type SendResult = (
  | { readonly kind: 'accepted' }
  | { readonly kind: 'retry'; readonly afterSeconds?: number }
  | { readonly kind: 'gone' | 'refused'; readonly reason: string }
) & { readonly statusCode?: number | undefined };

export interface NotificationConfig {
  readonly public: unknown;
  readonly secret: unknown;
}

export interface ChannelAdapter<Signal> {
  readonly kind: string;
  readonly capabilities: {
    readonly badge: boolean;
    readonly replaceByTag: boolean;
    readonly priority: boolean;
  };
  validate(input: unknown): NotificationConfig;
  send(
    message: NotificationMessage,
    config: NotificationConfig,
    signal: Signal,
    deliveryId?: string,
  ): Promise<SendResult>;
}

export interface Dispatch {
  readonly kind: string;
  readonly deliveryId?: string;
  readonly message: NotificationMessage;
  readonly publicConfig: unknown;
  readonly sealedConfig: string;
}

export interface NotificationWork {
  computeSchedules(): Promise<number>;
  planDueSchedules(): Promise<number>;
  claimDelivery(): Promise<string | null>;
  beginDispatch(token: string): Promise<Dispatch | null>;
  recordDeliveryResult(token: string, result: SendResult): Promise<void>;
}
