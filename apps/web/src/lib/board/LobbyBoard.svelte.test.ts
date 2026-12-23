import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import LobbyBoard from "./LobbyBoard.svelte";
import { makeTopic, now } from "./test-fixtures";

test("話題の数に合わせて、一覧と話題を作る入口を出し分ける", async () => {
  const topics = [1, 2, 3].map((number) =>
    makeTopic({ number, title: `話題 ${number}`, replies: 1, lastPostAt: now }),
  );
  const screen = await render(LobbyBoard, { topics, now });
  await expect.element(screen.getByRole("heading", { name: "掲示板" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "すべて見る ›" }))
    .toHaveAttribute("href", "/board");
  await expect
    .element(screen.getByRole("link", { name: /話題 3/ }))
    .toHaveAttribute("href", "/board/3");
  await expect.element(screen.getByRole("link", { name: "話題を作る ›" })).not.toBeInTheDocument();

  await screen.rerender({ topics: topics.slice(0, 1) });
  await expect
    .element(screen.getByRole("link", { name: "話題を作る ›" }))
    .toHaveAttribute("href", "/board/new");

  await screen.rerender({ topics: [] });
  await expect.element(screen.getByRole("list")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("link", { name: "すべて見る ›" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "掲示板で話題を作ってみませんか ›" }))
    .toHaveAttribute("href", "/board/new");
});
