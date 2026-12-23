import { testProfile } from "../../../test/profile.ts";
import { goto } from "$app/navigation";
import { afterEach, expect, test, vi } from "vitest";
import { takeArrivalNotice } from "#lib/room/arrival-notice.ts";
import { joinRoom } from "./join-room";

vi.mock("$app/navigation", () => ({ goto: vi.fn<() => Promise<void>>() }));

const account = { state: "guest", id: "guest", profile: testProfile("guest") } as const;
const guestUrl = "/api/session/guest";
const joinUrl = "/api/rooms/room/join";
const joinRequest = {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  takeArrivalNotice("room");
});

test("席を指定せずに参加してからルームへ移る", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetchMock);
  await joinRoom(account, "room");
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(joinUrl, joinRequest);
  expect(goto).toHaveBeenCalledAfter(fetchMock);
  expect(goto).toHaveBeenCalledExactlyOnceWith("/rooms/room");
  expect(takeArrivalNotice("room")).toBeUndefined();
});

test("セッションがなければ参加する前にゲストを作る", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetchMock);
  await joinRoom({ state: "none" }, "room");
  expect(fetchMock.mock.calls).toEqual([
    [guestUrl, { method: "POST" }],
    [joinUrl, joinRequest],
  ]);
  expect(goto).toHaveBeenCalledExactlyOnceWith("/rooms/room");
});

test.each([200, 401])(
  "401 ならゲストを作って一度だけ再試行する（再試行の結果: %i）",
  async (status) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(new Response(null, { status }));
    vi.stubGlobal("fetch", fetchMock);
    await joinRoom(account, "room");
    expect(fetchMock.mock.calls).toEqual([
      [joinUrl, joinRequest],
      [guestUrl, { method: "POST" }],
      [joinUrl, joinRequest],
    ]);
    expect(goto).toHaveBeenCalledExactlyOnceWith("/rooms/room");
    expect(takeArrivalNotice("room")).toBe(status === 401 ? "席に着けませんでした。" : undefined);
  },
);

test.each([
  ["room_full", "満席になりました。観戦者として入りました。"],
  ["seat_taken", "満席になりました。観戦者として入りました。"],
  ["already_started", "対局が始まりました。観戦者として入りました。"],
  ["room_not_found", "席に着けませんでした。"],
])("参加が %s で失敗してもお知らせを渡してルームへ移る", async (code, message) => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: { code } }, { status: 409 })),
  );
  await joinRoom(account, "room");
  expect(goto).toHaveBeenCalledExactlyOnceWith("/rooms/room");
  expect(takeArrivalNotice("another")).toBeUndefined();
  expect(takeArrivalNotice("room")).toBe(message);
  expect(takeArrivalNotice("room")).toBeUndefined();
});

test("通信に失敗してもお知らせを渡してルームへ移る", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch")));
  await joinRoom(account, "room");
  expect(goto).toHaveBeenCalledExactlyOnceWith("/rooms/room");
  expect(takeArrivalNotice("room")).toBe("席に着けませんでした。");
});

test("利用停止中はロビーに留まり、画面に結果を渡す", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ error: { code: "account_suspended" } }, { status: 403 })),
  );
  expect(await joinRoom(account, "room")).toBe("account_suspended");
  expect(goto).not.toHaveBeenCalled();
});

test("対局中の 409 なら戻り先を返してロビーに残る", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ error: { code: "playing_elsewhere" }, roomId: "in-play" }, { status: 409 }),
    ),
  );
  expect(await joinRoom(account, "room")).toEqual({ code: "playing_elsewhere", roomId: "in-play" });
  expect(goto).not.toHaveBeenCalled();
});
