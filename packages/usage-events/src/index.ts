// 利用状況の出来事を Workers Analytics Engine に書く。決定は docs/adr の「利用状況の計測」の ADR、
// 数字の定義は docs/measurement.md にある。
//
// 列の意味は出来事をまたいで同じにする（1 列 1 意味）。列を足すときは、使っていない次の列を割り当て、
// 使った列の意味を変えたり、別の意味で使い回したりしない。アカウント、ブラウザ、ルームの ID は書かない。
import { logError } from "@tetraboard/error-log";

/**
 * 書いてよいゲームの ID（ADR 0113 の決定 7）。ゲームを足したら、ここにも足す。
 * 足していない ID は空文字で書き、利用者が決めた値や ID が入らないようにする。
 */
export const usageGameIds = [
  "four-shogi",
  "four-reversi",
  "gomoku",
  "shogi",
  "reversi",
  "four-gomoku",
] as const;
export type UsageGameId = (typeof usageGameIds)[number];

export function usageGame(id: string): UsageGameId | "" {
  return (usageGameIds as readonly string[]).includes(id) ? (id as UsageGameId) : "";
}

/** ログインの手段。 */
export type UsageLoginProvider = "google" | "discord" | "x";

/** ログインの結果。new は手段もゲストもなかった新しい登録、guest はゲストからの登録、existing は既存の人。 */
export type LoginResult = "new" | "guest" | "existing";

/** 開いた画面の種類。パスから決め、パスそのものは書かない。 */
export const visitScreens = [
  "lobby",
  "game",
  "practice",
  "rules",
  "room",
  "match",
  "player",
  "account",
  "login",
  "premium",
  "other",
] as const;
export type VisitScreen = (typeof visitScreens)[number];

/** 端末の区分。User-Agent から決め、User-Agent そのものは書かない。 */
export type Device = "smartphone" | "tablet" | "pc";

/** 練習対局の終わり方。finished は終局（投了を含む）、abandoned は終局の前に退室した。 */
export type PracticeResult = "finished" | "abandoned";

export type UsageEvent =
  | { readonly name: "premium_checkout_started"; readonly plan: "month" | "year" }
  | {
      readonly name: "premium_checkout_returned";
      readonly result: "done" | "pending" | "canceled";
    }
  | {
      readonly name: "rated_aborted";
      readonly gameId: UsageGameId | "";
      readonly reason: "deadline" | "left" | "paused";
      readonly returnees: number;
    }
  | { readonly name: "room_created"; readonly gameId: UsageGameId | ""; readonly seatCount: number }
  | { readonly name: "room_seated"; readonly gameId: UsageGameId | ""; readonly seatCount: number }
  | {
      readonly name: "match_started";
      readonly gameId: UsageGameId | "";
      readonly seatCount: number;
      readonly humans: number;
      readonly cpus: number;
      /** 計測を入れたあとに作ったルームの、最初の対局なら true。 */
      readonly firstMatch: boolean;
      readonly rated: boolean;
    }
  | {
      readonly name: "match_ended";
      readonly gameId: UsageGameId | "";
      readonly seatCount: number;
      readonly humans: number;
      readonly cpus: number;
      readonly durationMs: number;
      readonly left: number;
      readonly dropped: number;
      readonly rated: boolean;
    }
  | {
      readonly name: "room_closed_unstarted";
      readonly gameId: UsageGameId | "";
      readonly seatCount: number;
      readonly durationMs: number;
    }
  | { readonly name: "guest_created" }
  | { readonly name: "login"; readonly provider: UsageLoginProvider; readonly result: LoginResult }
  | {
      readonly name: "visit";
      readonly screen: VisitScreen;
      readonly gameId: UsageGameId | "";
      readonly device: Device;
      readonly firstToday: boolean;
    }
  | {
      readonly name: "practice_started";
      readonly gameId: UsageGameId | "";
      readonly level: string;
      readonly seatCount: number;
    }
  | {
      readonly name: "practice_ended";
      readonly gameId: UsageGameId | "";
      readonly level: string;
      readonly seatCount: number;
      readonly result: PracticeResult;
      readonly durationMs: number;
    };

export type UsageEventName = UsageEvent["name"];

/** Analytics Engine の writeDataPoint が受け取る形（Workers の型に頼らずに持つ）。 */
export interface UsageDataPoint {
  readonly indexes: [string];
  readonly blobs: string[];
  readonly doubles: number[];
}

export interface UsageDataset {
  writeDataPoint(point: UsageDataPoint): void;
}

