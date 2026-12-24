import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { practiceMeta } from "#lib/practice/meta.ts";
import {
  homeMeta,
  lobbyMeta,
  matchMeta,
  ogpImageExtension,
  ogpImageVersion,
  pageMeta,
  roomMeta,
} from "./page-meta.ts";

test("ページとゲーム画像の絶対 URL を出し、ページ URL のクエリとフラグメントを落とす", () => {
  const game = lobbyGames[0];
  const url = new URL("https://preview.example/games/four-shogi?filter=open#rooms");
  expect(pageMeta(url, lobbyMeta(game))).toMatchObject({
    url: "https://preview.example/games/four-shogi",
    image: `https://preview.example/ogp/four-shogi.${ogpImageExtension}?v=${ogpImageVersion}`,
    imageAlt: "四人将棋の盤と TetraBoard のロゴ",
  });
});

test("共通の画像にも版と代替説明を付ける", () => {
  const url = new URL("https://tetraboard.net/");
  expect(pageMeta(url, homeMeta)).toMatchObject({
    image: `https://tetraboard.net/ogp/tetraboard.${ogpImageExtension}?v=${ogpImageVersion}`,
    imageAlt: "TetraBoard のロゴと 6 つのゲームの盤",
  });
});

test("ゲームが分からないルームでは共通の題と画像を使う", () => {
  const url = new URL("https://tetraboard.net/rooms/abc");
  const meta = roomMeta(undefined);
  expect(meta.noindex).toBe(true);
  expect(pageMeta(url, meta)).toMatchObject({
    title: "ルーム | TetraBoard",
    description: "ブラウザで遊べるルームです。リンクから参加・観戦できます。",
    image: `https://tetraboard.net/ogp/tetraboard.${ogpImageExtension}?v=${ogpImageVersion}`,
  });
});

test.each([...lobbyGames.map(({ id }) => id), "tetraboard"])("%s の画像を配信する", (id) => {
  const file = new URL(`../../../static/ogp/${id}.${ogpImageExtension}`, import.meta.url);
  expect(existsSync(file)).toBe(true);
});

test("練習と棋譜はゲームの名前と画像を使い、棋譜は検索から外す", () => {
  const game = lobbyGames[0];
  expect(practiceMeta(game)).toMatchObject({
    title: "CPU と練習・四人将棋 | TetraBoard",
    description: "四人将棋を CPU と練習できます。登録なしで、ブラウザですぐ遊べます。",
    game,
  });
  expect(matchMeta("four-shogi")).toMatchObject({
    title: "四人将棋の対局 | TetraBoard",
    description: "四人将棋の対局を、棋譜で 1 手ずつ振り返れます。",
    game,
    noindex: true,
  });
  expect(matchMeta("unknown")).toMatchObject({ title: "対局の再生 | TetraBoard", game: undefined });
});
