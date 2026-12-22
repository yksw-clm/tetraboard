import { isHttpError } from "@sveltejs/kit";
import { expect, test } from "vitest";
import { load, trailingSlash } from "./+page.server";

test("旧版で終わった機能のパスは 410 で答える", () => {
  expect(trailingSlash).toBe("ignore");
  let status: number | undefined;
  try {
    load({} as Parameters<typeof load>[0]);
  } catch (error) {
    if (isHttpError(error)) status = error.status;
  }
  expect(status).toBe(410);
});
