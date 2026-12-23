import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  carryPreviousAssets,
  verifyDeployed,
  isAssetName,
  originOf,
  parseReleases,
  selectReleases,
  type Release,
} from "./previous-assets";

const origin = "https://example.test";
const now = Date.parse("2026-12-24T00:00:00Z");
const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
let assets: string;

beforeEach(() => {
  assets = mkdtempSync(join(tmpdir(), "previous-assets-"));
  write("_app/version.json", '{"version":"300"}');
  write("_app/immutable/entry/app.NEW.js", "new app");
  write("_app/immutable/chunks/shared.js", "shared");
});
afterEach(() => rmSync(assets, { recursive: true, force: true }));

function write(path: string, content: string) {
  mkdirSync(dirname(join(assets, path)), { recursive: true });
  writeFileSync(join(assets, path), content);
}
const read = (path: string) => readFileSync(join(assets, path), "utf8");
const types: Record<string, string> = {
  js: "text/javascript",
  css: "text/css; charset=utf-8",
  mp3: "audio/mpeg",
};

/** サイトの代わり。releases.json と素材を返す。 */
function site(files: Record<string, string | Response>, releases?: unknown) {
  const requested: string[] = [];
  const fetcher = async (url: string) => {
    requested.push(url);
    const path = url.slice(origin.length + 1).split("?")[0]!;
    if (path === "_app/releases.json") {
      if (releases === undefined) return new Response("not found", { status: 404 });
      if (releases instanceof Response) return releases;
      return Response.json(releases);
    }
    const name = path.slice("_app/immutable/".length);
    const file = files[name];
    if (file instanceof Response) return file;
    if (file === undefined) return new Response("<!doctype html>", { status: 404 });
    const extension = name.slice(name.lastIndexOf(".") + 1);
    return new Response(file, { headers: { "content-type": types[extension]! } });
  };
  return { fetch: fetcher as unknown as typeof fetch, requested };
}

const manyFiles = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `chunks/${prefix}${index}.js`);
const release = (version: string, days: number, files: string[]): Release => ({
  version,
  at: daysAgo(days),
  files,
});

test("前の版の素材を足し、今回の版を先頭にして一覧を書く", async () => {
  const { fetch } = site(
    { "entry/app.OLD.js": "old app", "assets/page.OLD.css": "old css" },
    {
      releases: [
        release("200", 1, ["entry/app.OLD.js", "assets/page.OLD.css", "chunks/shared.js"]),
      ],
    },
  );
  const result = await carryPreviousAssets({ assets, origin, fetch, now });
  expect(result).toEqual({ kept: ["200"], added: 2, warnings: [] });
  expect(read("_app/immutable/entry/app.OLD.js")).toBe("old app");
  expect(read("_app/immutable/assets/page.OLD.css")).toBe("old css");
  const { releases } = JSON.parse(read("_app/releases.json"));
  expect(releases.map((item: Release) => item.version)).toEqual(["300", "200"]);
  expect(releases[0].files).toEqual(["chunks/shared.js", "entry/app.NEW.js"]);
});

test("今回の素材は取りに行かず、前の版のもので上書きしない", async () => {
  const { fetch, requested } = site(
    { "chunks/shared.js": "stale", "entry/app.OLD.js": "old app" },
    { releases: [release("200", 1, ["chunks/shared.js", "entry/app.OLD.js"])] },
  );
  await carryPreviousAssets({ assets, origin, fetch, now });
  expect(read("_app/immutable/chunks/shared.js")).toBe("shared");
  expect(requested).not.toContain(`${origin}/_app/immutable/chunks/shared.js`);
});

test("一覧がない・読めない・サイトが止まっているときは、警告して今回の素材だけで続ける", async () => {
  const cases = [
    site({}),
    site({}, new Response("<!doctype html><title>x</title>", { status: 200 })),
    site({}, { releases: "x" }),
    {
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    },
  ];
  for (const { fetch } of cases) {
    const result = await carryPreviousAssets({ assets, origin, fetch, now });
    expect(result.kept).toEqual([]);
    expect(result.added).toBe(0);
    expect(result.warnings).toHaveLength(1);
    const { releases } = JSON.parse(read("_app/releases.json"));
    expect(releases.map((item: Release) => item.version)).toEqual(["300"]);
  }
});

test("HTML・404・種類の違う中身・転送は入れず、その版を一覧から外す", async () => {
  const bad = {
    "entry/a.js": new Response("<!DOCTYPE html><p>404</p>", {
      headers: { "content-type": "text/javascript" },
    }),
    "entry/b.js": new Response("x", {
      status: 404,
      headers: { "content-type": "text/javascript" },
    }),
    "entry/c.js": new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    "entry/d.css": new Response("x", { headers: { "content-type": "text/javascript" } }),
    "entry/e.js": new Response(null, { status: 302, headers: { location: "/" } }),
  };
  const releases = Object.keys(bad).map((file, index) => release(`10${index}`, 1, [file]));
  const { fetch } = site(
    { ...bad, "entry/ok.js": "ok" },
    {
      releases: [...releases, release("200", 2, ["entry/ok.js"])],
    },
  );
  const result = await carryPreviousAssets({ assets, origin, fetch, now });
  expect(result.kept).toEqual(["200"]);
  expect(result.added).toBe(1);
  expect(result.warnings).toHaveLength(1);
  for (const file of Object.keys(bad))
    expect(existsSync(join(assets, "_app/immutable", file))).toBe(false);
});

