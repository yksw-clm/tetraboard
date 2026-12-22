import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import PublicPlayerBand from "./PublicPlayerBand.svelte";

const name = "四つ葉";
const props = {
  player: {
    name,
    avatar: { kind: "preset" as const, id: autoAvatar(name) },
    handle: "clover_4",
    guest: false,
  },
  createdAt: Date.UTC(2026, 11, 22),
  total: 3,
  own: true,
  canonicalUrl: "https://example.com/users/@clover_4",
};

test("公開帯は @ID と本人向けの入口を表示し、正規 URL を共有する", async () => {
  const screen = await render(PublicPlayerBand, props);
  await expect.element(screen.getByText("@clover_4")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "マイページへ" }))
    .toHaveAttribute("href", "/account");
  await expect
    .element(screen.getByText(/ログイン|プロフィールを編集|あなた/))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "共有" }).click();
  await expect.element(screen.getByText("TetraBoard のプレイヤーのページです。")).toBeVisible();
  await expect.element(screen.getByText(props.canonicalUrl)).toBeVisible();
});

test("ほかの人のゲストページにはゲストの札だけを出す", async () => {
  const screen = await render(PublicPlayerBand, {
    ...props,
    own: false,
    player: { ...props.player, guest: true, handle: null },
  });
  await expect.element(screen.getByText("ゲスト", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "マイページへ" })).not.toBeInTheDocument();
});
