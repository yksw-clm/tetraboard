import { expect, test } from "vitest";
import { overrideTabTitle } from "./tab-title.ts";

test("head の変更に追従して上書きを保ち、最新の名前に戻す", async () => {
  const original = document.title;
  document.title = "最初のページ";
  const title = overrideTabTitle((base) => `知らせ｜${base}`);
  try {
    expect(document.title).toBe("知らせ｜最初のページ");
    document.querySelector("title")!.textContent = "次のページ";
    await expect.poll(() => document.title).toBe("知らせ｜次のページ");
    title.update((base) => `新しい知らせ｜${base}`);
    expect(document.title).toBe("新しい知らせ｜次のページ");
    title.clear();
    expect(document.title).toBe("次のページ");
  } finally {
    title.clear();
    document.title = original;
  }
});

test("新しい上書きが前の上書きに置き換わる", () => {
  const original = document.title;
  document.title = "元のページ";
  const first = overrideTabTitle((base) => `最初｜${base}`);
  const second = overrideTabTitle((base) => `次｜${base}`);
  try {
    first.clear();
    expect(document.title).toBe("次｜元のページ");
    document.title = "移動先";
    second.clear();
    expect(document.title).toBe("移動先");
  } finally {
    second.clear();
    document.title = original;
  }
});
