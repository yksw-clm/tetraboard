import { createRawSnippet } from "svelte";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Tabs from "./Tabs.svelte";

const panel = (text: string) => createRawSnippet(() => ({ render: () => `<p>${text}</p>` }));

test("押したタブと矢印のキーで中身を切り替える", async () => {
  const screen = await render(Tabs, {
    label: "情報",
    tabs: [
      { label: "チャット", panel: panel("チャットの中身") },
      { label: "棋譜", panel: panel("棋譜の中身") },
    ],
  });
  const chat = screen.getByRole("tab", { name: "チャット" });
  const record = screen.getByRole("tab", { name: "棋譜" });
  await expect.element(chat).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("tabpanel")).toHaveTextContent("チャットの中身");

  await record.click();
  await expect.element(record).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("tabpanel")).toHaveTextContent("棋譜の中身");

  await userEvent.keyboard("{ArrowRight}");
  await expect.element(chat).toHaveAttribute("aria-selected", "true");
  await expect.element(chat).toHaveFocus();
  await expect.element(screen.getByRole("tabpanel")).toHaveTextContent("チャットの中身");
});
