import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import LoginForm from "./LoginForm.svelte";

test.each([
  ["google", "cancelled", "Google でのログインをやめました。"],
  ["discord", "expired", "Discord でのログインの途中で時間が切れました。もう一度お試しください。"],
  [
    "x",
    "failed",
    "X でのログインを完了できませんでした。もう一度お試しいただくか、ほかの方法でログインしてください。",
  ],
  ["x", "rate_limited", "短い間にログインが続きました。1 分ほど待ってからお試しください。"],
  [null, "cancelled", "ログインをキャンセルしました。"],
] as const)("%s のログインの %s を案内する", async (provider, error, message) => {
  const screen = await render(LoginForm, { provider, error, providers: [], returnTo: "/" });
  await expect.element(screen.getByRole("alert")).toHaveTextContent(message);
});

test("ログイン中に未登録の手段で戻ったら設定のアカウントを案内する", async () => {
  const screen = await render(LoginForm, {
    provider: "discord",
    error: "signed_in",
    providers: [],
    returnTo: "/",
  });
  const alert = screen.getByRole("alert");
  await expect
    .element(alert)
    .toHaveTextContent(
      "この Discord は、まだどのアカウントにもつながっていません。今のアカウントに足すときは、設定のアカウントからつないでください。",
    );
  await expect
    .element(screen.getByRole("link", { name: "設定のアカウント" }))
    .toHaveAttribute("href", "/settings/account");
});
