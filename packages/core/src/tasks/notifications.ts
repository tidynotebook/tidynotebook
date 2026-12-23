import type { Priority } from './model.ts';

export interface NotificationMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly tag: string;
  readonly priority: Priority;
  readonly timestamp?: number;
  readonly badge?: number;
  readonly receipt?: string;
}

export type SendResult = (
  | { readonly kind: 'accepted'; readonly receiptExpected?: boolean }
  | {
      readonly kind: 'retry';
      readonly afterSeconds?: number;
      readonly failure?: 'timeout' | 'network';
    }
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
    beforeRequest?: () => Promise<void | (() => Promise<void>)>,
  ): Promise<SendResult>;
}

export interface Dispatch {
  readonly kind: string;
  readonly deliveryId?: string;
  readonly receiptId?: string | null;
  readonly received?: boolean;
  readonly receiptResend?: boolean;
  readonly message: NotificationMessage;
  readonly publicConfig: unknown;
  readonly sealedConfig: string;
}

export interface NotificationHealth {
  readonly overdueSchedules: number;
  readonly overdueDeliveries: number;
  readonly missedSchedules: number;
  readonly failedAttempts: number;
  readonly deadLetters: number;
  readonly acceptedWithoutReceipt: number;
  readonly unknownReceiptGaps: number;
  readonly monitoredReceipts: number;
  readonly monitoredReceiptGaps: number;
  /** The people that the gaps belong to. */
  readonly receiptGapRecipients: number;
  readonly lateReceipts: number;
  /** The people that the late receipts belong to. */
  readonly lateReceiptRecipients: number;
  /** The people who use the product but got no reminder for a day or more. */
  readonly silentRecipients: number;
  readonly receiptResends: number;
  readonly maxDispatchLagSeconds: number;
}

export interface NotificationWork {
  computeSchedules(): Promise<number>;
  planDueSchedules(): Promise<number>;
  claimDelivery(allowReceiptResends?: boolean): Promise<string | null>;
  beginDispatch(token: string): Promise<Dispatch | null>;
  startReceiptResend(token: string): Promise<boolean>;
  cancelReceiptResend(token: string): Promise<void>;
  recordDeliveryResult(token: string, result: SendResult): Promise<void>;
}
