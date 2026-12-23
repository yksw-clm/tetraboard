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

test("カバーのある人は、読む前、読めたあと、読めなかったときで帯の高さと並びを変えない", async () => {
  const screen = await render(PublicPlayerBand, { ...props, cover: "cover-test" });
  const heading = screen.getByRole("heading", { name });
  const share = screen.getByRole("button", { name: "共有" });
  const handle = screen.getByText("@clover_4");
  const image = screen.container.querySelector<HTMLImageElement>("img[fetchpriority=high]")!;
  expect(image.getAttribute("src")).toBe("/api/images/covers/cover-test");
  expect(image.getAttribute("width")).toBe("1500");
  expect(image.getAttribute("height")).toBe("500");
  const layout = () =>
    [share.element(), heading.element(), image].map((node) => {
      const { top, left, height } = node.getBoundingClientRect();
      return [top, left, height];
    });

  // 読む前から、ボタンは右上、名前は下。
  const before = layout();
  const button = share.element().getBoundingClientRect();
  const title = heading.element().getBoundingClientRect();
  expect(button.bottom).toBeLessThan(title.top);
  expect(button.left).toBeGreaterThan(title.left);
  expect(getComputedStyle(image).opacity).toBe("0");
  // カバーの上では、名前、@ID、日付をどれも白にする。
  for (const node of [heading.element(), handle.element()]) {
    expect(getComputedStyle(node).color).toBe("rgb(255, 255, 255)");
  }

  image.src = document.createElement("canvas").toDataURL();
  await expect.poll(() => getComputedStyle(image).opacity).toBe("1");
  expect(layout()).toEqual(before);

  image.src = "data:image/png,broken";
  await expect.poll(() => getComputedStyle(image).opacity).toBe("0");
  expect(layout()).toEqual(before);
});

test("ひとことを @ID と日付の間に出し、未設定やゲストなら省く", async () => {
  const message = "対局募集中";
  const screen = await render(PublicPlayerBand, { ...props, message });
  const bubble = screen.getByText(message, { exact: true });
  await expect.element(bubble).toBeVisible();
  expect(bubble.element().previousElementSibling?.textContent).toBe("@clover_4");
  expect(bubble.element().nextElementSibling?.textContent).toContain("3局");
  await screen.rerender({ message: null });
  await expect.element(bubble).not.toBeInTheDocument();
  await screen.rerender({ message, player: { ...props.player, guest: true } });
  await expect.element(bubble).not.toBeInTheDocument();
});
