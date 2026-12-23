import { invalidateAll } from "$app/navigation";
import { avatarKind } from "#lib/images/kinds.ts";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile";
import type { Account } from "#lib/auth.ts";
import { avatarPresets, avatarUrl } from "#lib/profile/avatars.ts";
import { checkImage } from "#lib/images/check.ts";
import { selectTestImage } from "./avatar-test-image";
import ShownAccountTestProvider from "#lib/ShownAccountTestProvider.svelte";
import ProfileEditor from "./ProfileEditor.svelte";

vi.mock("$app/navigation", () => ({
  invalidateAll: vi.fn<() => Promise<void>>(async () => {}),
}));

const now = Date.parse("2026-12-22T00:00:00+09:00");
const nextAt = Date.parse("2027-01-05T00:00:00+09:00");
const account: Extract<Account, { state: "member" }> = {
  state: "member",
  id: "member",
  providers: ["google"],
  profile: { ...testProfile("member", true), handle: "current" },
};
const change = { windowUsed: 1, totalUsed: 7, nextAt: null, pastHandles: ["previous"] };
const windowMessage =
  "新しい ID に変えられるのは 30 日に 2 回までです。1 月 5 日（あと 14 日）からまた変えられます。前に使った ID には戻せます。";
const totalMessage =
  "新しい ID に変えられるのは全部で 10 回までで、すべて使いました。前に使った ID には戻せます。";

test("変更を元に戻して閉じると、確認を出さずに閉じる", async () => {
  const close = vi.fn<() => void>();
  await render(ProfileEditor, { account, close });
  const id = page.getByRole("textbox", { name: "ID" });
  await id.fill("new_id");
  await id.fill("current");
  await page.getByRole("button", { name: "閉じる" }).click();
  expect(close).toHaveBeenCalledOnce();
});

test("変更を確認し、編集に戻ると入力が残り、閉じると変更を捨てる", async () => {
  const close = vi.fn<() => void>();
  await render(ProfileEditor, { account, close });
  const name = page.getByRole("textbox", { name: "名前" });
  await name.fill("ねこ棋士");
  await page.getByRole("button", { name: "閉じる" }).click();
  const confirmation = page.getByRole("dialog", { name: "変更を保存せずに閉じますか？" });
  const back = confirmation.getByRole("button", { name: "編集に戻る" });
  await expect.element(back).toHaveFocus();
  await expect.element(back).toHaveAccessibleDescription("変更を保存せずに閉じますか？");
  expect(close).not.toHaveBeenCalled();
  await back.click();
  await expect.element(name).toHaveValue("ねこ棋士");
  await userEvent.keyboard("{Escape}");
  await confirmation.getByRole("button", { name: "閉じる" }).click();
  expect(close).toHaveBeenCalledOnce();
});

function pressBackdrop(dialog: Element) {
  // 幕を押すと、ネイティブダイアログにポインターイベントが届く。
  for (const type of ["pointerdown", "pointerup"]) {
    dialog.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1 }));
  }
  dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

test("変更したまま幕を押すと、閉じる前に確認を出す", async () => {
  await page.viewport(375, 750);
  const close = vi.fn<() => void>();
  await render(ProfileEditor, { account, close });
  await page.getByRole("textbox", { name: "名前" }).fill("ねこ棋士");
  const dialog = page.getByRole("dialog", { name: "プロフィールの編集" }).element();
  expect(dialog.getBoundingClientRect().top).toBeGreaterThan(0);
  pressBackdrop(dialog);
  await expect.element(page.getByRole("textbox", { name: "名前" })).not.toHaveFocus();
  await expect.element(page.getByRole("textbox", { name: "名前" })).toHaveValue("ねこ棋士");
  pressBackdrop(dialog);
  await expect
    .element(page.getByRole("dialog", { name: "変更を保存せずに閉じますか？" }))
    .toBeVisible();
  expect(close).not.toHaveBeenCalled();
});

test("プロフィールの保存中は幕を押しても閉じない", async () => {
  await page.viewport(375, 548);
  const pending = Promise.withResolvers<Response>();
  const fetch = vi.spyOn(globalThis, "fetch").mockReturnValue(pending.promise);
  const close = vi.fn<() => void>();
  try {
    await render(ProfileEditor, { account, close });
    await page.getByRole("textbox", { name: "名前" }).fill("ねこ棋士");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    expect(fetch).toHaveBeenCalledOnce();
    const dialog = page.getByRole("dialog", { name: "プロフィールの編集" });
    pressBackdrop(dialog.element());
    await expect.element(dialog).toBeVisible();
    expect(close).not.toHaveBeenCalled();
  } finally {
    pending.resolve(new Response(null, { status: 500 }));
    fetch.mockRestore();
  }
});

