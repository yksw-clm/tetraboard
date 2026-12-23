import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { testProfile } from "../../../test/profile";
import ProfileBand from "./ProfileBand.svelte";

test("帯は名前の設定に合った編集ボタンを出す", async () => {
  const guest = { state: "guest", id: "guest", profile: testProfile("guest") } as const;
  const screen = await render(ProfileBand, {
    account: { state: "none" },
    createdAt: null,
    total: 0,
  });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
  await screen.rerender({ account: guest });
  await expect
    .element(screen.getByRole("button", { name: "名前とアイコンを決める" }))
    .toBeVisible();
  await screen.rerender({
    account: { ...guest, profile: { ...guest.profile, name: "すずめ", nameSet: true } },
  });
  await expect.element(screen.getByRole("button", { name: "プロフィールを編集" })).toBeVisible();
});

test("ゲストには ID 欄がなく、保存に失敗しても編集を続けられる", async () => {
  await page.viewport(375, 548);
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ error: { code: "invalid_name" } }, { status: 400 }));
  try {
    const screen = await render(ProfileBand, {
      account: { state: "guest", id: "guest", profile: testProfile("guest") },
      createdAt: null,
      total: 0,
    });
    await screen.getByRole("button", { name: "名前とアイコンを決める" }).click();
    const dialog = page.getByRole("dialog", { name: "プロフィールの編集" });
    await expect.element(dialog.getByRole("textbox", { name: /ID/ })).not.toBeInTheDocument();
    await dialog.getByRole("button", { name: "アイコンを変える" }).click();
    await expect.element(dialog.getByRole("radio")).toHaveLength(6);
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect
      .element(dialog.getByRole("alert"))
      .toHaveTextContent("名前は URL や改行を含まない 1〜10 文字で入力してください。");
    await expect.element(dialog).toBeVisible();
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body).not.toHaveProperty("image");
    expect(body).not.toHaveProperty("handle");
  } finally {
    fetchMock.mockRestore();
  }
});

test("メンバーの両方が空なら書くボタンから編集でき、片方でもあれば表示を切り替える", async () => {
  const screen = await render(ProfileBand, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: testProfile("member", true),
    },
    createdAt: null,
    total: 0,
  });
  const write = screen.getByRole("button", { name: "ひとことと好きなゲームを書く" });
  await write.click();
  const dialog = screen.getByRole("dialog", { name: "プロフィールの編集" });
  await expect.element(dialog.getByRole("textbox", { name: "ひとこと" })).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await screen.rerender({ details: { message: null, favoriteGames: ["shogi"] } });
  await expect.element(write).not.toBeInTheDocument();
  await screen.rerender({ details: { message: "対局募集中", favoriteGames: [] } });
  await expect.element(screen.getByText("対局募集中")).toBeVisible();
  await expect.element(write).not.toBeInTheDocument();
});
