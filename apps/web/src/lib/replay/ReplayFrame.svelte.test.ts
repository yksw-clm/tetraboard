import { fourShogi } from "@tetraboard/four-shogi";
import { thirdAttackKifu } from "../../../../../packages/four-shogi/test/third-attack-moves.ts";
import { gameEntry } from "#lib/games/index.ts";
import { gameRules } from "#lib/games/rules.ts";
import { startAdvantage } from "#lib/advantage/client.ts";
import { premiumInfoPath } from "#lib/premium/paths.ts";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import ReplayView from "./ReplayView.svelte";
import { replaySteps } from "./frames";
import ReplayFrame from "./ReplayFrame.svelte";
import { replayLayout } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

vi.mock("#lib/advantage/client.ts", { spy: true });

test("手の一覧をキーボードで開き、選択や帯の操作では閉じず、Esc と帯の外を押すと閉じる", async () => {
  await page.viewport(375, 548);
  const { view, snapshot } = replayLayout(2);
  const go = vi.fn<(step: number) => void>();
  const moves = [
    { mark: "", text: "開始", move: false },
    ...Array.from({ length: 20 }, () => ({ mark: "黒", text: "D3", move: true })),
  ];
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 10,
    last: 20,
    go,
    moves,
  });
  const toggle = screen.getByRole("button", { name: "手の一覧（10 / 20 手）" });
  const popup = screen.getByRole("region", { name: "手の一覧" });

  (toggle.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  const current = popup.getByRole("button", { name: "10 黒D3", exact: true });
  await expect.element(current).toHaveFocus();
  const frame = popup.element().getBoundingClientRect();
  const row = current.element().getBoundingClientRect();
  expect(Math.abs((row.top + row.bottom - frame.top - frame.bottom) / 2)).toBeLessThan(2);
  await userEvent.keyboard("{ArrowLeft}");
  expect(go).toHaveBeenLastCalledWith(9);

  await popup.getByRole("button", { name: "11 黒D3", exact: true }).click();
  expect(go).toHaveBeenLastCalledWith(11);
  await expect.element(popup).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggle).toHaveFocus();

  await toggle.click();
  await expect.element(popup).toBeVisible();
  await screen.getByRole("button", { name: "1 手戻る" }).click();
  expect(go).toHaveBeenLastCalledWith(9);
  await expect.element(popup).toBeVisible();

  await userEvent.click(screen.container.querySelector(".board")!, { position: { x: 4, y: 4 } });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
});

