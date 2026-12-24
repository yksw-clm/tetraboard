import { expect, test } from "vitest";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { ratedCpuRatings as fourReversiRatings } from "@tetraboard/four-reversi/rated-cpu-ratings";
import { ratedCpuRatings as shogiRatings } from "@tetraboard/shogi/rated-cpu-ratings";
import { ratedCpuRating } from "#lib/games/rated-cpu-ratings.ts";
import { autoAvatar, avatarPresets } from "#lib/profile/avatars.ts";
import {
  formatTime,
  lowTime,
  ratedCpuNames,
  ratedIntroCountdown,
  ratedIntroSeats,
  readSeats,
  remainingTime,
  shownSeatAccount,
  startingLowTime,
  startingTime,
  statusText,
} from "./presentation";

const ratedCpu = (rated: string) => ({ kind: "cpu", level: { rated } });
const yotsume = ratedCpu("four-shogi-rated-3-v1");
const kakoi = ratedCpu("four-shogi-rated-5-v1");

test("レート戦の CPU が 1 人なら番号を付けない", () => {
  expect(ratedCpuNames("four-shogi", [null, yotsume])).toEqual([undefined, "ヨツメ"]);
});

test("レート戦の CPU だけを席順で数え、段が違っても通し番号を付ける", () => {
  expect(ratedCpuNames("four-shogi", [yotsume, { kind: "human" }, kakoi, yotsume])).toEqual([
    "ヨツメ 1",
    undefined,
    "カコイ 2",
    "ヨツメ 3",
  ]);
});

test("名前のないゲームや段では CPU と出す", () => {
  expect(ratedCpuNames("reversi", [yotsume])).toEqual(["CPU"]);
  expect(ratedCpuNames("reversi", [yotsume, kakoi])).toEqual(["CPU 1", "CPU 2"]);
  expect(ratedCpuNames("four-shogi", [ratedCpu("constructor"), yotsume])).toEqual([
    "CPU 1",
    "ヨツメ 2",
  ]);
});

test("四人リバーシのレート戦の CPU は段の名前と基準の値が引ける", () => {
  const koro = "four-reversi-rated-1-v1";
  const stella = "four-reversi-rated-7-v1";
  expect(ratedCpuNames("four-reversi", [ratedCpu(koro), null, ratedCpu(stella)])).toEqual([
    "コロ 1",
    undefined,
    "ステラ 2",
  ]);
  expect(ratedCpuRating("four-reversi", stella)).toBe(fourReversiRatings[stella]);
  expect(ratedCpuRating("four-reversi", "constructor")).toBeUndefined();
});

test("将棋のレート戦の CPU は段の名前と基準の値が引ける", () => {
  const tier = "shogi-rated-5-v1";
  expect(ratedCpuNames("shogi", [ratedCpu(tier)])).toEqual(["リュウ"]);
  expect(ratedCpuRating("shogi", tier)).toBe(shogiRatings[tier]);
});

test("Lv の CPU と旧版の CPU にレート戦の名前を付けない", () => {
  expect(
    ratedCpuNames("four-shogi", [
      { kind: "cpu", level: 1 },
      { kind: "cpu", level: { legacy: "3" } },
      { kind: "cpu", level: { rated: 3 } },
      { kind: "human", level: yotsume.level },
      yotsume,
    ]),
  ).toEqual([undefined, undefined, undefined, undefined, "ヨツメ"]);
});

test("対局者の紹介は盤と同じ向きで、2 人では相手が上、4 人では左・上・自分・右の順", () => {
  expect(ratedIntroSeats([1, 0], 2)).toEqual([0, 1]);
  expect(ratedIntroSeats([3, 2, 0, 1], 4)).toEqual([2, 0, 3, 1]);
  expect(ratedIntroSeats([], 4)).toEqual([1, 2, 0, 3]);
});

test("取りやめていないレート戦の開始待ちだけ秒読みを出す", () => {
  const rated = { startDeadline: 6000, aborted: false, saved: false, seats: [], result: null };
  const waiting = { status: "waiting" as const, rated, startsAt: 5000 };
  expect(ratedIntroCountdown(waiting, 1100)).toBe(4);
  expect(ratedIntroCountdown(waiting, 5001)).toBeNull();
  expect(ratedIntroCountdown({ ...waiting, rated: null }, 1100)).toBeNull();
  expect(ratedIntroCountdown({ ...waiting, startsAt: null }, 1100)).toBeNull();
  expect(ratedIntroCountdown({ ...waiting, status: "playing" }, 1100)).toBeNull();
  expect(ratedIntroCountdown({ ...waiting, rated: { ...rated, aborted: true } }, 1100)).toBeNull();
});

