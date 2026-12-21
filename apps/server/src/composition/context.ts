import type { Logger } from '@tidynotebook/logging';
import type { AppOptions } from '../app-options.ts';
import type { ServerConfig } from '../config.ts';

/** What every area of the composition gets. */
export type CompositionContext = {
  readonly config: ServerConfig;
  readonly options: Partial<AppOptions>;
  /** The close of each part, added at the moment that the part opens. */
  readonly opened: (() => Promise<void>)[];
  /** The log of the instance. It drops a record until the instance exists. */
  readonly log: Logger;
};
