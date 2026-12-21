import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { SoundName } from "./assets";

export function readMoveCount(game: unknown): number | undefined {
  if (game === null || typeof game !== "object") return;
  if ("moveCount" in game && typeof game.moveCount === "number") return game.moveCount;
  if ("moveNumber" in game && typeof game.moveNumber === "number") return game.moveNumber;
}

export function roomSounds(
  previous: RoomSnapshot | undefined,
  current: RoomSnapshot,
  ready: boolean,
  count: (game: unknown) => number | undefined,
): SoundName[] {
  if (!previous || !ready) return [];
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

  const before = count(previous.game);
  const after = count(current.game);
  const changed = before !== undefined && after !== undefined;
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
