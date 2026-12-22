import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { actions, load } from "../../../routes/admin/test-error/+page.server";

test.each([
  [undefined, "fixture-admin"],
  ["production", "fixture-admin"],
  ["staging", undefined],
])("知らせの試験の入口を隠す（%s、管理者 %s）", (deployEnv, admin) => {
  withEnv({ ...env, DEPLOY_ENV: deployEnv }, () => {
    const event = { locals: { admin } } as never;
    const notFound = { status: 404, body: { status: 404, message: "Not Found" } };
    expect(() => load(event)).toThrow(expect.objectContaining(notFound));
    expect(() => actions.default(event)).toThrow(expect.objectContaining(notFound));
  });
});

test("ステージングの管理者は試験の知らせを記録して予期しないエラーを起こせる", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    withEnv({ ...env, DEPLOY_ENV: "staging" }, () => {
      const event = { locals: { admin: "fixture-admin" } } as never;
      expect(load(event)).toBeUndefined();
      expect(() => actions.default(event)).toThrow(new Error("テスト用のエラー（TB-100）"));
      expect(log.mock.calls).toEqual([[{ event: "test_error", route: "/admin/test-error" }]]);
    });
  } finally {
    log.mockRestore();
  }
});
