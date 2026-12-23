import {
  currentTactics,
  tactics,
  type Tactic,
  type TacticId,
} from "@tetraboard/four-shogi/tactics-table";
import type { FourShogiView } from "@tetraboard/four-shogi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameNotice } from "#lib/room/game-view.ts";
import TacticNotice from "./TacticNotice.svelte";

export { TacticNotice };

export type TacticAnnouncement = Omit<GameNotice, "visual"> & { tactic: Tactic };

export function trackTacticNotices(publish: (announcement?: TacticAnnouncement) => void) {
  let previous: readonly TacticId[] | undefined;
  const announced = new Set<TacticId>();
  let used: Promise<Set<TacticId> | null> | undefined;
  let index = 0;
  let epoch: number | undefined;
  let moves: number | undefined;
  let ownSeat: number | null = null;

  function clear() {
    previous = undefined;
    index++;
    publish();
  }

  return {
    update(snapshot: RoomSnapshot, game: FourShogiView | null, ready: boolean, nextEpoch: number) {
      if (epoch !== nextEpoch || !ready) {
        clear();
        epoch = nextEpoch;
      }
      const seat = snapshot.yourSeat;
      if (snapshot.status !== "playing" || seat === null || !game || game.mode !== "singles") {
        clear();
        announced.clear();
        moves = undefined;
        ownSeat = null;
        return;
      }
      if (seat !== ownSeat || (moves !== undefined && game.moveNumber < moves)) {
        clear();
        announced.clear();
        ownSeat = seat;
      }
      if (!ready) return;
      moves = game.moveNumber;
      const current = currentTactics(game)[seat] ?? [];
      const before = previous;
      previous = current;
      if (!before) return;

      const formed = current.filter((id) => !before.includes(id) && !announced.has(id));
      for (const id of formed) announced.add(id);
      const tactic = tactics.find(({ id }) => formed.includes(id));
      if (!tactic) return;

      const counted =
        !!snapshot.rated ||
        !!snapshot.tournament ||
        snapshot.seats.every((occupant) => occupant?.kind === "human");
      const key = ++index;
      function show(history: Set<TacticId> | null, selected: Tactic) {
        const first = history !== null && !history.has(selected.id);
        for (const id of formed) history?.add(id);
        if (key !== index) return;
        publish({
          key: String(key),
          tactic: selected,
          text: selected.name,
          label: first ? "はじめての戦法 図鑑に載りました" : "戦法を組みました",
          emphasis: first,
          durationMs: first ? 3000 : 2000,
        });
      }
      if (counted) {
        used ??= fetchUsedTactics();
        void used.then((history) => show(history, tactic));
      } else show(null, tactic);
    },
    clear,
  };
}

async function fetchUsedTactics(): Promise<Set<TacticId> | null> {
  try {
    const response = await fetch("/api/account/tactics");
    if (!response.ok) return null;
    const { used } = (await response.json()) as { used?: unknown };
    if (!Array.isArray(used) || !used.every((id) => tactics.some((tactic) => tactic.id === id)))
      return null;
    return new Set<TacticId>(used);
  } catch {
    return null;
  }
}
