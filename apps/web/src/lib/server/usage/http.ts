// 画面から送る利用状況の出来事（訪問、練習対局）を受ける。定義は docs/measurement.md にある。
// どの場合も 204 を返し、画面の動きを変えない。パス、User-Agent、IP は出来事に書かない。
import { clientAddress } from "@tetraboard/client-address";
import {
  usageGame,
  writeUsage,
  type Device,
  type UsageDataset,
  type UsageEvent,
  type UsageGameId,
  type VisitScreen,
} from "@tetraboard/usage-events";
import { lobbyGame, type LobbyGame } from "#lib/lobby/catalog.ts";
import { readCookie, setCookie } from "../account/cookie";
import { readBodyBytes } from "../read-body";

const MAX_BODY_BYTES = 512;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** その日の印の Cookie。中身は日本時間の日付だけで、日本時間の翌 0 時に切れる。 */
export const SEEN_COOKIE = "seen";

interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface UsageDeps {
  usage: UsageDataset | undefined;
  /** 練習対局の上限。 */
  limiter: Limiter;
  /** 訪問の上限。ページを開くたびに送るので、練習対局より低くする（ADR 0113 の決定 2）。 */
  visitLimiter: Limiter;
  now: number;
}

const noContent = (headers?: Headers) =>
  new Response(null, { status: 204, headers: headers ?? { "Cache-Control": "no-store" } });

/** ブラウザらしい User-Agent だけを数える（旧版と同じ判定）。 */
export function isBrowser(userAgent: string | null): boolean {
  return (
    userAgent !== null &&
    userAgent.includes("Mozilla/") &&
    !/bot|crawler|spider|headless/i.test(userAgent)
  );
}

export function deviceOf(userAgent: string): Device {
  if (/iPad|Tablet|Kindle|Silk/.test(userAgent)) return "tablet";
  if (/Android/.test(userAgent) && !/Mobile/.test(userAgent)) return "tablet";
  if (/Mobile|iPhone|iPod|Windows Phone/.test(userAgent)) return "smartphone";
  return "pc";
}

/** パスから画面の種類とゲームを決める。数えない画面（管理画面など）は null。 */
export function screenOf(path: string): { screen: VisitScreen; gameId: UsageGameId | "" } | null {
  const parts = path.split("/").filter(Boolean);
  const [first, second, third] = parts;
  if (first === "admin" || first === "dev" || first === "api") return null;
  if (first === undefined) return { screen: "lobby", gameId: "" };
  if (first === "games" && second !== undefined) {
    const game = lobbyGame(second);
    const gameId = usageGame(game?.id ?? "");
    if (third === "practice") return { screen: "practice", gameId };
    if (third === "rules") return { screen: "rules", gameId };
    return { screen: third === undefined ? "game" : "other", gameId };
  }
  const screens: Record<string, VisitScreen> = {
    rooms: "room",
    matches: "match",
    users: "player",
    players: "player",
    account: "account",
    settings: "account",
    login: "login",
    premium: "premium",
  };
  return { screen: screens[first] ?? "other", gameId: "" };
}

/** 日本時間の日付（YYYY-MM-DD）と、翌 0 時までの秒数。 */
export function jstDay(now: number): { day: string; secondsLeft: number } {
  const shifted = now + JST_OFFSET_MS;
  const day = new Date(shifted).toISOString().slice(0, 10);
  const secondsLeft = Math.max(1, Math.ceil((DAY_MS - (shifted % DAY_MS)) / 1000));
  return { day, secondsLeft };
}

function practiceGame(
  body: Record<string, unknown>,
): { game: LobbyGame; gameId: UsageGameId; level: string } | null {
  if (typeof body.gameId !== "string") return null;
  const game = lobbyGame(body.gameId);
  const gameId = usageGame(body.gameId);
  if (!game || gameId === "") return null;
  const levels: readonly unknown[] = game.practice.levels;
  if (!levels.includes(body.level)) return null;
  return { game, gameId, level: String(body.level) };
}

function parseEvent(
  body: Record<string, unknown>,
  userAgent: string,
  firstToday: boolean,
): UsageEvent | null {
  switch (body.type) {
    case "visit": {
      if (typeof body.path !== "string" || !body.path.startsWith("/") || body.path.length > 200) {
        return null;
      }
      const target = screenOf(body.path);
      if (target === null) return null;
      return { name: "visit", ...target, device: deviceOf(userAgent), firstToday };
    }
    case "practice_started": {
      const practice = practiceGame(body);
      if (practice === null) return null;
      return {
        name: "practice_started",
        gameId: practice.gameId,
        level: practice.level,
        seatCount: practice.game.seats,
      };
    }
    case "practice_ended": {
      const practice = practiceGame(body);
      const { result, durationMs } = body;
      if (practice === null || (result !== "finished" && result !== "abandoned")) return null;
      if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
        return null;
      }
      return {
        name: "practice_ended",
        gameId: practice.gameId,
        level: practice.level,
        seatCount: practice.game.seats,
        result,
        durationMs: Math.min(durationMs, MAX_DURATION_MS),
      };
    }
    default:
      return null;
  }
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const bytes = await readBodyBytes(request, MAX_BODY_BYTES);
  if (bytes === null || bytes === "too_large" || bytes.byteLength === 0) return null;
  try {
    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function usageResponse(
  request: Request,
  { usage, limiter, visitLimiter, now }: UsageDeps,
): Promise<Response> {
  // 計測を始めていない環境（本番の改定前）では、Cookie も出さずに何もしない。
  if (usage === undefined) return noContent();
  const userAgent = request.headers.get("User-Agent");
  if (!isBrowser(userAgent) || userAgent === null) return noContent();
  const body = await readJson(request);
  if (body === null) return noContent();

  const { day, secondsLeft } = jstDay(now);
  const firstToday = readCookie(request, SEEN_COOKIE) !== day;
  const event = parseEvent(body, userAgent, firstToday);
  if (event === null) return noContent();
  try {
    const { success } = await (event.name === "visit" ? visitLimiter : limiter).limit({
      key: `usage:${clientAddress(request) ?? "unknown"}`,
    });
    if (!success) return noContent();
  } catch {
    return noContent();
  }
  writeUsage(usage, event);

  const headers = new Headers({ "Cache-Control": "no-store" });
  if (event.name === "visit" && firstToday) {
    headers.append("Set-Cookie", setCookie(request, SEEN_COOKIE, day, secondsLeft));
  }
  return noContent(headers);
}
