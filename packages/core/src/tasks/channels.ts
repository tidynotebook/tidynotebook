export type ChannelConfig =
  | { readonly server: string; readonly topic: string }
  | { readonly browser: string };

export interface NotificationChannel {
  readonly id: string;
  readonly kind: 'webpush' | 'ntfy';
  readonly name: string;
  readonly enabled: boolean;
  readonly showTaskName: boolean;
  readonly revision: number;
  readonly publicConfig: ChannelConfig;
  readonly lastSuccess: string | null;
  readonly failureCount: number;
  readonly disabledReason: string | null;
}

export type SavedChannel = {
  readonly channel: NotificationChannel;
  readonly sealedConfig: string;
};

export interface AccountChannels {
  list(): Promise<readonly NotificationChannel[]>;
  read(id: string): Promise<SavedChannel | null>;
  add(value: SavedChannel): Promise<void>;
  replace(value: SavedChannel): Promise<void>;
  remove(id: string): Promise<boolean>;
}
