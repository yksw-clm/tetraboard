import { isHttpError } from "@sveltejs/kit";
import { expect, test } from "vitest";

// /admin 以下の入口をファイルから集める。ページを足したときに確かめを忘れても、ここで落ちる。
// hooks もデータ要求と POST を止めるが、守りを二重にするため、入口それぞれが 404 を返すことを確かめる。
const modules = import.meta.glob<Record<string, unknown>>(
  "../../../routes/admin/**/+{page.server,layout.server,server}.ts",
  { eager: true },
);

type Entry = (event: never) => unknown;

function entries(): [string, Entry][] {
  return Object.entries(modules).flatMap(([path, module]) => {
    const file = path.replace("../../../routes", "");
    if (file.endsWith("/+server.ts")) {
      return Object.entries(module)
        .filter(([name, value]) => /^[A-Z]+$/.test(name) && typeof value === "function")
        .map(([name, value]): [string, Entry] => [`${file} ${name}`, value as Entry]);
    }
    const load = typeof module.load === "function" ? [[`${file} load`, module.load]] : [];
    const actions = Object.entries((module.actions ?? {}) as Record<string, Entry>).map(
      ([name, action]) => [`${file} ?/${name}`, action],
    );
    return [...load, ...actions] as [string, Entry][];
  });
}

async function status(run: () => unknown): Promise<number | "ok"> {
  try {
    const result = await run();
    return result instanceof Response ? result.status : "ok";
  } catch (error) {
    return isHttpError(error) ? error.status : "ok";
  }
}

test("管理者でなければ、/admin 以下のすべての load、form actions、+server.ts は 404 を返す", async () => {
  const event = {
    locals: { session: null },
    params: { id: "00000000-0000-4000-8000-000000000001" },
    url: new URL("https://example.com/admin/reports"),
    request: new Request("https://example.com/admin/reports", { method: "POST" }),
  } as never;
  const found = entries();
  // 集め方が壊れて何も確かめなくなることがないよう、今ある入口が含まれることも見る。
  expect(found.map(([name]) => name)).toEqual(
    expect.arrayContaining([
      "/admin/+layout.server.ts load",
      "/admin/+page.server.ts load",
      "/admin/reports/+page.server.ts load",
      "/admin/reports/+page.server.ts ?/resolve",
      "/admin/reports/+page.server.ts ?/resetAvatar",
      "/admin/board/+page.server.ts load",
      "/admin/board/+page.server.ts ?/default",
      "/admin/reports/+page.server.ts ?/deleteBoardPost",
      "/admin/reports/+page.server.ts ?/boardBan",
      "/admin/users/[id]/+page.server.ts ?/boardBan",
      "/admin/users/[id]/+page.server.ts ?/boardUnban",
      "/admin/images/+page.server.ts load",
      "/admin/images/+page.server.ts ?/default",
      "/admin/images/avatars/[id]/+server.ts GET",
      "/admin/images/covers/[id]/+server.ts GET",
      "/admin/reports/+page.server.ts ?/resetCover",
      "/admin/users/+page.server.ts load",
      "/admin/users/[id]/+page.server.ts load",
      "/admin/reports/+page.server.ts ?/suspend",
      "/admin/reports/+page.server.ts ?/unsuspend",
      "/admin/users/[id]/+page.server.ts ?/suspend",
      "/admin/users/[id]/+page.server.ts ?/unsuspend",
      "/admin/numbers/+page.server.ts load",
      "/admin/announcements/+page.server.ts load",
      "/admin/tournaments/+page.server.ts load",
      "/admin/tournaments/+page.server.ts ?/cancel",
      "/admin/tournaments/new/+page.server.ts load",
      "/admin/tournaments/new/+page.server.ts ?/create",
      "/admin/announcements/new/+page.server.ts load",
      "/admin/announcements/new/+page.server.ts ?/save",
      "/admin/announcements/[id]/+page.server.ts load",
      "/admin/announcements/[id]/+page.server.ts ?/save",
    ]),
  );
  const statuses = await Promise.all(
    found.map(async ([name, entry]) => [name, await status(() => entry(event))]),
  );
  expect(statuses).toEqual(found.map(([name]) => [name, 404]));
});
