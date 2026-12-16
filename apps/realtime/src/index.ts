import { DurableObject } from "cloudflare:workers";
import type { GameRoomRpc } from "@tetraboard/realtime-api";

export class GameRoom extends DurableObject implements GameRoomRpc {
  async ping(): Promise<string> {
    return "pong";
  }
}

export default {
  fetch() {
    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler;