test("切り抜きを閉じると編集に戻り、確認は出ない", async () => {
  const close = vi.fn<() => void>();
  await render(ProfileEditor, { account, avatarUploads: "open", close });
  await page.getByRole("textbox", { name: "名前" }).fill("ねこ棋士");
  await page.getByRole("button", { name: "アイコンを変える" }).click();
  await selectTestImage(document.querySelector<HTMLInputElement>('input[type="file"]')!);
  const crop = page.getByRole("dialog", { name: "画像の切り抜き" });
  await crop.getByRole("button", { name: "戻る" }).click();
  await expect.element(page.getByRole("textbox", { name: "名前" })).toHaveValue("ねこ棋士");
  expect(close).not.toHaveBeenCalled();
});

test("新しい ID の利用回数と残り回数を示し、保存ボタンの文を変える", async () => {
  await page.viewport(375, 548);
  await render(ProfileEditor, { account, handleChange: change, now, close: () => {} });
  const id = page.getByRole("textbox", { name: "ID" });
  await expect
    .element(page.getByText("新しい ID に変えられるのは、全部であと 3 回です。"))
    .toBeVisible();
  for (const handle of ["current", "previous", "ab", ""]) {
    await id.fill(handle);
    await expect.element(page.getByRole("button", { name: "保存" })).toBeVisible();
  }
  await id.fill("@New_ID");
  await expect
    .element(
      page.getByText(
        "@new_id は新しい ID です。新しい ID に変えられるのは 30 日に 2 回まで、全部で 10 回までです。この 30 日で 2 回目、全部で 8 回目になります。前の ID はほかの人には使えないまま残り、あなたはいつでも戻せます。",
      ),
    )
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "ID を変えて保存" })).toBeVisible();
});

test("初めて ID を決めるときは最初の利用回数を示す", async () => {
  await render(ProfileEditor, {
    account: { ...account, profile: { ...account.profile, handle: null } },
    now,
    close: () => {},
  });
  await page.getByRole("textbox", { name: "ID" }).fill("first");
  await expect
    .element(
      page.getByText(
        "@first は新しい ID です。新しい ID に変えられるのは 30 日に 2 回まで、全部で 10 回までです。この 30 日で 1 回目、全部で 1 回目になります。一度使った ID は、ほかの人には使えなくなります。",
      ),
    )
    .toBeVisible();
});

test.each([
  { message: windowMessage, quota: { ...change, windowUsed: 2, nextAt } },
  { message: totalMessage, quota: { ...change, windowUsed: 2, totalUsed: 10, nextAt } },
])(
  "上限の理由を ID 欄に結び、前の ID と今の ID を選べる ($quota.totalUsed 回)",
  async ({ message, quota }) => {
    await render(ProfileEditor, { account, handleChange: quota, now, close: () => {} });
    const id = page.getByRole("textbox", { name: "ID" });
    await expect.element(id).toHaveAttribute("readonly");
    await expect.element(id).toHaveAccessibleDescription(message);
    await expect.element(page.getByRole("status")).not.toBeInTheDocument();
    await expect.element(page.getByText("前に使った ID に戻す")).toBeVisible();
    const previous = page.getByRole("button", { name: "@previous" });
    const current = page.getByRole("button", { name: "@current" });
    await expect.element(current).toHaveAttribute("aria-pressed", "true");
    await previous.click();
    await expect.element(id).toHaveValue("previous");
    await expect.element(previous).toHaveAttribute("aria-pressed", "true");
    await expect.element(current).toHaveAttribute("aria-pressed", "false");
    await current.click();
    await expect.element(id).toHaveValue("current");
  },
);

