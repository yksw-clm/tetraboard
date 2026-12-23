import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { hasSeenTutorial, markTutorialSeen } from "#lib/tutorial/seen.ts";
import { requestTutorial } from "#lib/tutorial/request.ts";
import { startMatch, type PracticeGame } from "./match";
import { defaultOptions } from "./options";
import { clearPractice, encodeMatch, requestStart } from "./storage";
import { rules as fourShogi } from "./rules/four-shogi";
import PracticeView from "./PracticeView.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際の画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const rules = fourShogi as unknown as PracticeGame;

const game = lobbyGame("four-shogi")!;
const props = { game, rules, player: { name: "ゲスト" } };
const saveKey = "tetraboard:practice:four-shogi";

function saveUnplayedMatch() {
  // 席順は南、西、北、東のままにし、南を自分の席にする。
  let draw = 0;
  const match = startMatch(rules, game, defaultOptions(game), {
    now: Date.now(),
    random: () => (draw++ < 3 ? 0.99 : 0),
  });
  sessionStorage.setItem(saveKey, encodeMatch(match));
}

afterEach(() => {
  clearPractice(game.id);
  localStorage.removeItem("tetraboard:tutorial:four-shogi");
  sessionStorage.removeItem(`${saveKey}:tutorial`);
});

test("初回だけ自動で始まり、再び開くと練習になる", async () => {
  const first = await render(PracticeView, props);
  await expect.element(first.getByText("駒を動かす")).toBeVisible();
  expect(hasSeenTutorial()).toBe(true);
  expect(sessionStorage.getItem(saveKey)).toBeNull();
  await first.unmount();

  const second = await render(PracticeView, props);
  await expect.element(second.getByRole("button", { name: "投了" })).toBeVisible();
  await expect.element(second.getByText("駒を動かす")).not.toBeInTheDocument();
});

test("飛ばすとロビーから選んだ強さで練習を始める", async () => {
  const options = { ...defaultOptions(game), level: game.practice.levels.at(-1)! };
  requestStart(game.id, options);
  const screen = await render(PracticeView, props);
  const skip = screen.getByRole("button", { name: "飛ばす" });
  await expect.element(skip).toBeVisible();
  expect(sessionStorage.getItem(`${saveKey}:start`)).not.toBeNull();
  await skip.click();
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeVisible();
  expect(JSON.parse(sessionStorage.getItem(saveKey)!).options).toEqual(options);
});

test("途中の対局を続け、指したあとにメニューから開く場合は確かめる", async () => {
  await page.viewport(390, 664);
  saveUnplayedMatch();
  const screen = await render(PracticeView, props);
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeVisible();
  expect(hasSeenTutorial()).toBe(false);
  await screen.getByRole("button", { name: /^E7 / }).click();
  await screen.getByRole("button", { name: "E6", exact: true }).click();
  await screen.getByRole("button", { name: "メニュー" }).click();
  await screen.getByRole("button", { name: "動かし方を教わる" }).click();
  const dialog = screen.getByRole("dialog", { name: "動かし方を教わりますか？" });
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "教わる", exact: true }).click();
  await expect.element(screen.getByText("駒を動かす")).toBeVisible();
  expect(sessionStorage.getItem(saveKey)).toBeNull();
});

test("ルールのシートから、まだ指していなければそのまま教わる", async () => {
  await page.viewport(390, 664);
  saveUnplayedMatch();
  const screen = await render(PracticeView, props);
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeVisible();
  await screen.getByRole("button", { name: "メニュー" }).click();
  await screen.getByRole("button", { name: "ルールと遊び方", exact: true }).click();
  await screen.getByRole("button", { name: "始める", exact: true }).click();
  await expect.element(screen.getByText("駒を動かす")).toBeVisible();
  await expect
    .element(screen.getByRole("dialog", { name: "動かし方を教わりますか？" }))
    .not.toBeInTheDocument();
});

test("ルールのページの要求は見た印や途中の対局より優先し、一度で消える", async () => {
  saveUnplayedMatch();
  markTutorialSeen();
  requestTutorial();
  const screen = await render(PracticeView, props);
  await expect.element(screen.getByText("駒を動かす")).toBeVisible();
  expect(sessionStorage.getItem(saveKey)).toBeNull();
  expect(sessionStorage.getItem(`${saveKey}:tutorial`)).toBeNull();
});
