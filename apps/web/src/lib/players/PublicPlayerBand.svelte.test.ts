import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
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
  expect(screen.getByRole("heading", { name }).element().closest(".band")).not.toBeNull();
  expect(screen.container.querySelector("img[fetchpriority=high]")).toBeNull();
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

test("カバーの読み込みでボタンが右上へ移り、画像エラーで緑の帯に戻る", async () => {
  const screen = await render(PublicPlayerBand, { ...props, cover: "cover-test" });
  const heading = screen.getByRole("heading", { name });
  const share = screen.getByRole("button", { name: "共有" });
  const image = screen.container.querySelector<HTMLImageElement>("img[fetchpriority=high]")!;
  expect(image.getAttribute("src")).toBe("/api/images/covers/cover-test");
  expect(image.getAttribute("width")).toBe("1500");
  expect(image.getAttribute("height")).toBe("500");
  expect(heading.element().closest(".band")).not.toBeNull();

  const canvas = document.createElement("canvas");
  image.src = canvas.toDataURL();
  await expect.poll(() => image.getBoundingClientRect().height).toBeGreaterThan(0);
  const button = share.element().getBoundingClientRect();
  const title = heading.element().getBoundingClientRect();
  expect(button.bottom).toBeLessThan(title.top);
  expect(button.left).toBeGreaterThan(title.left);

  image.src = "data:image/png,broken";
  await expect.poll(() => heading.element().closest(".band")).not.toBeNull();
  expect(share.element().getBoundingClientRect().top).toBeGreaterThan(
    heading.element().getBoundingClientRect().bottom,
  );
});
