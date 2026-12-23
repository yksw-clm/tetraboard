import { autoAvatar } from "#lib/profile/avatars.ts";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import ResultSheet from "./ResultSheet.svelte";
import type { Chair } from "./presentation";

const chairs: Chair[] = [
  {
    kind: "other",
    connected: true,
    avatar: { kind: "preset", id: autoAvatar("1") },
    name: "ゲスト1",
    host: true,
  },
  {
    kind: "other",
    connected: true,
    avatar: { kind: "preset", id: autoAvatar("2") },
    name: "ゲスト2",
    host: false,
  },
];

test.each([
  { ownSeat: 0, draw: false, heading: "勝ち", results: ["勝ち", "負け"] },
  { ownSeat: 1, draw: false, heading: "負け", results: ["勝ち", "負け"] },
  { ownSeat: 1, draw: true, heading: "引き分け", results: ["引き分け", "引き分け"] },
  { ownSeat: null, draw: false, heading: null, results: ["勝ち", "負け"] },
])(
  "2 人用の結果を表示する（ownSeat=$ownSeat, draw=$draw）",
  async ({ ownSeat, draw, heading, results }) => {
    const screen = await render(ResultSheet, {
      closed: false,
      keyboard: false,
      outcome: {
        detail: null,
        placements: [
          { seat: 0, rank: 1 },
          { seat: 1, rank: draw ? 1 : 2 },
        ],
      },
      reason: "対局が終わりました",
      draw,
      notes: new Map(draw ? [] : [[1, "投了"]]),
      chairs,
      ownSeat,
      close: vi.fn<() => void>(),
    });
    const dialog = screen.getByRole("dialog", { name: "対局終了" });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "閉じる" })).toBeVisible();
    const content = dialog.element();
    expect(content.querySelector(".rank")?.textContent?.trim() ?? null).toBe(heading);
    expect(content.querySelector("li b")).toBeNull();
    expect(Array.from(content.querySelectorAll("li .result"), (cell) => cell.textContent)).toEqual(
      results,
    );
    expect(content.querySelector("li:nth-child(2) .note")?.textContent).toBe(
      draw ? undefined : "投了",
    );
  },
);

test("4 人用の個人戦では順位を表示する", async () => {
  const screen = await render(ResultSheet, {
    closed: false,
    keyboard: false,
    outcome: {
      detail: null,
      placements: [{ seat: 0, rank: 3 }],
    },
    reason: "対局が終わりました",
    draw: false,
    notes: new Map(),
    chairs: [...chairs, { kind: "empty" }, { kind: "empty" }],
    ownSeat: 0,
    close: vi.fn<() => void>(),
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().querySelector(".rank")?.textContent?.replace(/\s/g, "")).toBe("3位");
});

test.each([
  { ranks: [1, 1, 1, 1], heading: "引き分け" },
  { ranks: [1, 1, 1, 4], heading: "1位" },
])(
  "4 人用の引分では全員が同じ順位のときだけ見出しを引き分けにする（$ranks）",
  async ({ ranks, heading }) => {
    const screen = await render(ResultSheet, {
      keyboard: false,
      outcome: { detail: null, placements: ranks.map((rank, seat) => ({ seat, rank })) },
      reason: "合意により引き分けです。",
      draw: true,
      notes: new Map(ranks[3] === 4 ? [[3, "詰み"]] : []),
      chairs: [...chairs, { kind: "cpu", level: 1 }, { kind: "cpu", level: 1 }],
      ownSeat: 0,
      close: vi.fn<() => void>(),
    });
    const dialog = screen.getByRole("dialog", { name: "対局終了" });
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().querySelector(".rank")?.textContent?.replace(/\s/g, "")).toBe(heading);
  },
);

