import { expect, test } from "vitest";
import { tournamentStatus } from "../src/index.ts";

const times = { startsAt: 10, endsAt: 20, cancelledAt: null, finalizedAt: null };

test.each([
  [9, "upcoming"],
  [10, "running"],
  [19, "running"],
  [20, "closing"],
  [21, "closing"],
])("今が %d の状態は %s", (now, status) => {
  expect(tournamentStatus(times, now)).toBe(status);
});

test.each([9, 10, 20])("今が %d でも中止、確定、時刻の順で決まる", (now) => {
  expect(tournamentStatus({ ...times, finalizedAt: 0 }, now)).toBe("finished");
  expect(tournamentStatus({ ...times, cancelledAt: 0 }, now)).toBe("cancelled");
  expect(tournamentStatus({ ...times, cancelledAt: 0, finalizedAt: 0 }, now)).toBe("cancelled");
});
