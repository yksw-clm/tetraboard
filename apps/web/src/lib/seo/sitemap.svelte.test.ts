import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { practiceMeta } from "#lib/practice/meta.ts";
import { rulesMeta } from "#lib/how-to-play/meta.ts";
import { feedbackMeta, homeMeta, lobbyMeta, matchMeta, roomMeta } from "#lib/shell/page-meta.ts";
import { GET } from "../../routes/sitemap.xml/+server";
import { indexablePaths } from "./indexable.ts";

test("検索に出すページだけを XML で返す", async () => {
  const origin = "https://tetraboard.net";
  const response = await GET({ url: new URL("/sitemap.xml?from=old", origin) } as Parameters<
    typeof GET
  >[0]);
  expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
  const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
  expect(xml.documentElement.localName).toBe("urlset");
  expect(xml.documentElement.namespaceURI).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
  const urls = Array.from(xml.documentElement.children, (entry) => {
    expect(entry.localName).toBe("url");
    expect(Array.from(entry.children, ({ localName }) => localName)).toEqual(["loc"]);
    return entry.firstElementChild?.textContent;
  });
  const paths = [
    "/",
    ...lobbyGames.map(({ id }) => `/games/${id}`),
    ...lobbyGames.map(({ id }) => `/games/${id}/rules`),
    ...lobbyGames.map(({ id }) => `/games/${id}/practice`),
  ];
  expect(indexablePaths).toEqual(paths);
  expect(urls).toEqual(paths.map((path) => origin + path));
  for (const meta of [
    homeMeta,
    ...lobbyGames.flatMap((game) => [lobbyMeta(game), rulesMeta(game), practiceMeta(game)]),
  ]) {
    expect(meta).not.toMatchObject({ noindex: true });
  }
  for (const [path, meta] of [
    ["/rooms/example", roomMeta("shogi")],
    ["/matches/example", matchMeta("shogi")],
    ["/feedback", feedbackMeta],
  ] as const) {
    expect(meta.noindex).toBe(true);
    expect(urls).not.toContain(origin + path);
  }
  expect(urls).not.toContain(`${origin}/users/@clover`);
});
