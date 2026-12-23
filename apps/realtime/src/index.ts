import { exports } from "cloudflare:workers";
import { guard, logError } from "@tetraboard/error-log";
import { cleanupGuests } from "./guest-cleanup.ts";
import { cleanupSessions } from "./session-cleanup.ts";
import { handleRequest } from "./ws-route.ts";

export { MatchQueue } from "./rated/match-queue.ts";
export { GameRoom } from "./room/game-room.ts";
export { StartSwitch } from "./start-switch.ts";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return guard("realtime.fetch", () =>
      handleRequest(request, {
        limiter: env.WS_RATE_LIMITER,
        rooms: exports.GameRoom,
        queues: exports.MatchQueue,
        startSwitch: {
          key: env.START_SWITCH_KEY,
          limiter: env.START_SWITCH_RATE_LIMITER,
          switches: exports.StartSwitch,
        },
      }),
    );
  },
  scheduled(controller, env): Promise<void> {
    return guard("realtime.scheduled", async () => {
      const now = controller.scheduledTime;
      // ゲストの片付けが失敗しても、セッションの片付けは流す（ADR 0157 決定 2）。
      let guestError: { error: unknown } | null = null;
      try {
        const guests = await cleanupGuests(env.DB, now);
        console.log(guests === null ? "guest cleanup: off" : `guest accounts deleted: ${guests}`);
      } catch (error) {
        guestError = { error };
      }
      try {
        const deleted = await cleanupSessions(env.DB, now);
        console.log(`sessions deleted: ${deleted}`);
      } catch (error) {
        // あとの誤りだけが guard に渡るので、先のゲストの片付けの誤りもここで残す。
        if (guestError !== null) {
          logError("guest_cleanup_failed", { entry: "cleanupGuests" }, guestError.error);
        }
        throw error;
      }
      if (guestError !== null) throw guestError.error;
    });
  },
} satisfies ExportedHandler<Env>;