test.each([false, true])("ダブルスでは勝敗をチームの行に表示する（draw=%s）", async (draw) => {
  const screen = await render(ResultSheet, {
    keyboard: false,
    outcome: {
      detail: null,
      placements: [
        { seat: 0, rank: 1, team: 0 },
        { seat: 1, rank: 1, team: 0 },
        { seat: 2, rank: draw ? 1 : 2, team: 1 },
        { seat: 3, rank: draw ? 1 : 2, team: 1 },
      ],
    },
    reason: "対局が終わりました",
    draw,
    notes: new Map([[3, "投了"]]),
    teams: new Map([
      [0, { label: "黒・赤" }],
      [1, { label: "白・青" }],
    ]),
    chairs: [...chairs, { kind: "cpu", level: 1 }, { kind: "cpu", level: 1 }],
    ownSeat: 0,
    close: vi.fn<() => void>(),
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  const content = dialog.element();
  expect(
    Array.from(content.querySelectorAll("li.team .result"), (cell) => cell.textContent),
  ).toEqual(draw ? ["引き分け", "引き分け"] : ["勝ち", "負け"]);
  expect(
    Array.from(content.querySelectorAll("li:not(.team) .result"), (cell) => cell.textContent),
  ).toEqual(["", "", "", "投了"]);
});

test("結果に全幅の閉じるボタンを出す", async () => {
  const close = vi.fn<() => void>();
  const screen = await render(ResultSheet, {
    keyboard: false,
    outcome: {
      detail: null,
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
    },
    reason: "対局が終わりました",
    draw: false,
    notes: new Map(),
    chairs,
    ownSeat: 0,
    close,
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  const button = dialog.getByRole("button", { name: "閉じる" });
  expect(button.element().getBoundingClientRect().width).toBeCloseTo(
    button.element().parentElement!.getBoundingClientRect().width,
  );
  await button.click();
  expect(close).toHaveBeenCalledOnce();
});

test.each(["same-tab", "new-tab"] as const)(
  "結果の相手のメニューから公開ページを開く（%s）",
  async (playerLinks) => {
    const screen = await render(ResultSheet, {
      keyboard: false,
      playerLinks,
      outcome: {
        detail: null,
        placements: [
          { seat: 0, rank: 1 },
          { seat: 1, rank: 2 },
        ],
      },
      reason: "対局が終わりました",
      draw: false,
      notes: new Map(),
      chairs: [
        {
          kind: "self",
          accountId: "player01",
          name: "ゲスト1",
          host: true,
          avatar: { kind: "preset", id: autoAvatar("1") },
          connected: true,
        },
        {
          kind: "other",
          accountId: "player02",
          name: "ゲスト2",
          host: false,
          avatar: { kind: "preset", id: autoAvatar("2") },
          connected: true,
        },
      ],
      ownSeat: 0,
      close: vi.fn<() => void>(),
    });
    await expect.element(screen.getByRole("button", { name: "ゲスト1" })).not.toBeInTheDocument();
    await screen.getByText("ゲスト1", { exact: true }).click();
    await expect.element(screen.getByRole("group", { name: "プレイヤー" })).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "ゲスト2" }).click();
    const link = screen.getByRole("link", { name: "プレイヤーページを見る" });
    await expect.element(link).toHaveAttribute("href", "/users/player02");
    expect(link.element().getAttribute("target")).toBe(playerLinks === "new-tab" ? "_blank" : null);
    expect(link.element().getAttribute("rel")).toBe(playerLinks === "new-tab" ? "noopener" : null);
  },
);

test("ゲストには「閉じる」の下にログインの案内を出し、ボタンは「閉じる」だけにする", async () => {
  const props = {
    closed: false,
    keyboard: false,
    outcome: {
      detail: null,
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
    },
    reason: "対局が終わりました",
    draw: false,
    notes: new Map(),
    chairs,
    ownSeat: 0,
    close: vi.fn<() => void>(),
  };
  const screen = await render(ResultSheet, {
    ...props,
    loginHref: "/login?returnTo=%2Frooms%2Fjyxedzgcnr",
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect
    .element(dialog.getByRole("link", { name: "ログインして記録を残す" }))
    .toHaveAttribute("href", "/login?returnTo=%2Frooms%2Fjyxedzgcnr");
  expect(dialog.element().querySelectorAll("button")).toHaveLength(1);
  await screen.rerender({ ...props, loginHref: undefined });
  await expect
    .element(dialog.getByRole("link", { name: "ログインして記録を残す" }))
    .not.toBeInTheDocument();
});

test.each([
  { ownSeat: 0, open: true, label: "次の対局へ" },
  { ownSeat: 0, open: false, label: "大会のページへ" },
  { ownSeat: null, open: true, label: null },
])("大会の結果で次の移動先を出す（$label）", async ({ ownSeat, open, label }) => {
  const screen = await render(ResultSheet, {
    keyboard: false,
    outcome: { detail: null, placements: [{ seat: 0, rank: 1 }] },
    reason: "対局が終わりました",
    draw: false,
    notes: new Map(),
    chairs,
    ownSeat,
    close: vi.fn<() => void>(),
    tournament: {
      tournamentId: "tournament-id",
      endsAt: Date.now() + (open ? 10 : 4) * 60_000,
      startDeadline: null,
      aborted: false,
      saved: true,
      youReplaced: false,
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  const action = dialog.element().querySelector(".actions a");
  expect(action?.textContent?.trim() ?? null).toBe(label);
  expect(action?.getAttribute("href") ?? null).toBe(
    label ? "/tournaments/next/tournament-id" : null,
  );
  expect(dialog.element().textContent).toContain(
    open
      ? "対局が終わりました"
      : "このあとは対局を始めません。指している対局が終わると、結果が決まります。",
  );
  expect(dialog.element().textContent?.includes("このあとは対局を始めません。")).toBe(!open);
});
