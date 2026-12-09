import type { TestContext } from 'node:test';

type TimerApi = 'setTimeout' | 'setInterval';

const clearFunctions = {
  setTimeout: 'clearTimeout',
  setInterval: 'clearInterval',
} as const;

/**
 * Mocks timer functions for one test, as `t.mock.timers.enable` does.
 *
 * The mocked clear functions ignore a timer that was set before the mock. A
 * database pool that hands out an idle client during the test then cannot
 * stop the idle timer of that client, and the timer later closes the
 * connection while another test uses it. Here a real timer still goes to the
 * real clear function.
 */
export function mockTimers(t: TestContext, apis: readonly TimerApi[]): void {
  const probe = setTimeout(() => undefined, 0);
  clearTimeout(probe);
  const RealTimer = probe.constructor;
  const realClears = apis.map((api) => {
    const name = clearFunctions[api];
    return { name, realClear: globalThis[name] };
  });
  t.mock.timers.enable({ apis: [...apis] });
  for (const { name, realClear } of realClears) {
    const mockedClear = globalThis[name];
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: (timer?: Parameters<typeof clearTimeout>[0]) => {
        if (timer instanceof RealTimer) realClear(timer);
        else mockedClear(timer);
      },
    });
  }
}