test("一覧の名前は形を確かめ、外に出るパスや別の種類のファイルは取らない", async () => {
  for (const name of [
    "../../worker.js",
    "chunks/../../x.js",
    "/etc/passwd.js",
    "chunks\\x.js",
    "chunks/x.html",
    "_headers",
    "chunks/.hidden.js",
    "a/b/c/d/e.js",
    "chunks/x.js?y",
    "https://example.test/x.js",
  ])
    expect(isAssetName(name)).toBe(false);
  for (const name of [
    "entry/start.D9ZJ4k_v.js",
    "nodes/55.DnfwAUZJ.js",
    "assets/_page.svelte.B-x_1.css",
    "assets/move.CwQ2.mp3",
    "workers/chunks/a.js",
  ])
    expect(isAssetName(name)).toBe(true);

  const { fetch, requested } = site(
    { "entry/ok.js": "ok" },
    { releases: [release("200", 1, ["../../outside.js"]), release("199", 2, ["entry/ok.js"])] },
  );
  const result = await carryPreviousAssets({ assets, origin, fetch, now });
  expect(result.kept).toEqual(["199"]);
  expect(requested.some((url) => url.includes(".."))).toBe(false);
  expect(existsSync(join(assets, "../outside.js"))).toBe(false);
});

test("7 日より古い版は残さず、足す素材は 5000 個までで版の途中では切らない", () => {
  const current = new Set(["entry/app.NEW.js"]);
  const releases = [
    release("old", 8, ["chunks/old.js"]),
    release("a", 1, manyFiles("a", 3000)),
    release("b", 2, manyFiles("b", 2001)),
    release("c", 3, manyFiles("c", 2000)),
    release("300", 0, ["entry/app.NEW.js"]),
  ];
  expect(selectReleases(releases, current, "300", now).map((item) => item.version)).toEqual(["a"]);
  const small = [release("old", 8, ["chunks/old.js"]), release("c", 3, manyFiles("c", 2000))];
  expect(selectReleases(small, current, "300", now).map((item) => item.version)).toEqual(["c"]);
});

test("一覧の中の形の違う版は読み飛ばす", () => {
  expect(
    parseReleases({
      releases: [
        { version: "1", at: daysAgo(1), files: ["entry/a.js"] },
        { version: "2", at: "not a date", files: [] },
        { version: "3", at: daysAgo(1), files: ["../x.js"] },
        { version: "4 <x>", at: daysAgo(1), files: [] },
        null,
      ],
    }).map((item) => item.version),
  ).toEqual(["1"]);
});

test("取りに行く先は環境で決まる", () => {
  expect(originOf("staging")).toBe("https://next.tetraboard.net");
  expect(originOf("production")).toBe("https://tetraboard.net");
  expect(() => originOf("development")).toThrow();
});

test("一覧は検索部分を付けて取り、途中のキャッシュの古い一覧を避ける", async () => {
  const { fetch, requested } = site({});
  await carryPreviousAssets({ assets, origin, fetch, now });
  expect(requested[0]).toBe(`${origin}/_app/releases.json?t=${now}`);
});

test("反映のあと、新しい版の一覧と前の版の素材が返れば警告しない", async () => {
  const { fetch } = site(
    { "entry/app.OLD.js": "old app" },
    { releases: [release("200", 1, ["entry/app.OLD.js", "chunks/shared.js"])] },
  );
  await carryPreviousAssets({ assets, origin, fetch, now });
  const deployed = JSON.parse(read("_app/releases.json"));
  const served = site({ "entry/app.OLD.js": "old app" }, deployed);
  const waits: number[] = [];
  const warnings = await verifyDeployed({
    assets,
    origin,
    fetch: served.fetch,
    wait: async (ms) => void waits.push(ms),
  });
  expect(warnings).toEqual([]);
  expect(waits).toEqual([]);
  expect(served.requested).toContain(`${origin}/_app/immutable/entry/app.OLD.js`);
});

test("反映のあと、一覧が古いままなら取り直し、返らなければ警告する", async () => {
  const { fetch } = site(
    { "entry/app.OLD.js": "old app" },
    { releases: [release("200", 1, ["entry/app.OLD.js"])] },
  );
  await carryPreviousAssets({ assets, origin, fetch, now });
  const deployed = JSON.parse(read("_app/releases.json"));

  // 古い版の拠点（一覧が前の版）から、2 回目に新しい版へ。
  let calls = 0;
  const switching = (async (url: string) => {
    if (url.includes("releases.json")) {
      calls++;
      return Response.json(
        calls === 1 ? { releases: [release("200", 1, ["entry/app.OLD.js"])] } : deployed,
      );
    }
    return new Response("<!doctype html>", {
      status: 404,
      headers: { "content-type": "text/html" },
    });
  }) as unknown as typeof fetch;
  const waits: number[] = [];
  const warnings = await verifyDeployed({
    assets,
    origin,
    fetch: switching,
    wait: async (ms) => void waits.push(ms),
  });
  expect(waits).toEqual([10_000]);
  expect(warnings).toEqual(["前の版 200 の素材が返りません: entry/app.OLD.js（HTTP 404）"]);

  const missing = site({});
  const never = await verifyDeployed({
    assets,
    origin,
    fetch: missing.fetch,
    wait: async () => {},
    attempts: 3,
  });
  expect(never).toEqual(["反映した版の一覧（/_app/releases.json）が返りません（最後は HTTP 404）"]);
});
