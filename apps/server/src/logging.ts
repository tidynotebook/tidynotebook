/** Pino sink adapter for the shared structured logger. */
import type { FastifyBaseLogger } from 'fastify';
import {
  createLogger,
  type Logger,
  type LogRecord,
  type LogSink,
} from '@tidynotebook/logging';
import { currentLogContext } from './log-context.ts';

/** Reads the fixed level from one complete shared record. */
function recordLevel(record: LogRecord): 'debug' | 'info' | 'warn' | 'error' {
  const level = record['level'];
  if (level === 'debug' || level === 'info' || level === 'warn') return level;
  return 'error';
}

const recordObservers = new Set<(record: LogRecord) => void>();

/**
 * Adds one reader of every complete record, and returns its removal.
 *
 * The telemetry export reads the same catalogued records that the log holds,
 * so it can carry no field that the log does not (record 0020). A reader
 * sees each record before the Pino level filter, so a metric that counts a
 * debug event still counts at the `info` level.
 */
export function observeRecords(
  observer: (record: LogRecord) => void,
): () => void {
  recordObservers.add(observer);
  return () => {
    recordObservers.delete(observer);
  };
}

/** Builds the only sink that writes application records through Pino. */
export function createServerLogger(transport: FastifyBaseLogger): Logger {
  const sink: LogSink = {
    write(record): void {
      for (const observer of recordObservers) {
        try {
          observer(record);
        } catch {
          // A fault of the export must never stop the log or the request.
        }
      }
      const payload = Object.fromEntries(
        Object.entries(record).filter(([name]) => name !== 'level'),
      );
      const level = recordLevel(record);
      if (level === 'error') transport.error(payload);
      else if (level === 'warn') transport.warn(payload);
      else if (level === 'info') transport.info(payload);
      else transport.debug(payload);
    },
  };
  return createLogger(sink, { ambient: currentLogContext });
}

/** A content-free name for an unknown failure. */
export function errorName(error: unknown): string {
  return error instanceof Error && error.name !== ''
    ? error.name
    : 'UnknownError';
}
