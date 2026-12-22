import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { AvatarRef } from "#lib/profile/avatars.ts";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
import type { StopReason } from "./connection";
import type { SeatNote } from "./game-view";
export type Chair =
  | { kind: "empty" }
  | { kind: "cpu"; level: unknown }
  | {
      kind: "self" | "other";
      accountId?: string;
      handle?: string | null;
      deleted?: boolean;
      recordOnly?: true;
      name: string;
      avatar: AvatarRef;
      host: boolean;
      connected: boolean | undefined;
    };

export type PracticePlayer = { name: string; avatar?: AvatarRef };

export function readSeats(
  snapshot: RoomSnapshot,
  ready: boolean,
  players?: ReadonlyMap<string, PlayerProfile>,
  ownPlayer?: PracticePlayer,
): Chair[] {
  return snapshot.seats.map((occupant, seat) => {
    if (!occupant) return { kind: "empty" };
    if (occupant.kind === "cpu") return occupant;
    const profile = playerProfile(occupant.playerId, players);
    const own = seat === snapshot.yourSeat ? ownPlayer : undefined;
    return {
      kind: seat === snapshot.yourSeat ? "self" : "other",
      host: occupant.playerId === snapshot.hostId,
      connected: snapshot.leftSeats.includes(seat)
        ? undefined
        : (seat !== snapshot.yourSeat || ready) && !snapshot.disconnectedSeats.includes(seat),
      accountId: ownPlayer ? undefined : occupant.playerId,
      handle: profile.handle,
      deleted: profile.deleted,
      recordOnly: profile.recordOnly,
      name: own?.name ?? profile.name,
      avatar: own?.avatar ?? profile.avatar,
    };
  });
}
export type DisplayClock = {
  remainingMs: readonly number[];
  running: { seat: number; since: number } | null;
  timeControl: { byoyomiMs: number };
};
export function remainingTime(clock: DisplayClock, seat: number, serverTime: number): number {
  const main = clock.remainingMs[seat] ?? 0;
  if (clock.running?.seat !== seat) return main || clock.timeControl.byoyomiMs;
  const remaining = main - Math.max(0, serverTime - clock.running.since);
  return remaining > 0 ? remaining : Math.max(0, clock.timeControl.byoyomiMs + remaining);
}
export function formatTime(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
export type CpuOption = { level: unknown; label: string };
export function cpuLabel(options: readonly CpuOption[], level: unknown) {
  return options.find((option) => option.level === level)?.label;
}
export function chairName(chair: Chair) {
  if (chair.kind === "empty") return "空き席";
  if (chair.kind === "cpu") {
    const { level } = chair;
    if (
      typeof level === "object" &&
      level !== null &&
      "rated" in level &&
      typeof level.rated === "string"
    ) {
      return "CPU（レート戦）";
    }
    return "CPU";
  }
  return chair.name;
}

export function matchName(chair: Chair, options: readonly CpuOption[]) {
  const level = chair.kind === "cpu" ? cpuLabel(options, chair.level) : undefined;
  const name = chairName(chair);
  return level ? `${name}（${level}）` : name;
}

/** ルームが閉じたあと（接続が `room_closed` で閉じたあと）に出す文。 */
export const ROOM_CLOSED_TEXT = "このルームは閉じました。";

/** 接続の数の上限で止まったときの文と、つなぎ直すボタンの文（ADR 0117）。 */
export const STOPPED_TEXT: Record<StopReason, { readonly text: string; readonly action: string }> =
  {
    replaced: {
      text: "ほかの画面でこのルームを開いたため、ここでは止めました。",
      action: "ここで開く",
    },
    full: { text: "見ている人が多いため、いまは入れません。", action: "もう一度試す" },
  };

export function statusText({
  closed = false,
  stopped,
  error,
  ready,
  snapshotStatus,
  spectator,
  allSeated,
  waitingReady,
  ownReady,
  readyCount,
  seatCount,
  startsAt,
  serverTime,
  cpuAvailable,
  ownOut,
  myTurn,
  detail,
  currentName,
}: {
  /** ルームが閉じたか。ほかのどの文よりも先に出す。 */
  closed?: boolean;
  /** 接続の数の上限で止まった理由。閉じた文の次に出す。 */
  stopped?: StopReason;
  error: string;
  ready: boolean;
  spectator: boolean;
  snapshotStatus?: RoomSnapshot["status"];
  allSeated: boolean;
  waitingReady: string;
  ownReady: boolean;
  readyCount: number;
  seatCount: number;
  startsAt: number | null;
  serverTime: number;
  /** CPU を入れられるゲームか。待合せの文で CPU に触れるかを決める。 */
  cpuAvailable: boolean;
  ownOut?: Extract<SeatNote, { kind: "out" }>;
  myTurn: boolean;
  detail?: string;
  currentName?: string;
}): string {
  if (closed) return ROOM_CLOSED_TEXT;
  if (stopped) return STOPPED_TEXT[stopped].text;
  if (error) return error;
  if (!ready) return snapshotStatus ? "つなぎ直しています…" : "";
  const prefix = spectator ? "観戦中・" : "";
  if (snapshotStatus === "finished") return `${prefix}対局終了`;
  if (snapshotStatus === "waiting") {
    if (startsAt !== null) {
      return `${prefix}${Math.max(0, Math.ceil((startsAt - serverTime) / 1000))} 秒後に始まります`;
    }
    if (!allSeated) return `空き席に友達${cpuAvailable ? "か CPU " : ""}が入ると始められます`;
    if (ownReady) return `ほかの人を待っています（${readyCount}/${seatCount}人）`;
    return `${prefix}${waitingReady}`;
  }
  if (ownOut) return `${ownOut.message}。ほかの人の対局は続いています`;
  if (myTurn) return detail || "自分の番です";
  return currentName ? `${prefix}${currentName}さんの番です` : "";
}
