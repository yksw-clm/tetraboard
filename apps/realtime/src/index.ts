import { exports } from "cloudflare:workers";
import { guard } from "@tetraboard/error-log";
import { cleanupSessions } from "./session-cleanup.ts";
import { handleRequest } from "./ws-route.ts";

export { GameRoom } from "./room/game-room.ts";

export default {
  fetch(request, env): Promise<Response> {
    return guard("realtime.fetch", () =>
      handleRequest(request, { limiter: env.WS_RATE_LIMITER, rooms: exports.GameRoom }),
    );
  },
  scheduled(controller, env): Promise<void> {
    return guard("realtime.scheduled", async () => {
      const deleted = await cleanupSessions(env.DB, controller.scheduledTime);
      console.log(`sessions deleted: ${deleted}`);
    });
  },
} satisfies ExportedHandler<Env>;
