import { exports } from "cloudflare:workers";
import { handleRequest } from "./ws-route.ts";

export { GameRoom } from "./room/game-room.ts";

export default {
  fetch(request, env): Promise<Response> {
    return handleRequest(request, { limiter: env.WS_RATE_LIMITER, rooms: exports.GameRoom });
  },
} satisfies ExportedHandler<Env>;
