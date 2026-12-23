import { invalidateAll } from "$app/navigation";
import { createGuestSession } from "#lib/guest-session.ts";
import { noPushGames, type PushGameId } from "./games.ts";
import { pushSupport } from "./support.ts";

export function pushDevice(publicKey: () => string | null | undefined, hasSession: () => boolean) {
  let support = $state<ReturnType<typeof pushSupport>>();
  let permission = $state<NotificationPermission>("default");
  let games = $state(noPushGames);
  let ready = $state(false);
  let saving = $state(false);
  let failed = $state(false);
  let readFailed = false;

  function start() {
    refreshSupport();
    const key = publicKey();
    if (support !== "ok" || !key) return;
    let active = true;
    async function read(applicationKey: string) {
      try {
        const client = await import("./client.ts");
        const current = await client.readGames(applicationKey);
        if (active) {
          games = current ?? noPushGames;
          ready = true;
        }
      } catch {
        if (active) {
          readFailed = true;
          failed = true;
          ready = true;
        }
      }
    }
    const idle = typeof window.requestIdleCallback === "function";
    const handle = idle
      ? window.requestIdleCallback(() => void read(key), { timeout: 3000 })
      : window.setTimeout(() => void read(key), 0);
    return () => {
      active = false;
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }

  function refreshSupport() {
    support = pushSupport();
    if (support === "ok" || support === "denied") permission = Notification.permission;
  }

  async function choose(game: PushGameId, enabled: boolean) {
    const key = publicKey();
    if (!key) return;
    const requested =
      enabled && Notification.permission !== "granted"
        ? Notification.requestPermission()
        : undefined;
    saving = true;
    failed = false;
    try {
      if (requested) {
        permission = await requested;
        if (permission === "denied") support = "denied";
        if (permission !== "granted") return;
      }
      const needsGuest = enabled && !hasSession();
      if (needsGuest && !(await createGuestSession()).ok) {
        failed = true;
        return;
      }
      const client = await import("./client.ts");
      if (readFailed) {
        games = (await client.readGames(key)) ?? noPushGames;
        readFailed = false;
      }
      games = (await client.setGames(key, { ...games, [game]: enabled })) ?? noPushGames;
      if (needsGuest) await invalidateAll();
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }

  return {
    get support() {
      return support;
    },
    get permission() {
      return permission;
    },
    get games() {
      return games;
    },
    get ready() {
      return ready;
    },
    get saving() {
      return saving;
    },
    get failed() {
      return failed;
    },
    start,
    refreshSupport,
    choose,
  };
}
