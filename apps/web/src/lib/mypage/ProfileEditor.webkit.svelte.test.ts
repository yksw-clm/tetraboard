import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile";
import { avatarSize } from "#lib/profile/avatars.ts";
import { checkImage } from "#lib/images/check.ts";
import { encodeAvatar } from "#lib/profile/image-bytes.ts";
import { avatarTestCanvas, selectTestImage } from "./avatar-test-image";
import ProfileEditor from "./ProfileEditor.svelte";

test("375×548 で 20 字の過去の ID が 9 回分あっても保存ボタンを押せる", async () => {
  await page.viewport(375, 548);
  await render(ProfileEditor, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: { ...testProfile("member", true), handle: "current" },
    },
    avatarUploads: "open",
    handleChange: {
      windowUsed: 0,
      totalUsed: 10,
      nextAt: null,
      pastHandles: Array.from(
        { length: 9 },
        (_, index) => `old_handle_${index.toString().padStart(9, "0")}`,
      ),
    },
    close: () => {},
  });
  const dialog = page.getByRole("dialog", { name: "プロフィールの編集" });
  await dialog.getByRole("button", { name: "アイコンを変える" }).click();
  const save = dialog.getByRole("button", { name: "保存" });
  const cancel = dialog.getByRole("button", { name: "閉じる" });
  await expect.element(save).toBeVisible();
  await expect.element(cancel).toBeVisible();
  await expect
    .poll(() => {
      const { top, bottom, left, right } = save.element().getBoundingClientRect();
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return top >= 0 && bottom <= 548 && left >= 0 && right <= 375 && save.element().contains(hit);
    })
    .toBe(true);
  expect(dialog.element().scrollHeight).toBeGreaterThan(dialog.element().clientHeight);
  dialog.element().scrollTop = dialog.element().scrollHeight;
  await expect
    .poll(() => {
      const rect = save.element().getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= 548;
    })
    .toBe(true);
});

test("375×548 の切り抜きでつまみと見本が収まり、矢印と 0 で位置を変えられる", async () => {
  await page.viewport(375, 548);
  await render(ProfileEditor, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: testProfile("member", true),
    },
    avatarUploads: "open",
    close: () => {},
  });
  await page.getByRole("button", { name: "アイコンを変える" }).click();
  await selectTestImage(document.querySelector<HTMLInputElement>('input[type="file"]')!);
  const crop = page.getByRole("dialog", { name: "画像の切り抜き" });
  const slider = crop.getByRole("slider", { name: "大きさ" });
  const preview = crop.getByText("札とチャットでの見え方");
  for (const control of [slider, preview]) {
    await expect.element(control).toBeVisible();
    const rect = control.element().getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(548);
  }
  const stage = crop.getByRole("group", { name: "切り抜く範囲" });
  (stage.element() as HTMLElement).focus();
  const canvas = stage.element().querySelector("canvas")!;
  const pixel = () => canvas.getContext("2d")!.getImageData(320, 128, 1, 1).data[0];
  const initial = pixel();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await expect.poll(pixel).toBeLessThan(initial!);
  await userEvent.keyboard("0");
  await expect.poll(pixel).toBe(initial);

  await crop.getByRole("button", { name: "決める" }).click();
  const own = page.getByRole("radio", { name: "自分の画像" });
  await expect.element(own).toBeChecked();
  const previewImage = own.element().closest("label")!.querySelector("img")!;
  await expect.poll(() => previewImage.naturalWidth).toBe(256);
  expect(previewImage.naturalHeight).toBe(256);
});

test("canvas から作った透過画像を整えるとサーバーの検査を通る", async () => {
  const canvas = avatarTestCanvas(256, 256);
  canvas.getContext("2d")!.clearRect(0, 0, 12, 12);
  const result = await encodeAvatar(canvas);
  expect(result).toBeTypeOf("object");
  if (typeof result === "string") throw new Error(result);
  const checked = checkImage(new Uint8Array(await result.blob.arrayBuffer()), avatarSize);
  expect(checked).not.toBeNull();
  expect(result.blob.type).toBe(`image/${checked?.format}`);
});
