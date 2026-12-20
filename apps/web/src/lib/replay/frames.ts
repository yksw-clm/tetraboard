import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { ReplayRecord } from "./record";

type TimedEvent = { type: string; at: number };
export interface ReplayPosition {
  snapshot: RoomSnapshot;
  serverTime: number;
}

function timedEvent(event: unknown): TimedEvent {
  if (
    !event ||
    typeof event !== "object" ||
    !("type" in event) ||
    typeof event.type !== "string" ||
    !("at" in event) ||
    typeof event.at !== "number" ||
    !Number.isFinite(event.at)
  )
    throw new Error("出来事の形式が正しくありません");
  return { type: event.type, at: event.at };
}

export function replayPositions<T extends GameTypes>(
  def: GameDefinition<T>,
  isAutomaticEvent: (event: TimedEvent) => boolean,
  record: ReplayRecord,
): ReplayPosition[] | null {
  if (def.rulesVersion !== record.rulesVersion) return null;

  const { events, settings, seatCount, players, viewerSeat, gameId } = record;
  try {
    if (events.length === 0) return null;
    const timeline = events.map(timedEvent);
    if (timeline[0]?.type !== "started") return null;
    let state = def.initialState(settings, seatCount);
    const positions: ReplayPosition[] = [];
    for (const [index, event] of timeline.entries()) {
      state = def.apply(state, events[index]);
      const next = timeline[index + 1];
      if (index > 0 && next && isAutomaticEvent(next)) continue;
      const outcome = def.outcome(state);
      positions.push({
        serverTime: event.at,
        snapshot: {
          name: "",
          gameId,
          settings,
          hostId: "",
          seatCount,
          seats: players,
          status: outcome ? "finished" : "playing",
          leftSeats: [],
          yourSeat: viewerSeat,
          pendingSeats: def.pendingSeats(state),
          game: def.view(state, { kind: "spectator" }),
          version: String(positions.length),
          outcome,
        },
      });
    }
    return positions.at(-1)?.snapshot.outcome ? positions : null;
  } catch {
    return null;
  }
}