test("席を空き、自分、ほかの人、CPU に分類する", () => {
  const snapshot: RoomSnapshot = {
    name: "ルーム",
    gameId: "four-shogi",
    settings: null,
    hostId: "player1234",
    rated: null,
    tournament: null,
    seatCount: 4,
    status: "waiting",
    yourSeat: 0,
    seats: [
      { kind: "human", playerId: "player1234" },
      { kind: "cpu", level: 2 },
      null,
      { kind: "human", playerId: "other5678" },
    ],
    leftSeats: [],
    readySeats: [],
    startsAt: null,
    lastMatch: null,
    disconnectedSeats: [],
    pendingSeats: [],
    game: null,
    version: "v",
    outcome: null,
  };
  expect(readSeats(snapshot, true)).toMatchObject([
    { kind: "self", name: "ゲスト1234", host: true, connected: true },
    { kind: "cpu", level: 2 },
    { kind: "empty" },
    { kind: "other", name: "ゲスト5678", host: false, connected: true },
  ]);
  expect(readSeats({ ...snapshot, yourSeat: null }, true)[0]).toMatchObject({
    kind: "other",
    host: true,
  });
  const chairs = readSeats({ ...snapshot, disconnectedSeats: [3] }, false);
  expect(chairs[0]).toMatchObject({ connected: false });
  expect(chairs[3]).toMatchObject({ connected: false });
  expect(readSeats({ ...snapshot, leftSeats: [3] }, true)[3]).toMatchObject({
    connected: undefined,
  });
  const marked = readSeats(snapshot, true, undefined, undefined, new Set(["other5678"]));
  expect(marked[0]).not.toHaveProperty("champion");
  expect(marked[3]).toMatchObject({ champion: true });
  expect(readSeats(snapshot, true)[3]).not.toHaveProperty("champion");
});

test.each([true, false])(
  "練習の本人の名前とアイコンを表示する（アイコン指定 %s）",
  (withAvatar) => {
    const playerId = "practice-player";
    const otherId = "other-player";
    const automatic = autoAvatar(playerId);
    const chosen = {
      kind: "preset",
      id: avatarPresets.find(({ id }) => id !== automatic)!.id,
    } as const;
    const snapshot: RoomSnapshot = {
      name: "練習",
      gameId: "shogi",
      settings: null,
      hostId: playerId,
      rated: null,
      tournament: null,
      seatCount: 2,
      status: "waiting",
      yourSeat: 0,
      seats: [
        { kind: "human", playerId },
        { kind: "human", playerId: otherId },
      ],
      leftSeats: [],
      readySeats: [],
      startsAt: null,
      lastMatch: null,
      disconnectedSeats: [],
      pendingSeats: [],
      game: null,
      version: "v",
      outcome: null,
    };
    const player = withAvatar ? { name: "本人", avatar: chosen } : { name: "ゲスト" };
    const [own, other] = readSeats(snapshot, true, undefined, player);
    expect(own).toMatchObject({
      kind: "self",
      name: player.name,
      avatar: withAvatar ? chosen : { kind: "preset", id: automatic },
    });
    expect(other).toMatchObject({
      kind: "other",
      avatar: { kind: "preset", id: autoAvatar(otherId) },
    });
  },
);
test("持ち時間から秒読みに切り替え、0 で止める", () => {
  const clock = {
    remainingMs: [5000, 0],
    running: { seat: 0, since: 100000 },
    timeControl: { byoyomiMs: 30000 },
  };
  expect(remainingTime(clock, 0, 99000)).toBe(5000);
  expect(remainingTime(clock, 0, 104200)).toBe(800);
  expect(remainingTime(clock, 0, 105000)).toBe(30000);
  expect(remainingTime(clock, 0, 110000)).toBe(25000);
  expect(remainingTime(clock, 0, 151000)).toBe(0);
  expect(remainingTime(clock, 1, 110000)).toBe(30000);
  expect(formatTime(29699)).toBe("00:30");
});

test("始まる前の時間は、持ち時間がなければ秒読みにする", () => {
  expect(startingTime({ mainMs: 600_000, byoyomiMs: 0 })).toBe(600_000);
  expect(startingTime({ mainMs: 0, byoyomiMs: 30_000 })).toBe(30_000);
});

test("持ち時間は 30 秒、使い切ったあとの秒読みは 5 秒から赤くする", () => {
  const clock = {
    remainingMs: [60_000],
    running: { seat: 0, since: 0 },
    timeControl: { byoyomiMs: 30_000 },
  };
  expect(lowTime(clock, 0, 29_999)).toBe(false);
  expect(lowTime(clock, 0, 30_000)).toBe(true);
  expect(lowTime(clock, 0, 60_000)).toBe(false);
  expect(lowTime(clock, 0, 84_999)).toBe(false);
  expect(lowTime(clock, 0, 85_000)).toBe(true);
});

test("秒読みだけの時計は残り 5 秒から赤くする", () => {
  const clock = {
    remainingMs: [0, 0],
    running: { seat: 0, since: 0 },
    timeControl: { byoyomiMs: 30_000 },
  };
  expect(lowTime(clock, 0, 24_999)).toBe(false);
  expect(lowTime(clock, 0, 25_000)).toBe(true);
  expect(lowTime(clock, 1, 25_000)).toBe(false);
});

