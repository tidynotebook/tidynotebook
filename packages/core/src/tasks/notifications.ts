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
  /** The deliveries of the last hour that a service refused with 404 or 410. */
  readonly goneDeliveries: number;
  /** The people that these deliveries belong to. */
  readonly goneRecipients: number;
  /** All deliveries of the last hour that were not cancelled. */
  readonly finishedDeliveries: number;
  readonly acceptedWithoutReceipt: number;
  readonly unknownReceiptGaps: number;
  readonly monitoredReceipts: number;
  readonly monitoredReceiptGaps: number;
  /** The monitored pushes of the last hour whose receipt came after 5 minutes. */
  readonly lateReceipts: number;
  /** The people that the gaps and the late receipts belong to. */
  readonly receiptFailureRecipients: number;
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
