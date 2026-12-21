import { exports } from "cloudflare:workers";
import { cleanupSessions } from "./session-cleanup.ts";
import { handleRequest } from "./ws-route.ts";

export { GameRoom } from "./room/game-room.ts";

export default {
  fetch(request, env): Promise<Response> {
    return handleRequest(request, { limiter: env.WS_RATE_LIMITER, rooms: exports.GameRoom });
  },
  async scheduled(controller, env): Promise<void> {
    const deleted = await cleanupSessions(env.DB, controller.scheduledTime);
    console.log(`sessions deleted: ${deleted}`);
  },
} satisfies ExportedHandler<Env>;
