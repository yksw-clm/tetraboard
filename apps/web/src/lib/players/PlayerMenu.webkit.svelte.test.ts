import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import PlayerMenu from "./PlayerMenu.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("375px の画面の左側にある札から開いたメニューがはみ出さない", async () => {
  await page.viewport(375, 548);
  const screen = await render(PlayerMenu, {
    accountId: "player01",
    name: "四つ葉",
    avatar: { kind: "preset", id: autoAvatar("player01") },
    side: "below",
    newTab: true,
  });
  screen.container.setAttribute(
    "style",
    "position:absolute; top:80px; left:12px; width:172px; height:40px",
  );
  await screen.getByRole("button", { name: "四つ葉" }).click();
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(menu).toBeVisible();
  const bounds = menu.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(375);
  expect(bounds.top).toBeGreaterThan(120);
  expect(bounds.bottom).toBeLessThanOrEqual(548);
});

test("1280px の画面で、結果のダイアログのように切り取る枠の中で開いたメニューが枠からはみ出さない", async () => {
  await page.viewport(1280, 800);
  const frame = document.createElement("div");
  frame.setAttribute(
    "style",
    "position:absolute; top:100px; left:440px; width:400px; height:500px; overflow:auto",
  );
  document.body.appendChild(frame);
  const screen = await render(PlayerMenu, {
    accountId: "player02",
    name: "まったり指す人",
    avatar: { kind: "preset", id: autoAvatar("player02") },
    side: "above",
    newTab: true,
  });
  // 名前の欄（札の行）を枠の左寄りに置き、枠より左に開きそうな位置にする。
  screen.container.setAttribute(
    "style",
    "position:absolute; top:400px; left:24px; width:120px; height:40px",
  );
  frame.appendChild(screen.container);
  await screen.getByRole("button", { name: "まったり指す人" }).click();
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(menu).toBeVisible();
  const bounds = menu.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(440);
  expect(bounds.right).toBeLessThanOrEqual(840);
  frame.remove();
});

test("メニューはひとことを @ID の下に全文で出し、空や CPU なら省く", async () => {
  await page.viewport(375, 548);
  const message = "四人リバーシの対局を募集中です。よろしくお願いします！";
  const screen = await render(PlayerMenu, {
    accountId: "player03",
    name: "四つ葉",
    handle: "clover",
    message,
    side: "below",
    newTab: false,
  });
  screen.container.setAttribute(
    "style",
    "position:absolute; top:80px; left:12px; width:172px; height:40px",
  );
  await screen.getByRole("button", { name: "四つ葉" }).click();
  const note = screen.getByText(message, { exact: true });
  await expect.element(note).toBeVisible();
  expect(note.element().previousElementSibling?.textContent).toContain("@clover");
  await screen.rerender({ message: "" });
  await expect.element(note).not.toBeInTheDocument();
  await screen.rerender({ message, cpu: "CPU" });
  await expect.element(note).not.toBeInTheDocument();
});
