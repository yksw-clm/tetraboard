import { createRawSnippet } from "svelte";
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

const centerX = (box: DOMRect) => box.x + box.width / 2;
const centerY = (box: DOMRect) => box.y + box.height / 2;

test("30px のアバターでも右下の接続の丸と下中央の席の印が重ならない", async () => {
  const badge = createRawSnippet(() => ({ render: () => '<span aria-hidden="true"></span>' }));
  const screen = await render(PlayerCard, { name: "ゲスト", badge, connection: "online" });
  const avatar = document.querySelector<HTMLElement>(".avatar")!;
  avatar.style.setProperty("--avatar-size", "30px");
  const presence = screen.getByRole("img", { name: "接続中" });
  await expect.element(presence).toBeVisible();
  const face = avatar.getBoundingClientRect();
  const dot = presence.element().getBoundingClientRect();
  const mark = avatar.querySelector(".badge")!.getBoundingClientRect();

  expect(face.width).toBe(30);
  expect(dot.width).toBe(10);
  expect(dot.right).toBeGreaterThan(face.right);
  expect(dot.bottom).toBeGreaterThan(face.bottom);
  expect(Math.abs(centerX(mark) - centerX(face))).toBeLessThan(1);
  expect(mark.bottom).toBeGreaterThan(face.bottom);
  expect(mark.width).toBeLessThanOrEqual(face.width * 0.55);
  expect(Math.hypot(centerX(dot) - centerX(mark), centerY(dot) - centerY(mark))).toBeGreaterThan(
    (dot.width + mark.width) / 2,
  );
  await screen.rerender({ connection: "offline" });
  await expect.element(screen.getByRole("img", { name: "切断中" })).toBeVisible();
  await screen.rerender({ cpu: "ふつう" });
  await expect.element(screen.getByRole("img", { name: "切断中" })).not.toBeInTheDocument();
});

test("準備完了の印は札の右上にあり、接続の丸と王冠に重ならない", async () => {
  const screen = await render(PlayerCard, {
    name: "ゲスト",
    host: true,
    connection: "online",
    ready: true,
  });
  const badge = screen.getByRole("img", { name: "準備完了" });
  await expect.element(badge).toBeVisible();
  const box = badge.element().getBoundingClientRect();
  const card = badge.element().parentElement!.getBoundingClientRect();
  expect(box.width).toBe(20);
  expect(box.top).toBeLessThan(card.top);
  expect(box.right).toBeGreaterThan(card.right);
  for (const name of ["ホスト", "接続中"]) {
    const other = screen.getByRole("img", { name }).element().getBoundingClientRect();
    expect(other.right).toBeLessThan(box.left);
  }
});

test("Premium の読み上げを名前の後に入れ、札と枠の間隔を空ける", async () => {
  const screen = await render(PlayerCard, { name: "四つ葉", premium: true });
  const avatar = screen.container.querySelector<HTMLElement>(".avatar")!;
  avatar.style.setProperty("--avatar-size", "30px");
  const ring = avatar.querySelector(".ring")!.getBoundingClientRect();
  const card = avatar.parentElement!.getBoundingClientRect();

  expect(screen.container.querySelector(".name")?.textContent?.trim()).toMatch(
    /^四つ葉\s*（Premium）$/,
  );
  expect(ring.left - card.left).toBeGreaterThanOrEqual(1);
});

test("狭い札で引分の印の読み上げを変えても時計がはみ出さない", async () => {
  const screen = await render(PlayerCard, {
    name: "とても長い名前の四人将棋プレイヤー",
    note: "引分",
    clock: "10:00",
  });
  const card = screen.container.querySelector<HTMLElement>(".card")!;
  card.style.width = "170px";
  card.style.boxSizing = "border-box";
  const chip = card.querySelector(".chip.note")!;
  const initialWidth = chip.getBoundingClientRect().width;

  await screen.rerender({ noteSpoken: "引分を提案中" });
  const label = screen.getByText("引分", { exact: true });
  await expect.element(label).toBeVisible();
  expect(label.element().getAttribute("aria-hidden")).toBe("true");
  const spoken = screen.getByText("引分を提案中", { exact: true }).element();
  expect(spoken.closest('[aria-hidden="true"]')).toBeNull();
  expect(getComputedStyle(spoken).clipPath).toBe("inset(50%)");
  expect(chip.getBoundingClientRect().width).toBe(initialWidth);

  const range = document.createRange();
  range.selectNodeContents(screen.getByText("10:00", { exact: true }).element());
  const style = getComputedStyle(card);
  const innerRight =
    card.getBoundingClientRect().right -
    parseFloat(style.paddingRight) -
    parseFloat(style.borderRightWidth);
  expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(innerRight + 0.5);
});
