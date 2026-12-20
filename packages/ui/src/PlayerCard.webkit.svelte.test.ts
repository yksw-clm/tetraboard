import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "./tokens.css";
import PlayerCard from "./PlayerCard.svelte";

test("ホストの王冠はアバターの上に重なり、札とアバターの高さを変えない", async () => {
  const screen = await render(PlayerCard, { name: "ゲスト", host: false });
  const avatar = document.querySelector(".avatar")!;
  const card = avatar.parentElement!;
  const beforeAvatar = avatar.getBoundingClientRect();
  const beforeCard = card.getBoundingClientRect();
  await screen.rerender({ host: true });
  const crown = screen.getByRole("img", { name: "ホスト" });
  await expect.element(crown).toBeVisible();
  const crownBox = crown.element().getBoundingClientRect();
  const afterAvatar = avatar.getBoundingClientRect();
  expect(afterAvatar.height).toBe(beforeAvatar.height);
  expect(card.getBoundingClientRect().height).toBe(beforeCard.height);
  expect(crownBox.x + crownBox.width / 2).toBeCloseTo(afterAvatar.x + afterAvatar.width / 2);
  expect(crownBox.y + crownBox.height / 2).toBeCloseTo(afterAvatar.y);
  expect(crownBox.bottom).toBeGreaterThan(afterAvatar.y);
});
