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
  return createAnalyticsRecorder({
    policy: config.policy,
    idKey: config.idKey,
    sink,
    allowed: dependencies.allowed,
    logger: dependencies.logger,
    ...(dependencies.switchedOff === undefined
      ? {}
      : { switchedOff: dependencies.switchedOff }),
    appVersion: dependencies.appVersion ?? null,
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