test.each([
  { message: windowMessage, error: { limit: "window", nextAt } },
  { message: totalMessage, error: { limit: "total" } },
])("保存 API が返した上限をエラーとして出す ($error.limit)", async ({ message, error }) => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json({ error: { code: "handle_change_limited", ...error } }, { status: 409 }),
    );
  try {
    await render(ProfileEditor, { account, handleChange: change, now, close: () => {} });
    await page.getByRole("textbox", { name: "ID" }).fill("new_id");
    await page.getByRole("button", { name: "ID を変えて保存" }).click();
    await expect.element(page.getByRole("alert")).toHaveTextContent(message);
  } finally {
    fetch.mockRestore();
    clock.mockRestore();
  }
});

test("選び場所を開閉し、矢印キーとクリックで帯のアイコンを替えられる", async () => {
  await page.viewport(1024, 768);
  const first = avatarPresets[0];
  const second = avatarPresets[1];
  const third = avatarPresets[2];
  await render(ProfileEditor, {
    account: {
      ...account,
      profile: { ...account.profile, avatar: { kind: "preset", id: first.id } },
    },
    avatarUploads: "open",
    close: () => {},
  });
  const dialog = page.getByRole("dialog");
  expect(dialog.element().getBoundingClientRect().width).toBe(440);
  const toggle = dialog.getByRole("button", { name: "アイコンを変える" });
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(dialog.getByRole("radio", { name: first.name })).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(dialog.getByRole("radio", { name: second.name })).toBeChecked();
  const image = () => toggle.element().querySelector("img")?.getAttribute("src");
  expect(image()).toBe(avatarUrl({ kind: "preset", id: second.id }));
  await dialog.getByRole("radio", { name: third.name }).click();
  expect(image()).toBe(avatarUrl({ kind: "preset", id: third.id }));
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(dialog.getByRole("radiogroup")).not.toBeInTheDocument();
});

test("打った名前と ID を帯にすぐ出す", async () => {
  await render(ProfileEditor, { account, close: () => {} });
  await page.getByRole("textbox", { name: "名前" }).fill("ねこ棋士");
  await expect.element(page.getByText("ねこ棋士", { exact: true })).toBeVisible();
  await expect.element(page.getByText("4/10", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "ID" }).fill("neko_1");
  await expect.element(page.getByText("@neko_1", { exact: true })).toBeVisible();
  await expect.element(page.getByText("4/10", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "ID を変えて保存" })).toBeVisible();
});

