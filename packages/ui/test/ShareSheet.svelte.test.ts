import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import ShareSheet from "../src/ShareSheet.svelte";

afterEach(() => vi.restoreAllMocks());

test("URL のコピー、失敗時の URL 欄、端末の共有がないときの X のリンクを出す", async () => {
  const url = "https://example.com/rooms/abc";
  const text = "四人将棋の相手を募集中！ブラウザですぐ遊べます。";
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("copy"));
  vi.stubGlobal("navigator", { clipboard: navigator.clipboard });
  try {
    const screen = await render(ShareSheet, {
      label: "友達を呼ぶ",
      lead: "URL を送る",
      url,
      text,
      close: vi.fn<() => void>(),
    });
    const copy = screen.getByRole("button", { name: "URL をコピー", exact: true });
    await expect.element(copy).toHaveFocus();
    await expect
      .element(screen.getByRole("button", { name: "ほかのアプリで送る" }))
      .not.toBeInTheDocument();
    const href = new URL(
      screen.getByRole("link", { name: "X で募集" }).element().getAttribute("href")!,
    );
    expect(href.origin + href.pathname).toBe("https://x.com/intent/post");
    expect(Object.fromEntries(href.searchParams)).toEqual({ text, url });

    await copy.click();
    expect(writeText).toHaveBeenCalledWith(url);
    await screen.getByRole("button", { name: "コピーしました" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("コピーできませんでした。下の URL を選んでコピーしてください。");
    const field = screen.getByRole("textbox", { name: "URL" });
    await expect.element(field).toHaveValue(url);
    const input = field.element() as HTMLInputElement;
    input.focus();
    expect(input.readOnly).toBe(true);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, url.length]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("端末の共有が返らなくても閉じられ、開き直せばまた共有できる", async () => {
  const share = vi.fn<(data: ShareData) => Promise<void>>(() => new Promise<void>(() => {}));
  vi.stubGlobal("navigator", { clipboard: navigator.clipboard, share, canShare: () => true });
  try {
    const props = {
      label: "友達を呼ぶ",
      lead: "URL を送る",
      url: "https://example.com/r",
      text: "募集",
    };
    const close = vi.fn<() => void>();
    const first = await render(ShareSheet, { ...props, close });
    const send = first.getByRole("button", { name: "ほかのアプリで送る" });
    await send.click();
    expect(share).toHaveBeenCalledOnce();
    await expect.element(send).toBeDisabled();
    const closeButton = first.getByRole("button", { name: "閉じる", exact: true });
    await expect.element(closeButton).toBeEnabled();
    await closeButton.click();
    expect(close).toHaveBeenCalledOnce();
    first.unmount();

    const second = await render(ShareSheet, { ...props, close });
    const again = second.getByRole("button", { name: "ほかのアプリで送る" });
    await expect.element(again).toBeEnabled();
    await again.click();
    expect(share).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
