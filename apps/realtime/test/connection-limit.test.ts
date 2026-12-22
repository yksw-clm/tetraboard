import { describe, expect, test } from "vitest";
import {
  admitConnection,
  PLAYER_CONNECTION_LIMIT,
  ROOM_CONNECTION_LIMIT,
  SOURCE_CONNECTION_LIMIT,
  type LiveConnection,
} from "../src/room/connection-limit.ts";

function connections(
  count: number,
  make: (
    index: number,
  ) => Omit<LiveConnection<string>, "socket" | "acceptedAt" | "stale" | "seated"> &
    Partial<Pick<LiveConnection<string>, "stale" | "seated">>,
  offset = 0,
): LiveConnection<string>[] {
  return Array.from({ length: count }, (_, index) => ({
    socket: `ws${index + offset}`,
    acceptedAt: 1000 + index + offset,
    stale: false,
    seated: false,
    ...make(index),
  }));
}

describe("admitConnection", () => {
  test("同じ人の接続が上限に届いたら、一番古い接続を閉じて受ける", () => {
    const own = connections(PLAYER_CONNECTION_LIMIT, () => ({ playerId: "p" })).toReversed();
    const others = connections(3, () => ({ playerId: "q" }), 10);
    expect(
      admitConnection([...own, ...others], { playerId: "p", source: "s", seated: true }),
    ).toEqual({ ok: true, replaced: ["ws0"], stale: [] });
    expect(admitConnection(own.slice(1), { playerId: "p", source: "s", seated: false })).toEqual({
      ok: true,
      replaced: [],
      stale: [],
    });
  });

  test("ログインしていない接続は、同じ接続元のまとまりで上限に届いたら新しい方を断る", () => {
    const anonymous = connections(SOURCE_CONNECTION_LIMIT, () => ({
      playerId: null,
      source: "a",
    }));
    const incoming = { playerId: null, source: "a", seated: false } as const;
    expect(admitConnection(anonymous, incoming)).toEqual({ ok: false });
    expect(admitConnection(anonymous, { ...incoming, source: "b" })).toEqual({
      ok: true,
      replaced: [],
      stale: [],
    });
    // 同じ接続元でも、アカウントの接続は数えない。
    expect(admitConnection(anonymous.slice(1), incoming)).toEqual({
      ok: true,
      replaced: [],
      stale: [],
    });
  });

  test("ルームの合計が上限に届いたら観戦者を断り、席の人は受ける", () => {
    const full = connections(ROOM_CONNECTION_LIMIT, (index) => ({ playerId: `p${index}` }));
    expect(admitConnection(full, { playerId: "viewer", source: "s", seated: false })).toEqual({
      ok: false,
    });
    expect(admitConnection(full, { playerId: null, source: "s", seated: false })).toEqual({
      ok: false,
    });
    expect(admitConnection(full, { playerId: "seated", source: "s", seated: true })).toEqual({
      ok: true,
      replaced: [],
      stale: [],
    });
    // 自分の古い接続を閉じて入れ替えるなら、合計は増えない。
    const own = connections(PLAYER_CONNECTION_LIMIT, () => ({ playerId: "viewer" }), 1000);
    expect(
      admitConnection([...full.slice(own.length), ...own], {
        playerId: "viewer",
        source: "s",
        seated: false,
      }),
    ).toEqual({ ok: true, replaced: ["ws1000"], stale: [] });
  });

  test("心拍の途絶えた観戦者の接続は数えず、場所が要るときにだけ古い順に閉じる", () => {
    const stale = connections(5, () => ({ playerId: null, source: "a", stale: true }));
    const fresh = connections(
      SOURCE_CONNECTION_LIMIT - 1,
      () => ({ playerId: null, source: "a" }),
      100,
    );
    const incoming = { playerId: null, source: "a", seated: false } as const;
    // 生きているのは 19 本なので受け、20 本に収まるよう途絶えた 5 本を古い順に閉じる。
    expect(admitConnection([...stale, ...fresh], incoming)).toEqual({
      ok: true,
      replaced: [],
      stale: ["ws0", "ws1", "ws2", "ws3", "ws4"],
    });
    // 場所が足りていれば閉じない。
    expect(admitConnection([...stale.slice(0, 1), ...fresh.slice(1)], incoming)).toEqual({
      ok: true,
      replaced: [],
      stale: [],
    });
    expect(admitConnection([...stale, ...fresh, ...fresh.slice(0, 1)], incoming)).toEqual({
      ok: false,
    });
  });

  test("ルームの合計でも途絶えた接続は数えず、席の人の途絶えた接続は閉じない", () => {
    const fresh = connections(ROOM_CONNECTION_LIMIT - 1, (index) => ({ playerId: `p${index}` }));
    const seatedStale = connections(1, () => ({ playerId: "s", stale: true, seated: true }), 500);
    const viewerStale = connections(2, (index) => ({ playerId: `v${index}`, stale: true }), 600);
    expect(
      admitConnection([...seatedStale, ...viewerStale, ...fresh], {
        playerId: "new",
        source: "x",
        seated: false,
      }),
    ).toEqual({ ok: true, replaced: [], stale: ["ws600", "ws601"] });
  });

  test("同じ人の接続は、途絶えたものを先に閉じる", () => {
    const own = [
      ...connections(3, () => ({ playerId: "p" })),
      ...connections(1, () => ({ playerId: "p", stale: true, seated: true }), 10),
    ];
    expect(admitConnection(own, { playerId: "p", source: "s", seated: true })).toEqual({
      ok: true,
      replaced: ["ws10"],
      stale: [],
    });
  });
});
