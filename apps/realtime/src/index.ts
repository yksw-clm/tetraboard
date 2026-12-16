import { exports } from "cloudflare:workers";

export { GameRoom } from "./room/game-room.ts";

export default {
  fetch(request): Response | Promise<Response> {
    const match = /^\/ws\/rooms\/([^/]+)$/.exec(new URL(request.url).pathname);
    const segment = match?.[1];
    if (request.method !== "GET" || segment === undefined) {
      return new Response(null, { status: 404 });
    }

    let roomId: string;
    try {
      roomId = decodeURIComponent(segment);
    } catch {
      return new Response(null, { status: 404 });
    }
    return exports.GameRoom.getByName(roomId).fetch(request);
  },
} satisfies ExportedHandler;
