import { avatarKind, coverKind, imageContentType } from "#lib/images/kinds.ts";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile";
import { checkImage } from "#lib/images/check.ts";
import { encodePalettePng } from "#lib/profile/avatar-png.ts";
import { supportsAvatarResize } from "#lib/profile/avatar-source.ts";
import { avatarTestCanvas, selectAvatarFile, selectTestImage } from "./avatar-test-image";
import ProfileEditor from "./ProfileEditor.svelte";

test("名前と ID の入力欄の文字サイズは iOS Safari でだけ 16px を下限にする", async () => {
  await page.viewport(390, 664);
  const screen = await render(ProfileEditor, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: testProfile("member", true),
    },
    close: () => {},
  });
  const safari = CSS.supports("-webkit-touch-callout", "none");
  for (const name of ["名前", "ID"]) {
    const input = screen.getByRole("textbox", { name }).element();
    expect(getComputedStyle(input).fontSize).toBe(safari ? "16px" : "15px");
  }
});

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

test("パレット PNG を開き直すと近い色になり、透過も保たれる", async () => {
  const image = new ImageData(256, 256);
  image.data.set([40, 178, 210, 128, 180, 220, 15, 127]);
  const bitmap = await createImageBitmap(await encodePalettePng(image));
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    expect(Array.from(ctx.getImageData(0, 0, 2, 1).data)).toEqual([51, 170, 204, 255, 0, 0, 0, 0]);
  } finally {
    bitmap.close();
  }
});

async function openImagePicker() {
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
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(type))), type);
  });
}

async function saveTestAvatar(file: File, expectedType: string) {
  const send = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (input === "/api/account/images/avatars") return Response.json({ id: "new-avatar" });
    return Response.json({});
  });
  try {
    selectAvatarFile(await openImagePicker(), file);
    const crop = page.getByRole("dialog", { name: "画像の切り抜き" });
    await crop.getByRole("button", { name: "決める" }).click();
    await expect.element(page.getByRole("radio", { name: "自分の画像" })).toBeChecked();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect.poll(() => send.mock.calls.length).toBe(2);
    const [url, options] = send.mock.calls[0]!;
    expect(url).toBe("/api/account/images/avatars");
    const image = options!.body as Blob;
    const checked = checkImage(new Uint8Array(await image.arrayBuffer()), avatarKind);
    expect(checked && imageContentType(checked.format)).toBe(expectedType);
    expect(image.type).toBe(expectedType);
    return image;
  } finally {
    send.mockRestore();
  }
}

async function avatarPixels(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return context;
  } finally {
    bitmap.close();
  }
}

test.each([
  { transparent: false, fallback: "image/jpeg" },
  { transparent: true, fallback: "image/png" },
])(
  "WebKit で透明部分の有無に合わせてアイコンを書き出す ($fallback)",
  async ({ transparent, fallback }) => {
    const canvas = avatarTestCanvas(256, 256);
    if (transparent) canvas.getContext("2d")!.clearRect(0, 0, 64, 64);
    const webp = await canvasBlob(canvas, "image/webp");
    const png = await canvasBlob(canvas, "image/png");
    const image = await saveTestAvatar(
      new File([png], "avatar.png", { type: "image/png" }),
      webp.type === "image/webp" ? webp.type : fallback,
    );
    const context = await avatarPixels(image);
    expect(context.getImageData(32, 32, 1, 1).data[3]).toBe(transparent ? 0 : 255);
    expect(context.getImageData(128, 128, 1, 1).data[3]).toBe(255);
  },
);

test("EXIF の向き 6 を切り抜きに反映する", async () => {
  const canvas = avatarTestCanvas(320, 256);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f00";
  context.fillRect(0, 0, 320, 128);
  context.fillStyle = "#00f";
  context.fillRect(0, 128, 320, 128);
  const jpeg = await canvasBlob(canvas, "image/jpeg");
  // APP1 の Exif に、ビッグエンディアンの TIFF と Orientation (0x0112) を入れる。
  const orientation = Uint8Array.of(
    0xff,
    0xe1,
    0,
    34,
    0x45,
    0x78,
    0x69,
    0x66,
    0,
    0,
    0x4d,
    0x4d,
    0,
    42,
    0,
    0,
    0,
    8,
    0,
    1,
    1,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
  );
  const file = new File([jpeg.slice(0, 2), orientation, jpeg.slice(2)], "rotated.jpg", {
    type: "image/jpeg",
  });
  const webp = await canvasBlob(canvas, "image/webp");
  const image = await saveTestAvatar(file, webp.type === "image/webp" ? webp.type : "image/jpeg");
  const pixels = await avatarPixels(image);
  const left = pixels.getImageData(64, 128, 1, 1).data;
  const right = pixels.getImageData(192, 128, 1, 1).data;
  expect(left[0]).toBeLessThan(20);
  expect(left[2]).toBeGreaterThan(235);
  expect(right[0]).toBeGreaterThan(235);
  expect(right[2]).toBeLessThan(20);
});

const dimensionsError = "画像の寸法が大きすぎます。小さくしてから選んでください。";

