import { resolvePlayingSeats } from "@tetraboard/playing-seats";
import { clientAddress } from "@tetraboard/client-address";
import { parseRoomName } from "@tetraboard/realtime-api";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { defaultRoomName, isBlankRoomName } from "#lib/lobby/room-name.ts";
import type { GameRoomRpc, RoomError, RoomSnapshot } from "@tetraboard/realtime-api";
import type {
  ApiError,
  CreateRoomResponse,
  JoinRoomResponse,
  LeaveRoomResponse,
  TicketResponse,
} from "../../room-api";
import type { Session } from "../account/session";
import { readBody } from "../read-body";
import { isRoomId } from "./room-id";

interface RoomDeps {
  rooms: {
    getByName(
      name: string,
    ): Pick<GameRoomRpc, "create" | "join" | "leave" | "issueTicket" | "snapshot" | "addCpu">;
  };
}

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface CreateDeps extends RoomDeps {
  db: Pick<D1Database, "prepare">;
  rooms: {
    getByName(
      name: string,
    ): ReturnType<RoomDeps["rooms"]["getByName"]> & Pick<GameRoomRpc, "isPlaying">;
  };
  createLimiter: RateLimiter;
  newRoomId(): string;
  accountName(session: Session): Promise<string>;
}

interface AccessDeps extends RoomDeps {
  accessLimiter: RateLimiter;
}

function roomAccessKey(request: Request): string {
  return `room-access:${clientAddress(request) ?? "unknown"}`;
}

const NO_STORE = { "Cache-Control": "no-store" };

function json(
  body: ApiError | CreateRoomResponse | JoinRoomResponse | LeaveRoomResponse | TicketResponse,
  status: number,
): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function limited(): Response {
  return new Response(null, {
    status: 429,
    // cloudflare.config.ts の period に合わせる。
    headers: { ...NO_STORE, "Retry-After": "60" },
  });
}

function roomError(error: RoomError): Response {
  switch (error.code) {
    case "playing_elsewhere":
      return json({ error: { code: error.code }, roomId: error.roomId }, 409);
    case "account_suspended":
      return json({ error }, 403);
    case "room_not_found":
      return json({ error }, 404);
    case "unknown_game":
    case "invalid_settings":
    case "invalid_room_name":
    case "invalid_seat_count":
    case "invalid_seat":
    case "invalid_cpu_level":
      return json({ error }, 400);
    default:
      return json({ error }, 409);
  }
}

/**
 * 形と席の重なりだけを見る。席の数と範囲、CPU の強さは realtime の addCpu が断る（ADR 0014）。
 * 断られたところで止めるので、addCpu を呼ぶのは多くても「席の数 + 1」回。
 */
function parseCpus(input: unknown) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) return null;

  const cpus: { seat: number; level: unknown }[] = [];
  const seats = new Set<number>();
  for (const cpu of input as unknown[]) {
    if (
      cpu === null ||
      typeof cpu !== "object" ||
      !("seat" in cpu) ||
      typeof cpu.seat !== "number" ||
      !Number.isInteger(cpu.seat) ||
      !("level" in cpu) ||
      seats.has(cpu.seat)
    ) {
      return null;
    }
    seats.add(cpu.seat);
    cpus.push({ seat: cpu.seat, level: cpu.level });
  }
  return cpus;
}

