import type { RoomSnapshot } from "@tetraboard/realtime-api";

const MIN_SHOW_MS = 300;

type Snapshot = Pick<RoomSnapshot, "status" | "version" | "pendingSeats" | "yourSeat">;

export function createSnapshotPacer<T extends Snapshot>(
  show: (snapshot: T, offset: number) => void,
) {
  let previous: T | undefined;
  let shownAt = 0;
  let pending: { snapshot: T; offset: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function display(snapshot: T, offset: number) {
    previous = snapshot;
    shownAt = performance.now();
    // offset は受信時に測った時計の差なので、表示を遅らせてもそのまま使う。
    show(snapshot, offset);
  }

  function reset() {
    clearTimeout(timer);
    pending = undefined;
    previous = undefined;
  }

  function flush() {
    clearTimeout(timer);
    const next = pending;
    pending = undefined;
    if (next) display(next.snapshot, next.offset);
  }

  function ownMove(snapshot: T) {
    const seat = snapshot.yourSeat;
    return (
      seat !== null &&
      previous?.pendingSeats.includes(seat) &&
      !snapshot.pendingSeats.includes(seat)
    );
  }

  function push(snapshot: T, offset: number) {
    const ownMoveBeforeFlush = ownMove(snapshot);
    flush();

    const remaining = shownAt + MIN_SHOW_MS - performance.now();
    if (
      previous?.status === "playing" &&
      previous.version !== snapshot.version &&
      !ownMoveBeforeFlush &&
      !ownMove(snapshot) &&
      remaining > 0
    ) {
      pending = { snapshot, offset };
      timer = setTimeout(flush, remaining);
    } else {
      display(snapshot, offset);
    }
  }

  return { push, reset };
}
