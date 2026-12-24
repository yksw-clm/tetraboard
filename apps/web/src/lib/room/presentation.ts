import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { ratedCpuName } from "#lib/games/rated-cpu-names.ts";
import type { AvatarRef } from "#lib/profile/avatars.ts";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
import type { StopReason } from "./connection";
import type { SeatNote } from "./game-view";
export type Chair =
  | { kind: "empty" }
  | { kind: "cpu"; level: unknown; name?: string }
  | {
      kind: "self" | "other";
      accountId?: string;
      handle?: string | null;
      message?: string;
      deleted?: boolean;
      recordOnly?: true;
      premium?: true;
      /** そのゲームの「前回優勝」（ADR 0215）。 */
      champion?: true;
      name: string;
      avatar: AvatarRef;
      host: boolean;
      connected: boolean | undefined;
    };

export type PracticePlayer = { name: string; avatar?: AvatarRef };

export function seatPositions(seatCount: number) {
  return { top: seatCount === 2 ? 1 : 2, left: 1, bottom: 0, right: 3 };
}

export function seatAt(order: readonly number[], position: number) {
  return order[position] ?? position;
}

export function ratedIntroSeats(order: readonly number[], seatCount: number) {
  const { top, left, bottom, right } = seatPositions(seatCount);
  return (seatCount === 2 ? [top, bottom] : [left, top, bottom, right]).map((position) =>
    seatAt(order, position),
  );
}

export function ratedIntroCountdown(
  snapshot: Pick<RoomSnapshot, "status" | "rated" | "startsAt"> | undefined,
  serverTime: number,
) {
  if (
    snapshot?.status !== "waiting" ||
    !snapshot.rated ||
    snapshot.rated.aborted ||
    snapshot.startsAt === null
  )
    return null;
  // 始まりの時刻を過ぎたら、始まったスナップショットを待たずに紹介を閉じる。
  const seconds = countdownSeconds(snapshot.startsAt, serverTime);
  return seconds > 0 ? seconds : null;
}

function countdownSeconds(startsAt: number, serverTime: number) {
  return Math.max(0, Math.ceil((startsAt - serverTime) / 1000));
}

export function ratedTierId(level: unknown): string | undefined {
  if (
    typeof level === "object" &&
    level !== null &&
    "rated" in level &&
    typeof level.rated === "string"
  ) {
    return level.rated;
  }
}

export function ratedCpuNames(
  gameId: string,
  occupants: readonly ({ kind: string; level?: unknown } | null | undefined)[],
): (string | undefined)[] {
  const names = occupants.map((occupant) => {
    const tierId = occupant?.kind === "cpu" ? ratedTierId(occupant.level) : undefined;
    return tierId === undefined ? undefined : (ratedCpuName(gameId, tierId) ?? "CPU");
  });
  if (names.filter((name) => name !== undefined).length < 2) return names;
  let number = 0;
  return names.map((name) => (name === undefined ? undefined : `${name} ${++number}`));
}

export function shownSeatAccount(
  snapshot?: Pick<RoomSnapshot, "yourSeat" | "seats">,
): string | undefined {
  if (snapshot?.yourSeat == null) return undefined;
  const seat = snapshot.seats[snapshot.yourSeat];
  return seat?.kind === "human" ? seat.playerId : undefined;
}