test("4800 万画素の JPEG は縮めて開くか、寸法で断る", { timeout: 30_000 }, async () => {
  const input = await openImagePicker();
  const canvas = avatarTestCanvas(8064, 6048);
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg"));
  canvas.width = canvas.height = 1;
  expect(jpeg?.type).toBe("image/jpeg");
  const file = new File([jpeg!], "large.jpg", { type: "image/jpeg" });
  const canResize = await supportsAvatarResize();
  const decode = vi.spyOn(globalThis, "createImageBitmap");
  try {
    selectAvatarFile(input, file);
    const expected = canResize
      ? page.getByRole("dialog", { name: "画像の切り抜き" })
      : page.getByRole("alert").filter({ hasText: dimensionsError });
    await expect.element(expected).toBeVisible();
    expect(decode).toHaveBeenCalledTimes(canResize ? 1 : 0);

    const bitmap = await decode.mock.results[0]?.value;
    const shortSide = bitmap && Math.min(bitmap.width, bitmap.height);
    expect(shortSide !== undefined && shortSide >= 1536 && shortSide <= 2731).toBe(canResize);
    console.info(
      bitmap
        ? `4800 万画素の JPEG を ${bitmap.width}×${bitmap.height}px に縮めて開きました。`
        : "縮めて開く機能がないため、4800 万画素の JPEG を寸法で断りました。",
    );
  } finally {
    decode.mockRestore();
  }
});

test("30000×30000 の小さい PNG は開く前に寸法で断る", async () => {
  const input = await openImagePicker();
  const head = Uint8Array.of(
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    0,
    0,
    117,
    48,
    0,
    0,
    117,
    48,
    8,
    2,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  );
  const decode = vi.spyOn(globalThis, "createImageBitmap");
  try {
    selectAvatarFile(input, new File([head], "oversize.png", { type: "image/png" }));
    await expect.element(page.getByRole("alert")).toHaveTextContent(dimensionsError);
    expect(decode).not.toHaveBeenCalled();
  } finally {
    decode.mockRestore();
  }
});

test("カバーの位置を合わせて保存し、編集の操作を44pxで押せる", async () => {
  await page.viewport(390, 664);
  const send = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (input === "/api/account/images/covers") return Response.json({ id: "new-cover" });
    return Response.json({});
  });
  try {
    const screen = await render(ProfileEditor, {
      account: {
        state: "member",
        id: "member",
        providers: ["google"],
        profile: testProfile("member", true),
      },
      premium: true,
      coverUploads: "open",
      close: () => {},
    });
    const add = screen.getByRole("button", { name: "カバーを追加" });
    const camera = screen.getByRole("button", { name: "アイコンを変える" });
    await expect.element(add).toBeVisible();
    expect(add.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const icon = camera.element().querySelector<HTMLElement>(".camera")!;
    const { right, bottom } = icon.getBoundingClientRect();
    expect(camera.element().contains(document.elementFromPoint(right + 7, bottom + 7))).toBe(true);
    await selectTestImage(
      screen.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!,
    );
    const crop = page.getByRole("dialog", { name: "カバー画像の位置" });
    await crop.getByRole("button", { name: "PC", exact: true }).click();
    await expect
      .element(crop.getByRole("button", { name: "PC", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    await crop.getByRole("button", { name: "大きくする" }).click();
    await crop.getByRole("button", { name: "決める" }).click();
    await expect.element(screen.getByRole("button", { name: "カバーを変える" })).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
    await screen.getByRole("button", { name: "保存", exact: true }).click();
    await expect.poll(() => send.mock.calls.length).toBe(2);
    const image = send.mock.calls[0]![1]!.body as Blob;
    expect(checkImage(new Uint8Array(await image.arrayBuffer()), coverKind)).not.toBeNull();
    expect(JSON.parse(send.mock.calls[1]![1]!.body as string)).toHaveProperty("cover", "new-cover");
  } finally {
    send.mockRestore();
  }
});

test("390px で好きなゲームの札が 3 列に収まる", async () => {
  await page.viewport(390, 664);
  const screen = await render(ProfileEditor, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: testProfile("member", true),
    },
    close: () => {},
    details: { message: "対局募集中", favoriteGames: ["shogi"] },
  });
  const games = screen.getByRole("region", { name: "好きなゲーム" });
  await expect.element(games).toBeVisible();
  const tiles = games
    .getByRole("button")
    .elements()
    .map((button) => button.getBoundingClientRect());
  const [first, second, third, fourth, fifth, sixth] = tiles;
  expect(tiles).toHaveLength(6);
  expect([second!.top, third!.top]).toEqual([first!.top, first!.top]);
  expect([fourth!.top, fifth!.top, sixth!.top]).toEqual(Array(3).fill(fourth!.top));
  expect(fourth!.top).toBeGreaterThan(first!.bottom);
  expect([fourth!.left, fifth!.left, sixth!.left]).toEqual([
    first!.left,
    second!.left,
    third!.left,
  ]);
  const field = games.element().getBoundingClientRect();
  expect(first!.left).toBeGreaterThan(field.left);
  expect(third!.right).toBeLessThan(field.right);
});
