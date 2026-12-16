export { GameRoom } from "./room/game-room.ts";

export default {
  fetch() {
    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler;