test("ゲスト用の画像ボタンは押せず、ログインへ進める", async () => {
  await render(ProfileEditor, {
    account: { state: "guest", id: "guest", profile: testProfile("guest", false) },
    avatarUploads: "closed",
    close: () => {},
  });
  await page.getByRole("button", { name: "アイコンを変える" }).click();
  await expect.element(page.getByRole("button", { name: "画像を選ぶ" })).toBeDisabled();
  await expect.element(page.getByRole("textbox", { name: "ひとこと" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("region", { name: "好きなゲーム" })).not.toBeInTheDocument();
  await expect
    .element(page.getByText(/ログインすると、自分の画像と ID、ひとこと、好きなゲームを使えます。/))
    .toBeVisible();
  await expect
    .element(page.getByRole("link", { name: "ログイン" }))
    .toHaveAttribute("href", "/login");
});

test("受付が閉じていて画像もない場合は用意された絵だけを選べる", async () => {
  await render(ProfileEditor, { account, avatarUploads: "closed", close: () => {} });
  await page.getByRole("button", { name: "アイコンを変える" }).click();
  await expect.element(page.getByRole("button", { name: "画像を選ぶ" })).not.toBeInTheDocument();
  expect(page.getByRole("radio").elements()).toHaveLength(6);
});

test("画像を外すと代わりのプリセットが選ばれる", async () => {
  const fallback = avatarPresets[3];
  await render(ProfileEditor, {
    account: {
      ...account,
      profile: { ...account.profile, avatar: { kind: "image", id: "own", fallback: fallback.id } },
    },
    avatarUploads: "closed",
    close: () => {},
  });
  await page.getByRole("button", { name: "アイコンを変える" }).click();
  await expect.element(page.getByRole("radio", { name: "自分の画像" })).toBeChecked();
  await expect.element(page.getByRole("button", { name: "別の画像" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "画像を外す" }).click();
  await expect.element(page.getByRole("radio", { name: fallback.name })).toBeChecked();
  await expect.element(page.getByRole("radio", { name: "自分の画像" })).not.toBeInTheDocument();
});

test("切り抜いた画像は保存時に上げ、プロフィール保存の再試行では ID を使う", async () => {
  const uploadId = "uploaded";
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    if (input === "/api/account/images/avatars")
      return Promise.resolve(Response.json({ id: uploadId }, { status: 201 }));
    if (input === "/api/account/profile" && init?.method === "PUT") {
      return Promise.resolve(Response.json({ error: { code: "invalid_name" } }, { status: 400 }));
    }
    throw new Error("Unexpected request");
  });
  try {
    await render(ProfileEditor, { account, avatarUploads: "open", close: () => {} });
    await page.getByRole("button", { name: "アイコンを変える" }).click();
    await selectTestImage(document.querySelector<HTMLInputElement>('input[type="file"]')!);
    const crop = page.getByRole("dialog", { name: "画像の切り抜き" });
    await crop.getByRole("button", { name: "決める" }).click();
    await expect.element(page.getByRole("radio", { name: "自分の画像" })).toBeChecked();
    expect(fetch).not.toHaveBeenCalled();
    const save = page.getByRole("button", { name: "保存", exact: true });
    await save.click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("名前は URL や改行を含まない 1〜10 文字で入力してください。");
    await save.click();
    await expect.poll(() => fetch.mock.calls.length).toBe(3);
    const [[uploadPath, upload], ...puts] = fetch.mock.calls;
    expect(uploadPath).toBe("/api/account/images/avatars");
    expect(upload?.method).toBe("POST");
    const blob = upload?.body as Blob;
    expect(new Headers(upload?.headers).get("Content-Type")).toBe(blob.type);
    expect(checkImage(new Uint8Array(await blob.arrayBuffer()), avatarKind)).toEqual({
      format: "webp",
    });
    for (const [path, request] of puts) {
      expect(path).toBe("/api/account/profile");
      expect(request?.method).toBe("PUT");
      expect(JSON.parse(request?.body as string)).toMatchObject({
        image: uploadId,
        avatar: account.profile.avatar.id,
      });
    }
  } finally {
    fetch.mockRestore();
  }
});

test.each([
  {
    premium: true,
    cover: "saved-cover",
    hasSelectedCover: true,
    coverUploads: "open",
    choose: "カバーを変える",
    note: null,
    remove: true,
  },
  {
    premium: true,
    cover: null,
    hasSelectedCover: false,
    coverUploads: "open",
    choose: "カバーを追加",
    note: null,
    remove: false,
  },
  {
    premium: false,
    coverEntry: true,
    cover: null,
    hasSelectedCover: false,
    coverUploads: "open",
    choose: null,
    note: "カバー画像は Premium の特典です。",
    remove: false,
  },
  {
    premium: false,
    coverEntry: true,
    cover: null,
    hasSelectedCover: true,
    coverUploads: "open",
    choose: null,
    note: "Premium が切れたので、カバー画像は隠れています。",
    remove: true,
  },
  {
    premium: true,
    cover: "saved-cover",
    hasSelectedCover: true,
    coverUploads: "closed",
    choose: null,
    note: null,
    remove: true,
  },
  {
    premium: true,
    cover: null,
    hasSelectedCover: false,
    coverUploads: "closed",
    choose: null,
    note: null,
    remove: false,
  },
  {
    premium: false,
    coverEntry: false,
    cover: null,
    hasSelectedCover: false,
    coverUploads: "closed",
    choose: null,
    note: null,
    remove: false,
  },
  {
    premium: false,
    coverEntry: false,
    cover: null,
    hasSelectedCover: true,
    coverUploads: "closed",
    choose: null,
    note: "Premium が切れたので、カバー画像は隠れています。",
    remove: true,
  },
] as const)(
  "カバーの操作を資格と受付に合わせる ($premium, $hasSelectedCover, $coverUploads)",
  async ({ choose, note, remove, ...props }) => {
    const screen = await render(ProfileEditor, { account, close: () => {}, ...props });
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    const upload = screen.getByRole("button", { name: /カバーを(変える|追加)/ });
    expect(upload.elements().map((button) => button.textContent?.trim())).toEqual(
      choose ? [choose] : [],
    );
    expect(screen.container.querySelector(".cover-action[href='/premium']") !== null).toBe(
      "coverEntry" in props && props.coverEntry,
    );
    expect(screen.container.querySelector(".cover-note span")?.textContent).toBe(note ?? undefined);
    expect(screen.container.querySelector(".cover-note a")?.getAttribute("href")).toBe(
      "coverEntry" in props && props.coverEntry && !props.hasSelectedCover ? "/premium" : undefined,
    );
    expect(screen.getByRole("button", { name: "外す", exact: true }).elements()).toHaveLength(
      Number(remove),
    );
  },
);

test("期限が切れて隠れたカバーの削除は保存時にだけ送る", async () => {
  const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
  try {
    const screen = await render(ProfileEditor, {
      account,
      close: () => {},
      hasSelectedCover: true,
    });
    await screen.getByRole("button", { name: "外す", exact: true }).click();
    await expect.element(screen.getByRole("heading", { name: "プロフィールの編集" })).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
    await screen.getByRole("button", { name: "保存", exact: true }).click();
    expect(send).toHaveBeenCalledWith(
      "/api/account/profile",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(JSON.parse(send.mock.calls[0]![1]!.body as string)).toHaveProperty("cover", null);
  } finally {
    send.mockRestore();
  }
});

test("カバーを取り消すと保存済みの画像に戻り、外すと追加にフォーカスする", async () => {
  const screen = await render(ProfileEditor, {
    account,
    close: () => {},
    premium: true,
    cover: "saved-cover",
    coverUploads: "open",
  });
  const changeCover = screen.getByRole("button", { name: "カバーを変える" });
  await expect.element(changeCover).toBeVisible();
  const input = screen.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!;
  await selectTestImage(input);
  await screen.getByRole("button", { name: "戻る" }).click();
  await expect.element(changeCover).toHaveFocus();

  await selectTestImage(
    screen.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!,
  );
  await screen.getByRole("button", { name: "決める" }).click();
  await expect.element(changeCover).toHaveFocus();
  await screen.getByRole("button", { name: "取り消す" }).click();
  await expect.element(changeCover).toHaveFocus();
  expect(screen.container.querySelector(".cover img")?.getAttribute("src")).toBe(
    "/api/images/covers/saved-cover",
  );

  await screen.getByRole("button", { name: "外す", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "カバーを追加" })).toHaveFocus();
});

test.each([
  ["premium_required", 403, "カバー画像を設定するには Premium が必要です。"],
  ["uploads_paused", 503, "今は画像を上げられません。"],
  ["image_limit", 429, "カバー画像は 24 時間に 5 回まで上げられます。"],
] as const)(
  "カバーの受付エラー %s のあとも名前の変更を保存できる",
  async (code, status, message) => {
    const send = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error: { code } }, { status }))
      .mockResolvedValueOnce(Response.json({}));
    try {
      const screen = await render(ProfileEditor, {
        account,
        close: () => {},
        premium: true,
        cover: "saved-cover",
        coverUploads: "open",
      });
      await screen.getByRole("textbox", { name: "名前" }).fill("ねこ棋士");
      await selectTestImage(
        screen.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!,
      );
      await screen.getByRole("button", { name: "決める" }).click();
      const save = screen.getByRole("button", { name: "保存", exact: true });
      await save.click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent(message);
      await expect
        .element(screen.getByRole("button", { name: "取り消す" }))
        .not.toBeInTheDocument();
      expect(screen.container.querySelector(".cover img")?.getAttribute("src")).toBe(
        "/api/images/covers/saved-cover",
      );
      expect(send).toHaveBeenCalledTimes(1);
      await save.click();
      expect(send.mock.calls[1]?.[0]).toBe("/api/account/profile");
      const body = JSON.parse(send.mock.calls[1]![1]!.body as string);
      expect(body).toHaveProperty("name", "ねこ棋士");
      expect(body).not.toHaveProperty("cover");
    } finally {
      send.mockRestore();
    }
  },
);

