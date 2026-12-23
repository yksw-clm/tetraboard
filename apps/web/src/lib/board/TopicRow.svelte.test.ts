import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import TopicRow from "./TopicRow.svelte";
import { makeTopic, now } from "./test-fixtures";

test("種類と削除の状態に合わせて題と返信の案内を表示する", async () => {
  const screen = await render(TopicRow, { topic: makeTopic(), now });
  await expect.element(screen.getByText("返信はまだ")).toBeVisible();

  await screen.rerender({
    topic: makeTopic({ kind: "match", match: { publicId: "abc", step: 0 } }),
  });
  await expect.element(screen.getByText("返信はまだ")).toBeVisible();
  await expect.element(screen.getByText("· 0手目")).toBeVisible();

  await screen.rerender({ topic: makeTopic({ kind: "tournament", title: null, author: null }) });
  await expect.element(screen.getByText("四人将棋大会の話題")).toBeVisible();
  await expect.element(screen.getByText("最初に書いてみる")).toBeVisible();

  await screen.rerender({
    topic: makeTopic({
      kind: "tournament",
      title: null,
      author: null,
      tournament: {
        number: 52,
        startsAt: now - 3_600_000,
        endsAt: now + 3_600_000,
        cancelled: false,
      },
    }),
  });
  await expect.element(screen.getByRole("link", { name: /第52回 四人将棋大会/ })).toBeVisible();
  await expect.element(screen.getByText("開催中")).toBeVisible();

  await screen.rerender({ topic: makeTopic({ deleted: true, replies: 1 }) });
  await expect.element(screen.getByText("削除された話題")).toBeVisible();
  await expect.element(screen.getByText("返信 1")).toBeVisible();
  await expect.element(screen.getByText("話題の題")).not.toBeInTheDocument();
  await expect.element(screen.getByText("書いた人")).not.toBeInTheDocument();
});