export async function createRoomResponse(
  request: Request,
  session: Session | null,
  { db, rooms, createLimiter, newRoomId, accountName }: CreateDeps,
): Promise<Response> {
  if (session?.suspension) return json({ error: { code: "account_suspended" } }, 403);
  const body = await readBody(request, false);
  if (
    body === null ||
    typeof body.gameId !== "string" ||
    (body.seatCount !== undefined && typeof body.seatCount !== "number") ||
    (body.seat !== undefined && typeof body.seat !== "number")
  ) {
    return json({ error: { code: "invalid_request" } }, 400);
  }
  const cpus = parseCpus(body.cpus);
  if (cpus === null) return json({ error: { code: "invalid_request" } }, 400);
  if (session === null) return json({ error: { code: "unauthenticated" } }, 401);
  const blank = isBlankRoomName(body.name);
  const parsedName = blank ? null : parseRoomName(body.name);
  if (!blank && parsedName === null) return roomError({ code: "invalid_room_name" });
  const { success } = await createLimiter.limit({
    key: `room-create:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) return limited();

  const playing = await resolvePlayingSeats(db, [session.accountId], {
    now: Date.now(),
    askRoom: (roomId, playerId) => rooms.getByName(roomId).isPlaying({ playerId }),
  });
  const seatInPlay = playing.get(session.accountId);
  if (seatInPlay) return roomError({ code: "playing_elsewhere", roomId: seatInPlay.roomId });

  const { gameId, settings, seatCount, seat } = body;
  const game = lobbyGame(gameId);
  const name =
    parsedName ?? (game ? defaultRoomName(await accountName(session), game.name) : "ルーム");
  for (let attempt = 0; attempt < 3; attempt++) {
    const roomId = newRoomId();
    const room = rooms.getByName(roomId);
    const created = await room.create({
      roomId,
      name,
      gameId,
      settings,
      seatCount,
      hostId: session.accountId,
    });
    if (!created.ok) {
      if (created.error.code === "room_exists") continue;
      return roomError(created.error);
    }
    const joined = await room.join({ playerId: session.accountId, seat });
    if (!joined.ok) return roomError(joined.error);
    let snapshot = joined.value;
    for (const cpu of cpus) {
      const added = await room.addCpu({ playerId: session.accountId, ...cpu });
      if (!added.ok) return roomError(added.error);
      snapshot = added.value;
    }
    return json({ roomId, snapshot }, 201);
  }
  return json({ error: { code: "room_id_unavailable" } }, 503);
}

export async function joinRoomResponse(
  request: Request,
  roomId: string,
  session: Session | null,
  { rooms, accessLimiter }: AccessDeps,
): Promise<Response> {
  if (session?.suspension) return json({ error: { code: "account_suspended" } }, 403);
  if (!isRoomId(roomId)) return roomError({ code: "room_not_found" });
  const body = await readBody(request, true);
  if (body === null || (body.seat !== undefined && typeof body.seat !== "number")) {
    return json({ error: { code: "invalid_request" } }, 400);
  }
  if (session === null) return json({ error: { code: "unauthenticated" } }, 401);
  const { success } = await accessLimiter.limit({
    key: roomAccessKey(request),
  });
  if (!success) return limited();

  const joined = await rooms
    .getByName(roomId)
    .join({ playerId: session.accountId, seat: body.seat });
  return joined.ok ? json({ snapshot: joined.value }, 200) : roomError(joined.error);
}

export async function leaveRoomResponse(
  request: Request,
  roomId: string,
  session: Session | null,
  { rooms, accessLimiter }: AccessDeps,
): Promise<Response> {
  if (!isRoomId(roomId)) return roomError({ code: "room_not_found" });
  if ((await readBody(request, true)) === null) {
    return json({ error: { code: "invalid_request" } }, 400);
  }
  if (session === null) return json({ error: { code: "unauthenticated" } }, 401);
  const { success } = await accessLimiter.limit({ key: roomAccessKey(request) });
  if (!success) return limited();

  const left = await rooms.getByName(roomId).leave({ playerId: session.accountId });
  return left.ok ? json({ snapshot: left.value }, 200) : roomError(left.error);
}

export async function ticketResponse(
  request: Request,
  roomId: string,
  session: Session | null,
  { rooms, accessLimiter }: AccessDeps,
): Promise<Response> {
  if (!isRoomId(roomId)) return roomError({ code: "room_not_found" });
  const { success } = await accessLimiter.limit({
    key: roomAccessKey(request),
  });
  if (!success) return limited();

  const issued = await rooms
    .getByName(roomId)
    .issueTicket(
      session && !session.suspension
        ? { playerId: session.accountId, session: session.tokenHash }
        : { playerId: null },
    );
  if (!issued.ok) return roomError(issued.error);
  return json(session?.suspension ? { ...issued.value, spectator: true } : issued.value, 201);
}

/**
 * 見つからないと確かめられたら "not_found"、確かめられなければ null を返す。
 * 読み込み用の形（ADR 0026 の決定 6）。入室券の上限（ROOM_ACCESS_RATE_LIMITER）を使わず、
 * 別の上限（ROOM_SHAPE_RATE_LIMITER）で数える。同じ上限で数えると 1 回の表示で 2 回数え、
 * 接続の上限より先に券の上限で断られる（ADR 0010 の決定 4）。
 */
export async function roomShape(
  request: Request,
  roomId: string,
  { rooms, shapeLimiter }: RoomDeps & { shapeLimiter: RateLimiter },
): Promise<Pick<RoomSnapshot, "gameId" | "seatCount" | "seats"> | "not_found" | null> {
  if (!isRoomId(roomId)) return "not_found";
  try {
    const { success } = await shapeLimiter.limit({
      key: `room-shape:${clientAddress(request) ?? "unknown"}`,
    });
    if (!success) return null;
    const snapshot = await rooms.getByName(roomId).snapshot({ playerId: null });
    if (!snapshot.ok) return snapshot.error.code === "room_not_found" ? "not_found" : null;
    const { gameId, seatCount, seats } = snapshot.value;
    return { gameId, seatCount, seats };
  } catch {
    return null;
  }
}