/** blob の列。番号は 1 から数える（SQL の blob1 など）。 */
export const blobColumns = {
  event: 1,
  game: 2,
  label: 3,
  result: 4,
} as const;

/** double の列。番号は 1 から数える（SQL の double1 など）。 */
export const doubleColumns = {
  humans: 1,
  cpus: 2,
  durationMs: 3,
  left: 4,
  dropped: 5,
  seatCount: 6,
  firstToday: 7,
  firstMatch: 8,
  rated: 9,
  returnees: 10,
} as const;

type BlobValues = Partial<Record<keyof typeof blobColumns, string>>;
type DoubleValues = Partial<Record<keyof typeof doubleColumns, number>>;

function values(event: UsageEvent): { blobs: BlobValues; doubles: DoubleValues } {
  switch (event.name) {
    case "rated_aborted":
      return {
        blobs: { game: event.gameId, result: event.reason },
        doubles: { returnees: event.returnees },
      };
    case "room_created":
    case "room_seated":
      return { blobs: { game: event.gameId }, doubles: { seatCount: event.seatCount } };
    case "match_started":
      return {
        blobs: { game: event.gameId },
        doubles: {
          seatCount: event.seatCount,
          humans: event.humans,
          cpus: event.cpus,
          firstMatch: Number(event.firstMatch),
          rated: Number(event.rated),
        },
      };
    case "match_ended":
      return {
        blobs: { game: event.gameId },
        doubles: {
          seatCount: event.seatCount,
          humans: event.humans,
          cpus: event.cpus,
          durationMs: event.durationMs,
          left: event.left,
          dropped: event.dropped,
          rated: Number(event.rated),
        },
      };
    case "room_closed_unstarted":
      return {
        blobs: { game: event.gameId },
        doubles: { seatCount: event.seatCount, durationMs: event.durationMs },
      };
    case "guest_created":
      return { blobs: {}, doubles: {} };
    case "premium_checkout_started":
      return { blobs: { label: event.plan }, doubles: {} };
    case "premium_checkout_returned":
      return { blobs: { result: event.result }, doubles: {} };
    case "login":
      return { blobs: { label: event.provider, result: event.result }, doubles: {} };
    case "visit":
      return {
        blobs: { game: event.gameId, label: event.screen, result: event.device },
        doubles: { firstToday: event.firstToday ? 1 : 0 },
      };
    case "practice_started":
      return {
        blobs: { game: event.gameId, label: event.level },
        doubles: { seatCount: event.seatCount, humans: 1, cpus: event.seatCount - 1 },
      };
    case "practice_ended":
      return {
        blobs: { game: event.gameId, label: event.level, result: event.result },
        doubles: {
          seatCount: event.seatCount,
          humans: 1,
          cpus: event.seatCount - 1,
          durationMs: event.durationMs,
        },
      };
  }
}

function finite(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/** 出来事を、決まった列の並びに置き換える。値のない列は空文字か 0 にする。 */
export function usageDataPoint(event: UsageEvent): UsageDataPoint {
  const { blobs, doubles } = values(event);
  const blobList = Array.from({ length: Math.max(...Object.values(blobColumns)) }, () => "");
  blobList[blobColumns.event - 1] = event.name;
  for (const [key, value] of Object.entries(blobs) as [keyof BlobValues, string][]) {
    blobList[blobColumns[key] - 1] = value.slice(0, 64);
  }
  // 既存の出来事は double9 まで。取りやめのときだけ double10 も送る。
  const doubleList = Array.from(
    { length: event.name === "rated_aborted" ? doubleColumns.returnees : doubleColumns.rated },
    () => 0,
  );
  for (const [key, value] of Object.entries(doubles) as [keyof DoubleValues, number][]) {
    doubleList[doubleColumns[key] - 1] = finite(value);
  }
  return { indexes: [event.name], blobs: blobList, doubles: doubleList };
}

/**
 * 出来事を書く。データセットがなければ（本番で計測を始める前や手元）何もしない。
 * 書き込みの失敗は記録だけにして、呼んだ処理（対局、入室、ログイン）を止めない。
 */
export function writeUsage(dataset: UsageDataset | undefined, event: UsageEvent): void {
  if (dataset === undefined) return;
  try {
    dataset.writeDataPoint(usageDataPoint(event));
  } catch (error) {
    try {
      logError("usage_event_failed", { entry: event.name }, error);
    } catch {
      // 記録にも失敗したときは、そのまま続ける。
    }
  }
}
