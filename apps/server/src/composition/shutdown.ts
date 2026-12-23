/**
 * The order in which a running server stops.
 *
 * Work stops before the stores that it uses close. The last sums of this
 * process are written after every answer and every call to the object store
 * that they count, and before the store of the counts closes, even when an
 * earlier step fails.
 */
import { closeWithLastWrite, type UsageWrites } from '../usage/writes.ts';

type Closing = { close(): Promise<unknown> };
type ClosingNow = { close(): void };
type Stopping = { stop(): Promise<void> };

/** The running parts, as far as the stop needs them. */
export type RunningParts = {
  readonly stores: {
    readonly identity: Closing;
    readonly coordination: Closing;
    readonly content: Closing;
    readonly attachments: Closing;
    readonly objects: ClosingNow;
    readonly notificationWork: Closing;
    readonly switched: ClosingNow;
  };
  readonly access: {
    readonly consentWatch: ClosingNow;
    readonly analytics: Closing;
    readonly auth: Closing;
    readonly authPool: { end(): Promise<unknown> };
  };
  readonly realtime: Closing;
  readonly mailGate: Closing;
  readonly maintenance: Stopping;
  readonly usageWrites: UsageWrites;
  readonly reminders: Stopping;
};

export async function shutDown(running: RunningParts): Promise<void> {
  const {
    stores,
    access,
    realtime,
    mailGate,
    maintenance,
    usageWrites,
    reminders,
  } = running;
  await closeWithLastWrite(
    async () => {
      access.consentWatch.close();
      stores.switched.close();
      await Promise.all([
        maintenance.stop(),
        (async () => {
          await realtime.close();
          await reminders.stop();
          await stores.notificationWork.close();
        })(),
      ]);
      // The last analytics batch reads the choice of each account, so it
      // leaves before the identity store closes.
      await access.analytics.close();
      await access.auth.close();
      await access.authPool.end();
      await stores.attachments.close();
      stores.objects.close();
      await stores.content.close();
    },
    usageWrites,
    async () => {
      await mailGate.close();
      await stores.coordination.close();
      await stores.identity.close();
    },
  );
}
