import type { ChatMessage } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { avatarPresets } from "#lib/profile/avatars.ts";
import type { PlayerProfile } from "#lib/profile/players.ts";
import ChatPanel from "./ChatPanel.svelte";
import ChatToast from "./ChatToast.svelte";

const own: ChatMessage = {
  id: "own",
  playerId: "player0000",
  seat: 0,
  kind: "text",
  text: "わたしの発言",
  sentAt: 123,
};
const other: ChatMessage = {
  id: "other",
  playerId: "player0001",
  seat: 1,
  kind: "stamp",
  stamp: "nice",
  sentAt: 456,
};

test("自分の発言を色で分け、他人の発言だけを通報できる", async () => {
  const report = vi.fn<(message: ChatMessage) => void>();
  const screen = await render(ChatPanel, {
    messages: [own, other],
    playerId: own.playerId,
    ready: true,
    seated: true,
    report,
  });
  expect(screen.container.querySelector(".own")?.textContent).toContain(own.text);
  await expect
    .element(screen.getByRole("button", { name: "ゲスト0000の発言を通報" }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "ゲスト0001の発言を通報" }).click();
  expect(report).toHaveBeenCalledWith(other);
});

test("観戦者には入力欄がなく、着席者は送ると入力欄が空になる", async () => {
  const chat = vi.fn<(text: string) => boolean>(() => true);
  const screen = await render(ChatPanel, {
    messages: [],
    ready: true,
    seated: false,
    report: vi.fn<(message: ChatMessage) => void>(),
    chat,
  });
  const input = screen.getByRole("textbox", { name: "メッセージ" });
  await expect.element(input).not.toBeInTheDocument();
  await screen.rerender({ seated: true });
  await input.fill(" こんにちは ");
  await screen.getByRole("button", { name: "送信" }).click();
  expect(chat).toHaveBeenCalledWith("こんにちは");
  await expect.element(input).toHaveValue("");
});

test("チャットのログには金の枠を出し、名前に Premium を添えない", async () => {
  const screen = await render(ChatPanel, {
    messages: [own],
    players: new Map<string, PlayerProfile>([
      [
        own.playerId,
        {
          name: "花子",
          avatar: { kind: "preset", id: avatarPresets[0].id },
          handle: null,
          deleted: false,
          premium: true,
        },
      ],
    ]),
    ready: true,
    seated: false,
    report: vi.fn<(message: ChatMessage) => void>(),
  });
  const row = screen.getByRole("list", { name: "チャットのログ" }).getByRole("listitem");
  await expect.element(row.getByRole("button", { name: "花子の発言を通報" })).toBeInTheDocument();
  expect(row.element().textContent).not.toContain("Premium");
  expect(row.element().querySelector(".avatar .ring")).not.toBeNull();
});

test("新着に送り手とスタンプを出し、押すとチャットを開く", async () => {
  const open = vi.fn<() => void>();
  const screen = await render(ChatToast, { message: other, open });
  const button = screen.getByRole("button", { name: "チャットを開く: ゲスト0001 👍 いいね！" });
  await expect.element(button).toHaveTextContent("ゲスト0001 👍 いいね！");
  await button.click();
  expect(open).toHaveBeenCalledOnce();
});
