import { exports } from "cloudflare:workers";
import { guard } from "@tetraboard/error-log";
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
      const deleted = await cleanupSessions(env.DB, controller.scheduledTime);
      console.log(`sessions deleted: ${deleted}`);
    });
  },
} satisfies ExportedHandler<Env>;