test("スマホでは形勢と手の一覧を切り替え、Esc で閉じる", async () => {
  await page.viewport(375, 548);
  const { view, snapshot } = replayLayout(2);
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 0,
    last: 0,
    go: vi.fn<(step: number) => void>(),
    moves: [{ mark: "", text: "開始", move: false }],
    advantage: { access: "entry", steps: [] },
  });
  const list = screen.getByRole("button", { name: /^手の一覧/ });
  const toggle = screen.getByRole("button", { name: "形勢", exact: true });
  const board = screen.container.querySelector(".board")!;
  const controls = screen.container.querySelector(".status")!;
  const boardBefore = board.getBoundingClientRect().toJSON();
  const controlsBefore = controls.getBoundingClientRect().toJSON();
  await list.click();
  await toggle.click();
  await expect.element(list).toHaveAttribute("aria-expanded", "false");
  const popup = screen.getByRole("region", { name: "形勢" });
  await expect.element(popup.getByText("形勢は Premium 限定です。")).toBeVisible();
  await expect.element(popup.getByText("画面は見本です。")).toBeVisible();
  const preview = popup.element().querySelector<HTMLElement>(".preview")!;
  const message = popup.element().querySelector<HTMLElement>(".message")!;
  expect(preview.getAttribute("aria-hidden")).toBe("true");
  expect(preview.inert).toBe(true);
  expect(preview.querySelector("svg")?.getBoundingClientRect().height).toBe(56);
  await expect.element(popup.getByRole("img")).not.toBeInTheDocument();
  const previewBox = preview.getBoundingClientRect();
  const messageBox = message.getBoundingClientRect();
  expect(messageBox.right).toBeLessThanOrEqual(previewBox.left);
  expect(previewBox.height).toBe(56);
  expect(preview.querySelector(".heading")).toBeNull();
  expect(messageBox.top).toBeGreaterThanOrEqual(previewBox.top);
  expect(messageBox.bottom).toBeLessThanOrEqual(previewBox.bottom);
  expect(board.getBoundingClientRect().toJSON()).toEqual(boardBefore);
  expect(controls.getBoundingClientRect().toJSON()).toEqual(controlsBefore);
  expect(controlsBefore.bottom).toBe(548);
  expect(startAdvantage).not.toHaveBeenCalled();
  await expect
    .element(popup.getByRole("link", { name: "Premium について" }))
    .toHaveAttribute("href", premiumInfoPath);
  await list.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  (toggle.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(popup.getByRole("link", { name: "Premium について" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggle).toHaveFocus();

  await screen.rerender({ advantage: { access: "graph", steps: [] } });
  await userEvent.keyboard("{Enter}");
  await expect.element(popup).toHaveFocus();
  expect(startAdvantage).toHaveBeenCalledOnce();
});

test("広い画面の形勢の見本は 140px の線と説明を出す", async () => {
  await page.viewport(1280, 800);
  const { view, snapshot } = replayLayout(2);
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 0,
    last: 0,
    go: () => {},
    moves: [{ mark: "", text: "開始", move: false }],
    advantage: { access: "entry", steps: [] },
  });
  await screen.getByRole("tab", { name: "形勢" }).click();
  const panel = screen.getByRole("tabpanel", { name: "形勢" });
  await expect.element(panel.getByText("形勢のグラフは Premium で見られます。")).toBeVisible();
  await expect.element(panel.getByText("手ごとの形勢を線で見られます。")).toBeVisible();
  await expect.element(panel.getByText("画面は見本です。")).toBeVisible();
  await expect
    .element(panel.getByRole("heading", { name: "大きく動いた手" }))
    .not.toBeInTheDocument();
  const preview = panel.element().querySelector<HTMLElement>(".preview")!;
  expect(preview.textContent).toContain("黒から見た終わりの石の差");
  expect(preview.querySelector("svg")?.getBoundingClientRect().height).toBe(140);
  const message = panel.element().querySelector<HTMLElement>(".message")!;
  expect(message.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    preview.getBoundingClientRect().bottom,
  );
});

test.each([375, 1200])("四人将棋の棋譜の帯に三人攻撃ありを表示する（幅 %i）", async (width) => {
  await page.viewport(width, 548);
  const { settings, events, state } = thirdAttackKifu();
  const rules = gameRules(fourShogi.id)!;
  const definition = await rules.load();
  const record = {
    publicId: "0123456789",
    gameId: fourShogi.id,
    rulesVersion: fourShogi.rulesVersion,
    seatCount: 4,
    origin: "room" as const,
    startedAt: 100,
    endedAt: 100,
    viewerSeat: null,
    viewerPremium: false,
    rated: null,
    settings,
    events,
    players: Array.from({ length: 4 }, () => ({ kind: "cpu" as const, level: 1 })),
    placements: fourShogi.outcome(state)!.placements,
  };
  const steps = replaySteps(definition, rules.isAutomaticEvent, record)!;
  const screen = await render(ReplayView, {
    record,
    definition,
    steps,
    describeStep: rules.describeStep,
    start: steps.length - 1,
    component: gameEntry(fourShogi.id)!.component,
    advantageAccess: "hidden",
  });
  await expect
    .element(
      screen
        .getByRole("banner")
        .getByText(width < 1024 ? "三人攻撃あり・対局の再生" : "三人攻撃あり", { exact: true }),
    )
    .toBeVisible();
});

test("対局に参加していない人にだけゲームを遊ぶリンクを出す", async () => {
  const { view, snapshot } = replayLayout(2);
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: { snapshot, serverTime: 0 },
    step: 0,
    last: 1,
    go: vi.fn<(step: number) => void>(),
  });
  const bar = screen.getByRole("region", { name: "このゲームを遊ぶ" });
  await expect.element(bar).toBeVisible();
  await expect
    .element(bar.getByRole("link", { name: "リバーシを遊ぶ" }))
    .toHaveAttribute("href", "/games/reversi");
  await screen.rerender({ position: { snapshot: { ...snapshot, yourSeat: 0 }, serverTime: 0 } });
  await expect.element(bar).not.toBeInTheDocument();
});
