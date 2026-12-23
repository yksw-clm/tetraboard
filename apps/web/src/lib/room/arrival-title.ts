import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { overrideTabTitle } from "#lib/shell/tab-title.ts";
import { arrivalTitle, countArrivals, seatPlayers, type SeatPlayers } from "./arrivals.ts";

export function watchArrivalTitle() {
  let hidden: { roomId: string; baseline: SeatPlayers; status: RoomSnapshot["status"] } | undefined;
  let title: ReturnType<typeof overrideTabTitle> | undefined;

  function reset() {
    title?.clear();
    title = undefined;
    hidden = undefined;
  }

  function update(eligible: boolean, roomId: string, snapshot: RoomSnapshot | undefined) {
    if (!eligible || !snapshot || document.visibilityState !== "hidden") {
      reset();
      return;
    }
    if (hidden && hidden.roomId !== roomId) reset();
    if (!hidden) {
      if (snapshot.status === "waiting")
        hidden = { roomId, baseline: seatPlayers(snapshot), status: snapshot.status };
      return;
    }
    if (hidden.status !== "waiting") return;

    const count = countArrivals(hidden.baseline, seatPlayers(snapshot));
    hidden.status = snapshot.status;
    if (count === 0) {
      title?.clear();
      title = undefined;
      return;
    }
    const render = () => arrivalTitle(count);
    if (title) title.update(render);
    else title = overrideTabTitle(render);
  }

  return { update, reset };
}
