import { beforeEach } from "vitest";
import { ratingPromptKey } from "#lib/feedback/rating-prompt.ts";
import { playerProfile } from "#lib/profile/players.ts";

// 同じ origin のテストは localStorage を分け合う。終局を数えて星評価のシートが出ないよう、
// テストごとに数を消す。星評価を確かめるテストは、テストの中で数を入れる（ADR 0198）。
beforeEach(() => localStorage.removeItem(ratingPromptKey));

// 画面の部品のテストでは D1 がないので、ルームの画面が名前を引く API（ADR 0062）に、
// 未設定のゲストの名前とアイコンを返す。fetch を差し替えるテストは、この上から差し替える。
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    location.href,
  );
  if (url.pathname === "/api/players") {
    const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
    return Promise.resolve(
      Response.json(Object.fromEntries(ids.map((id) => [id, playerProfile(id)]))),
    );
  }
  return realFetch(input, init);
};
