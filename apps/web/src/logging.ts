/** Browser console sink adapter for the shared structured logger. */
import type {
  LogEventFields,
  LogEventName,
  Logger,
  LogRecord,
  LogSink,
} from '@tidynotebook/logging';

const browserSink: LogSink = {
  write(record: LogRecord): void {
    if (import.meta.env.PROD !== true) return;
    const level = record['level'];
    if (level === 'error') console.error(record);
    else if (level === 'warn') console.warn(record);
  },
};

// The logger and its context schema load on the first record, so they stay
// out of the first screen. A record only reports a failure that already
// happened, so it can wait for that load.
let loading: Promise<Logger> | null = null;

/** The one logger used by browser application code. */
export const webLogger: Pick<Logger, 'emit'> = {
  emit<Event extends LogEventName>(
    event: Event,
    fields: LogEventFields[Event],
  ): void {
    loading ??= import('@tidynotebook/logging').then(({ createLogger }) =>
      createLogger(browserSink),
    );
    loading.then(
      (logger) => logger.emit(event, fields),
      () => {
        loading = null;
      },
    );
  },
};
