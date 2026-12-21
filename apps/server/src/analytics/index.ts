/** Builds the analytics recorder that the configuration names. */
import type { Logger } from '@tidynotebook/logging';
import type { AnalyticsConfig } from './config.ts';
import {
  analyticsOffRecorder,
  createAnalyticsRecorder,
  type Analytics,
  type ConsentRead,
} from './recorder.ts';
import { logSink, postHogSink, type JsonPost } from './sinks.ts';

export type AnalyticsDependencies = {
  readonly allowed: ConsentRead;
  readonly logger: Logger;
  /** Whether the operator switched analytics off while the server runs. */
  readonly switchedOff?: () => boolean;
  readonly post?: JsonPost;
  /** The build commit of the server. Each event names it as `app_version`. */
  readonly appVersion?: string | null;
};

export function createAnalytics(
  config: AnalyticsConfig,
  dependencies: AnalyticsDependencies,
): Analytics {
  if (config.sink === 'off') return analyticsOffRecorder;
  const sink =
    config.sink === 'log'
      ? logSink(dependencies.logger)
      : postHogSink({
          projectKey: config.projectKey,
          ...(config.environment === undefined
            ? {}
            : { environment: config.environment }),
          ...(dependencies.post === undefined
            ? {}
            : { post: dependencies.post }),
        });
  const switchedOff = dependencies.switchedOff ?? (() => false);
  const recorder = createAnalyticsRecorder({
    policy: config.policy,
    idKey: config.idKey,
    sink,
    // The recorder drops each event of an account that this read leaves out,
    // so a switch also drops the events that wait.
    allowed: async (accountIds, read) =>
      switchedOff() ? new Map() : dependencies.allowed(accountIds, read),
    logger: dependencies.logger,
    appVersion: dependencies.appVersion ?? null,
  });
  const current = (): Analytics =>
    switchedOff() ? analyticsOffRecorder : recorder;
  return {
    get policy() {
      return current().policy;
    },
    capture: (context, name, properties) => {
      current().capture(context, name, properties);
    },
    record: (...event) => {
      current().record(...event);
    },
    ingest: (...event) => current().ingest(...event),
    recordBilling: (...event) => current().recordBilling(...event),
    markActive: (...active) => {
      current().markActive(...active);
    },
    flush: () => recorder.flush(),
    close: (deadlineMs) => recorder.close(deadlineMs),
  };
}

/**
 * A logger that forwards to one that exists later. The server logger needs
 * the application instance, and the recorder is built before it.
 */
export function laterLogger(holder: { logger?: Logger }): Logger {
  const forward: Logger = {
    bind: () => forward,
    emit: (event, fields) => {
      holder.logger?.emit(event, fields);
    },
  };
  return forward;
}