test("始まる前も表示する時間に応じた境目で赤くする", () => {
  expect(startingLowTime({ mainMs: 30_001, byoyomiMs: 0 })).toBe(false);
  expect(startingLowTime({ mainMs: 30_000, byoyomiMs: 0 })).toBe(true);
  expect(startingLowTime({ mainMs: 0, byoyomiMs: 30_000 })).toBe(false);
  expect(startingLowTime({ mainMs: 0, byoyomiMs: 5_001 })).toBe(false);
  expect(startingLowTime({ mainMs: 0, byoyomiMs: 5_000 })).toBe(true);
});

const statusDefaults = {
  error: "",
  ready: true,
  snapshotStatus: "playing",
  spectator: false,
  allSeated: false,
  ownReady: false,
  readyCount: 0,
  seatCount: 2,
  startsAt: null,
  serverTime: 1000,
  waitingReady: "準備完了",
  cpuAvailable: true,
  myTurn: false,
} satisfies Parameters<typeof statusText>[0];

test.each([
  ["読み込み中", { ready: false, snapshotStatus: undefined }, ""],
  ["つなぎ直しています…", { ready: false }, "つなぎ直しています…"],
  ["空き席あり", { snapshotStatus: "waiting" }, "空き席に友達か CPU が入ると始められます"],
  [
    "空き席あり（CPU のないゲーム）",
    { snapshotStatus: "waiting", cpuAvailable: false },
    "空き席に友達が入ると始められます",
  ],
  [
    "満室で観戦",
    { spectator: true, snapshotStatus: "waiting", allSeated: true },
    "観戦中・準備完了",
  ],
  ["観戦", { spectator: true, currentName: "太郎" }, "観戦中・太郎さんの番です"],
  ["観戦の終局", { spectator: true, snapshotStatus: "finished" }, "観戦中・対局終了"],
  ["全員着席", { snapshotStatus: "waiting", allSeated: true }, "準備完了"],
  [
    "準備完了",
    { snapshotStatus: "waiting", allSeated: true, ownReady: true, readyCount: 1 },
    "ほかの人を待っています（1/2人）",
  ],
  ["秒読み", { snapshotStatus: "waiting", allSeated: true, startsAt: 3001 }, "3 秒後に始まります"],
  [
    "レート戦で対局者を待つ",
    { snapshotStatus: "waiting", allSeated: true, fixedSeats: true },
    "対局者がそろうと始まります",
  ],
  [
    "レート戦の秒読み",
    { snapshotStatus: "waiting", allSeated: true, fixedSeats: true, startsAt: 3001 },
    "3 秒後に始まります",
  ],
  [
    "大会で CPU に替わった人が観戦する",
    { spectator: true, snapshotStatus: "playing", replacedByCpu: true, currentName: "太郎" },
    "始まるまでに席に着かなかったので、CPU が代わりに指しています",
  ],
  [
    "大会で CPU に替わった人の終局",
    { spectator: true, snapshotStatus: "finished", replacedByCpu: true },
    "観戦中・対局終了",
  ],
  ["終局", { snapshotStatus: "finished", myTurn: true }, "対局終了"],
  [
    "脱落",
    { ownOut: { kind: "out", label: "投了", message: "投了しました" }, myTurn: true },
    "投了しました。ほかの人の対局は続いています",
  ],
  ["自分の番", { myTurn: true }, "自分の番です"],
  ["自分の番の詳細", { myTurn: true, detail: "動ける先を表示中" }, "動ける先を表示中"],
  [
    "ほかの人の番",
    { currentName: "CPU（ふつう）", detail: "動ける先を表示中" },
    "CPU（ふつう）さんの番です",
  ],
  ["手番なし", {}, ""],
  ["エラーをほかの文より優先", { error: "接続できません", ready: false }, "接続できません"],
  [
    "接続の数の上限で止まったことをエラーより優先",
    { stopped: "replaced", error: "接続できません", ready: false },
    "ほかの画面でこのルームを開いたため、ここでは止めました。",
  ],
  [
    "観戦者が多くて入れない",
    { stopped: "full", ready: false },
    "見ている人が多いため、いまは入れません。",
  ],
  [
    "閉じたことをエラーより優先",
    { closed: true, error: "退室できませんでした。", ready: false },
    "このルームは閉じました。",
  ],
  [
    "退室の途中を最優先",
    { leaving: true, closed: true, error: "接続できません", ready: false },
    "退室しています…",
  ],
] as const)("状態の文 %s", (_case, input, expected) => {
  expect(statusText({ ...statusDefaults, ...input })).toBe(expected);
});

test("今のスナップショットの自分の席からだけ本人を読む", () => {
  const seats = [
    { kind: "human", playerId: "other" },
    { kind: "human", playerId: "shown" },
    { kind: "cpu", level: {} },
  ] as const;
  expect(shownSeatAccount({ seats, yourSeat: 1 })).toBe("shown");
  expect(shownSeatAccount({ seats, yourSeat: null })).toBeUndefined();
  expect(shownSeatAccount({ seats, yourSeat: 2 })).toBeUndefined();
  expect(shownSeatAccount()).toBeUndefined();
});
