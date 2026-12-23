import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { countArrivals, noticeText, roomNotice, type SeatPlayers } from "./arrivals.ts";

export function watchRoomNotice() {
  let hidden: { tag: string; baseline: SeatPlayers; status: string; title?: string } | undefined;
  let queue = Promise.resolve();

  function reset() {
    const previous = hidden;
    hidden = undefined;
    if (!previous?.title) return;
    queue = queue
      .then(async () => {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const notifications = await registration?.getNotifications({ tag: previous.tag });
        for (const notification of notifications ?? []) notification.close();
      })
      .catch(() => {});
  }

  function update(
    eligible: boolean,
    roomId: string,
    snapshot: RoomSnapshot | undefined,
    gameName: string,
  ) {
    if (
      !eligible ||
      !snapshot ||
      document.visibilityState !== "hidden" ||
      globalThis.Notification?.permission !== "granted"
    ) {
      reset();
      return;
    }
    const tag = `room-${roomId}`;
    if (hidden && hidden.tag !== tag) reset();
    if (hidden && hidden.status !== "waiting") return;
    const current = snapshot.seats.map((seat) => (seat?.kind === "human" ? seat.playerId : null));
    if (!hidden) {
      if (snapshot.status === "waiting")
        hidden = { tag, baseline: current, status: snapshot.status };
      return;
    }
    const session = hidden;
    const notice = roomNotice({
      arrivals: countArrivals(session.baseline, current),
      filled: snapshot.seats.filter((seat) => seat !== null).length,
      seats: snapshot.seatCount,
      status: snapshot.status,
      startedWhileHidden: session.status === "waiting" && snapshot.status === "playing",
    });
    session.status = snapshot.status;
    if (!notice) return;
    const { title, body } = noticeText(notice, { gameName, roomName: snapshot.name });
    if (session.title === title) return;
    session.title = title;
    const url = location.pathname;
    queue = queue
      .then(async () => {
        const registration = await navigator.serviceWorker.getRegistration("/");
        if (hidden !== session || document.visibilityState !== "hidden") return;
        const options = { body, tag, renotify: true, icon: "/apple-touch-icon.png", data: { url } };
        await registration?.showNotification(title, options);
      })
      .catch(() => {});
  }

  return { reset, update };
}
