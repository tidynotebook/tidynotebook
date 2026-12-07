/** Builds the analytics recorder that the configuration names. */
import type { Logger } from '@notesapp/logging';
import type { AnalyticsConfig } from './config.ts';
import {
  analyticsOffRecorder,
  createAnalyticsRecorder,
  type Analytics,
} from './recorder.ts';
import { logSink, postHogSink, type JsonPost } from './sinks.ts';

export type AnalyticsDependencies = {
  readonly allowed: (accountId: string) => Promise<boolean>;
  readonly logger: Logger;
  readonly post?: JsonPost;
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
          host: config.host,
          projectKey: config.projectKey,
          ...(dependencies.post === undefined
            ? {}
            : { post: dependencies.post }),
        });
  return createAnalyticsRecorder({
    policy: config.policy,
    idKey: config.idKey,
    sink,
    allowed: dependencies.allowed,
    logger: dependencies.logger,
  });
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