export function readSeats(
  snapshot: RoomSnapshot,
  ready: boolean,
  players?: ReadonlyMap<string, PlayerProfile>,
  ownPlayer?: PracticePlayer,
  champions?: ReadonlySet<string>,
): Chair[] {
  const names = ratedCpuNames(snapshot.gameId, snapshot.seats);
  return snapshot.seats.map((occupant, seat) => {
    if (!occupant) return { kind: "empty" };
    if (occupant.kind === "cpu") {
      const name = names[seat];
      return name === undefined ? occupant : { ...occupant, name };
    }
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
      ...(profile.message ? { message: profile.message } : {}),
      deleted: profile.deleted,
      recordOnly: profile.recordOnly,
      ...(!ownPlayer && profile.premium ? { premium: profile.premium } : {}),
      ...(!ownPlayer && champions?.has(occupant.playerId) ? { champion: true as const } : {}),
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
function remainingMainTime(clock: DisplayClock, seat: number, serverTime: number): number {
  const main = clock.remainingMs[seat] ?? 0;
  if (clock.running?.seat !== seat) return main;
  return main - Math.max(0, serverTime - clock.running.since);
}

function visibleTime(main: number, byoyomiMs: number): number {
  return main > 0 ? main : Math.max(0, byoyomiMs + main);
}

export function remainingTime(clock: DisplayClock, seat: number, serverTime: number): number {
  return visibleTime(remainingMainTime(clock, seat, serverTime), clock.timeControl.byoyomiMs);
}

export function lowTime(clock: DisplayClock, seat: number, serverTime: number): boolean {
  const main = remainingMainTime(clock, seat, serverTime);
  return isLowTime(main, clock.timeControl.byoyomiMs);
}

function isLowTime(main: number, byoyomiMs: number): boolean {
  return visibleTime(main, byoyomiMs) <= (main > 0 ? 30_000 : 5_000);
}

export function startingLowTime(timeControl: { mainMs: number; byoyomiMs: number }): boolean {
  return isLowTime(timeControl.mainMs, timeControl.byoyomiMs);
}
/** 始まる前の席の札に出す時間。持ち時間がなければ秒読みを出す（remainingTime と同じ考え）。 */
export function startingTime(timeControl: { mainMs: number; byoyomiMs: number }): number {
  return timeControl.mainMs || timeControl.byoyomiMs;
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
  if (chair.kind === "cpu") return chair.name ?? "CPU";
  return chair.name;
}

export function matchName(chair: Chair, options: readonly CpuOption[]) {
  if (chair.kind !== "cpu") return chairName(chair);
  const { level } = chair;
  if (ratedTierId(level) !== undefined) return chairName(chair);
  const label = cpuLabel(options, level);
  return label ? `CPU（${label}）` : "CPU";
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

export const LEAVING_TEXT = "退室しています…";

/** CPU に替わった人があとから来て、観戦になる理由（ADR 0179 決定 7）。 */
export const REPLACED_BY_CPU_TEXT = "始まるまでに席に着かなかったので、CPU が代わりに指しています";

export function statusText({
  leaving = false,
  closed = false,
  stopped,
  error,
  ready,
  snapshotStatus,
  spectator,
  allSeated,
  waitingReady,
  reviewSettings = false,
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
  fixedSeats = false,
  tournamentAborted = false,
  replacedByCpu = false,
}: {
  /** 退室やトップへ移る途中か。ほかのどの文よりも先に出す（ADR 0162）。 */
  leaving?: boolean;
  /** ルームが閉じたか。退室の途中の次に出す。 */
  closed?: boolean;
  /** 接続の数の上限で止まった理由。閉じた文の次に出す。 */
  stopped?: StopReason;
  error: string;
  ready: boolean;
  spectator: boolean;
  snapshotStatus?: RoomSnapshot["status"];
  allSeated: boolean;
  waitingReady: string;
  reviewSettings?: boolean;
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
  /** 席が決まっていて、準備完了なしに、対局者がそろうと始まるルームか。 */
  fixedSeats?: boolean;
  tournamentAborted?: boolean;
  /** 大会で、始まるまでに席に着かず CPU に替わった人が見ているか（ADR 0179 決定 7）。 */
  replacedByCpu?: boolean;
}): string {
  if (leaving) return LEAVING_TEXT;
  if (closed) return ROOM_CLOSED_TEXT;
  if (stopped) return STOPPED_TEXT[stopped].text;
  if (error) return error;
  if (tournamentAborted) return "対局を取りやめました";
  if (!ready) return snapshotStatus ? "つなぎ直しています…" : "";
  const prefix = spectator ? "観戦中・" : "";
  if (snapshotStatus === "finished") return `${prefix}対局終了`;
  if (replacedByCpu && snapshotStatus === "playing") return REPLACED_BY_CPU_TEXT;
  if (snapshotStatus === "waiting") {
    if (startsAt !== null) {
      return `${prefix}${countdownSeconds(startsAt, serverTime)} 秒後に始まります`;
    }
    if (fixedSeats) return `${prefix}対局者がそろうと始まります`;
    if (reviewSettings) return "設定を確かめて、準備完了を押してください";
    if (!allSeated) return `空き席に友達${cpuAvailable ? "か CPU " : ""}が入ると始められます`;
    if (ownReady) return `ほかの人を待っています（${readyCount}/${seatCount}人）`;
    return `${prefix}${waitingReady}`;
  }
  if (ownOut) return `${ownOut.message}。ほかの人の対局は続いています`;
  if (myTurn) return detail || "自分の番です";
  return currentName ? `${prefix}${currentName}さんの番です` : "";
}
