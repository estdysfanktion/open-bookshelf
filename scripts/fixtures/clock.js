import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers/promises";

let day = 1_800_000_000_000;

/** A clock that jumps to the end of the next wait as soon as nothing else is running. Mock replies can wait too. */
export function fakeClock(t) {
  // The pacers remember their last request between tests, so every test starts a day later
  day += 86_400_000;
  const clock = { now: day };
  const waits = [];
  const next = () => {
    const [wait] = waits.sort((a, b) => a.end - b.end);
    clock.now = Math.max(clock.now, wait.end);
    waits.shift();
    wait.resolve();
    if (waits.length) setImmediate(next);
  };
  const sleep = t.mock.method(
    timers,
    "setTimeout",
    ms =>
      new Promise(resolve => {
        if (waits.push({ end: clock.now + ms, resolve }) === 1) setImmediate(next);
      }),
  );
  syncBuiltinESMExports();
  t.mock.method(Date, "now", () => clock.now);
  t.mock.method(performance, "now", () => clock.now);
  t.after(() => {
    sleep.mock.restore();
    syncBuiltinESMExports();
  });
  return clock;
}