test("本人が替わったときは入力を残し、編集を閉じると表示を読み直す", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ error: { code: "account_changed" } }, { status: 409 }));
  const invalidation = Promise.withResolvers<void>();
  vi.mocked(invalidateAll).mockClear().mockReturnValueOnce(invalidation.promise);
  const close = vi.fn<() => void>();
  try {
    await render(
      ProfileEditor,
      { account, close, details: { message: "よろしく", favoriteGames: ["reversi"] } },
      {
        wrapper: ShownAccountTestProvider,
        wrapperProps: {
          account: { read: () => account.id, changed: vi.fn<() => Promise<string>>() },
        },
      },
    );
    const name = page.getByRole("textbox", { name: "名前" });
    const message = page.getByRole("textbox", { name: "ひとこと" });
    const shogi = page
      .getByRole("region", { name: "好きなゲーム" })
      .getByRole("button", { name: "将棋", exact: true });
    const save = page.getByRole("button", { name: "保存", exact: true });
    await name.fill("ねこ棋士");
    await message.fill("対局募集中");
    await shogi.click();
    await save.click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("ほかの画面でアカウントが替わりました。閉じると表示を新しくします。");
    const [url, init] = request.mock.calls.at(-1)!;
    expect(url).toBe("/api/account/profile");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      message: "対局募集中",
      favoriteGames: expect.arrayContaining(["shogi", "reversi"]),
    });
    expect(init?.headers).toMatchObject({ "X-TetraBoard-Account": account.id });
    await expect.element(name).toHaveValue("ねこ棋士");
    await expect.element(message).toHaveValue("対局募集中");
    await expect.element(shogi).toHaveAttribute("aria-pressed", "true");
    await expect.element(save).toBeDisabled();
    expect(invalidateAll).not.toHaveBeenCalled();

    await page.getByRole("button", { name: "閉じる" }).click();
    await page
      .getByRole("dialog", { name: "変更を保存せずに閉じますか？" })
      .getByRole("button", { name: "閉じる" })
      .click();
    expect(invalidateAll).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
    invalidation.resolve();
    await expect.poll(() => close.mock.calls.length).toBe(1);
  } finally {
    invalidation.resolve();
    request.mockRestore();
  }
});

