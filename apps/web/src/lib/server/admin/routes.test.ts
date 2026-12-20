import { isHttpError } from "@sveltejs/kit";
import { expect, test } from "vitest";
import * as layout from "../../../routes/admin/+layout.server";
import * as root from "../../../routes/admin/+page.server";
import * as reports from "../../../routes/admin/reports/+page.server";
import * as users from "../../../routes/admin/users/+page.server";

// hooks は管理者でない人を止めないので、/admin 以下のすべての入口が自分で 404 を返す。
async function status(run: () => unknown): Promise<number | "ok"> {
  try {
    await run();
    return "ok";
  } catch (error) {
    return isHttpError(error) ? error.status : "ok";
  }
}

test("管理者でなければ、/admin 以下の load と form actions は 404 を返す", async () => {
  const event = {
    locals: { session: null },
    url: new URL("https://example.com/admin/reports"),
    request: new Request("https://example.com/admin/reports", { method: "POST" }),
  } as never;
  const entries = [
    layout.load,
    root.load,
    reports.load,
    users.load,
    ...Object.values(reports.actions),
  ];
  const statuses = await Promise.all(entries.map((entry) => status(() => entry(event))));
  expect(statuses).toEqual(entries.map(() => 404));
});
