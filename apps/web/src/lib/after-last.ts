/** Runs the last call when no other call follows it for some time. */
export function afterLast(waitMs: number): (run: () => void) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (run) => {
    clearTimeout(timer);
    timer = setTimeout(run, waitMs);
  };
}