test("ひとことの書記素を数え、好きなゲームを一覧の順で送る", async () => {
  await page.viewport(390, 664);
  const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}, { status: 400 }));
  try {
    const screen = await render(ProfileEditor, {
      account,
      close: () => {},
      details: { message: "よろしく", favoriteGames: ["reversi"] },
    });
    const message = screen.getByRole("textbox", { name: "ひとこと" });
    const save = screen.getByRole("button", { name: "保存" });
    await expect.element(message).toHaveValue("よろしく");
    await expect.element(screen.getByText("4/30")).not.toBeInTheDocument();
    await message.click();
    await expect.element(screen.getByText("4/30")).toBeVisible();
    await expect.element(screen.getByText(/30 文字まで。URL/)).toBeVisible();
    await message.fill("👩‍👩‍👧‍👦".repeat(31));
    await expect.element(screen.getByText("31/30")).toBeVisible();
    await expect.element(save).toBeDisabled();

    const games = screen.getByRole("region", { name: "好きなゲーム" });
    const shogi = games.getByRole("button", { name: "将棋", exact: true });
    const gomoku = games.getByRole("button", { name: "五目並べ", exact: true });
    const fourShogi = games.getByRole("button", { name: "四人将棋" });
    await shogi.click();
    await gomoku.click();
    await expect
      .element(screen.getByText("30 文字までです。あと 1 文字けずってください"))
      .toBeVisible();
    expect(
      games
        .getByRole("button", { pressed: false })
        .elements()
        .every((button) => button.matches(":disabled")),
    ).toBe(true);
    await shogi.click();
    await fourShogi.click();
    await expect.element(games.getByText("3/3")).toBeVisible();
    await message.fill("対局募集中");
    await expect.element(screen.getByText("対局募集中", { exact: true })).toBeVisible();
    await save.click();
    expect(JSON.parse(send.mock.calls[0]![1]!.body as string)).toMatchObject({
      message: "対局募集中",
      favoriteGames: ["four-shogi", "gomoku", "reversi"],
    });
  } finally {
    send.mockRestore();
  }
});

test("好きなゲームやひとことを変えて閉じると確かめる", async () => {
  const close = vi.fn<() => void>();
  const screen = await render(ProfileEditor, { account, close });
  const message = screen.getByRole("textbox", { name: "ひとこと" });
  const select = screen.getByRole("button", { name: "四人将棋" });
  const resume = screen.getByRole("button", { name: "編集に戻る" });
  await message.fill("対局募集中");
  await userEvent.keyboard("{Escape}");
  await resume.click();
  await message.fill("　");
  await select.click();
  await expect.element(select).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Escape}");
  await resume.click();
  await select.click();
  await expect.element(select).toHaveAttribute("aria-pressed", "false");
  await userEvent.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
});
