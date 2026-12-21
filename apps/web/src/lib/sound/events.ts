import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { SoundName } from "./assets";

/** 音を決めるのに使う、ある時点の状態と、そのゲームの view から読んだ手数（`GameView.moves`）。 */
export type SoundFrame = { readonly snapshot: RoomSnapshot; readonly moves: number | null };

export function roomSounds(
  previousFrame: SoundFrame | undefined,
  currentFrame: SoundFrame,
  ready: boolean,
): SoundName[] {
  if (!previousFrame || !ready) return [];
  const previous = previousFrame.snapshot;
  const current = currentFrame.snapshot;
  const sounds: SoundName[] = [];
  if (
    current.seats.some((seat, index) => {
      const before = previous.seats[index];
      return (
        seat?.kind === "human" && (before?.kind !== "human" || before.playerId !== seat.playerId)
      );
    })
  )
    sounds.push("join");
  if (
    current.status === "waiting" &&
    current.seats.some(
      (seat, index) => seat?.kind === "cpu" && previous.seats[index]?.kind !== "cpu",
    )
  )
    sounds.push("cpu");

  const before = previousFrame.moves;
  const after = currentFrame.moves;
  const changed = before !== null && after !== null;
  if (
    current.status === "playing" &&
    (previous.status !== "playing" || (changed && after < before))
  )
    sounds.push("start");
  if (previous.status === "playing" && current.status !== "waiting") {
    if (changed && after > before) sounds.push("move");
    if (current.status === "finished") sounds.push("end");
  }
  return sounds;
}
