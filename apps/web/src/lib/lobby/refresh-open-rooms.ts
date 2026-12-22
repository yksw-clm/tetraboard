import { invalidate } from "$app/navigation";
import { startLobbyLoad } from "./lobby-loads";
import { openRoomsDependency } from "./open-rooms";

const refresh = () => {
  startLobbyLoad();
  void invalidate(openRoomsDependency).catch(() => {});
};

export function refreshOpenRooms(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  function sync(refreshNow: boolean) {
    clearInterval(timer);
    if (document.visibilityState !== "visible") return;
    if (refreshNow) refresh();
    timer = setInterval(refresh, 15_000);
  }
  const onVisibility = () => sync(true);
  document.addEventListener("visibilitychange", onVisibility);
  sync(false);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
