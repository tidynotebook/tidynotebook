/**
 * When the open editor asks for a version.
 *
 * A version follows a pause in typing. Typing with no pause asks for one from
 * time to time, so a lost device or a closed laptop costs the server only the
 * last seconds.
 */

/**
 * A version is created automatically this long after typing stops.
 *
 * The delay coalesces a burst of edits into one version, so a pause, not each
 * keystroke, marks a restore point. A blur, a hidden tab, and leaving the note
 * flush a version at once, and the store drops a version whose content already
 * matches the head, so an extra flush costs nothing.
 */
const versionPauseMs = 2500;

/**
 * The longest time a change waits for its version while the typing goes on. It
 * is several pauses long, so a person who pauses gets no more versions, and
 * the history of one who does not has six for each minute at most.
 */
const versionMaxWaitMs = 10_000;

/**
 * What asks for a version. During typing the first heading can be half
 * written, so that version leaves the name of the note alone.
 */
export type VersionMoment = 'pause' | 'typing';

export type VersionSchedule = {
  /** States a change of the person. */
  readonly touch: () => void;
  /** States that a version takes the changes so far, during typing or not. */
  readonly taken: () => void;
  /** Drops the version that waits for a pause. */
  readonly cancelPause: () => void;
  /** Drops each version that waits. */
  readonly cancel: () => void;
};

/** Builds the schedule of one open editor. */
export function createVersionSchedule<Token>({
  defer,
  cancel,
  create,
}: {
  readonly defer: (run: () => void, delayMs: number) => Token;
  readonly cancel: (token: Token) => void;
  readonly create: (moment: VersionMoment) => void;
}): VersionSchedule {
  let pause: Token | null = null;
  let longest: Token | null = null;

  const taken = (): void => {
    if (longest !== null) cancel(longest);
    longest = null;
  };

  const cancelPause = (): void => {
    if (pause !== null) cancel(pause);
    pause = null;
  };

  return {
    touch: () => {
      cancelPause();
      pause = defer(() => {
        pause = null;
        create('pause');
      }, versionPauseMs);
      longest ??= defer(() => {
        longest = null;
        create('typing');
      }, versionMaxWaitMs);
    },
    taken,
    cancelPause,
    cancel: () => {
      cancelPause();
      taken();
    },
  };
}
