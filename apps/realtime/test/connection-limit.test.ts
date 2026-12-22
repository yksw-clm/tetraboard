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
  make: (index: number) => Omit<LiveConnection<string>, "socket" | "acceptedAt">,
  offset = 0,
): LiveConnection<string>[] {
  return Array.from({ length: count }, (_, index) => ({
    socket: `ws${index + offset}`,
    acceptedAt: 1000 + index + offset,
    ...make(index),
  }));
}

describe("admitConnection", () => {
  test("同じ人の接続が上限に届いたら、一番古い接続を閉じて受ける", () => {
    const own = connections(PLAYER_CONNECTION_LIMIT, () => ({ playerId: "p" })).toReversed();
    const others = connections(3, () => ({ playerId: "q" }), 10);
    expect(
      admitConnection([...own, ...others], { playerId: "p", source: "s", seated: true }),
    ).toEqual({ ok: true, replaced: ["ws0"] });
    expect(admitConnection(own.slice(1), { playerId: "p", source: "s", seated: false })).toEqual({
      ok: true,
      replaced: [],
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
    });
    // 同じ接続元でも、アカウントの接続は数えない。
    expect(admitConnection(anonymous.slice(1), incoming)).toEqual({ ok: true, replaced: [] });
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
    });
    // 自分の古い接続を閉じて入れ替えるなら、合計は増えない。
    const own = connections(PLAYER_CONNECTION_LIMIT, () => ({ playerId: "viewer" }), 1000);
    expect(
      admitConnection([...full.slice(own.length), ...own], {
        playerId: "viewer",
        source: "s",
        seated: false,
      }),
    ).toEqual({ ok: true, replaced: ["ws1000"] });
  });
});
