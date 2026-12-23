// oxlint-disable unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
import { goto } from "$app/navigation";
import { render } from "vitest-browser-svelte";
import { afterEach, expect, test, vi } from "vitest";
import { createGuestSession } from "./guest-session";
import { holdSessionRefresh, watchSessionRefresh } from "./session-refresh";
import {
  markLoginStarted,
  notifyAccount,
  notifyLoginReturned,
  notifySessionEnded,
  onSessionEnded,
} from "./session-signal";
import MergeForm from "./shell/MergeForm.svelte";

vi.mock("$app/navigation", () => ({
  goto: vi.fn<typeof goto>(async () => {}),
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const invalidateAll = vi.fn<() => Promise<void>>(async () => {});
  const refresh = watchSessionRefresh(() => "none:", invalidateAll);
  const peer = new BroadcastChannel("tetraboard:session");
  const witness = new BroadcastChannel("tetraboard:session");
  cleanups.push(
    refresh.stop,
    () => peer.close(),
    () => witness.close(),
  );

  async function send(signal: unknown) {
    // 同じページでは先に開いた受け手から配信されるので、最後の受け手の受信まで待つ。
    const marker = "test:delivered";
    const delivered = new Promise<void>((resolve) => {
      function receive(event: MessageEvent) {
        if (event.data !== marker) return;
        witness.removeEventListener("message", receive);
        resolve();
      }
      witness.addEventListener("message", receive);
    });
    peer.postMessage(signal);
    peer.postMessage(marker);
    await delivered;
  }

  return { send, peer, refresh, invalidateAll };
}

test("同じ本人の知らせは無視し、別タブの終了の知らせで読み直す", async () => {
  const { send, invalidateAll } = setup();
  const ended = vi.fn<() => void>();
  cleanups.push(onSessionEnded(ended));

  await send({ type: "account", key: "none:" });
  expect(invalidateAll).not.toHaveBeenCalled();
  notifySessionEnded();
  expect(ended).toHaveBeenCalledTimes(1);
  expect(invalidateAll).not.toHaveBeenCalled();

  await send("session_ended");
  expect(ended).toHaveBeenCalledTimes(2);
  expect(invalidateAll).toHaveBeenCalledTimes(1);
});

test("待ち行列を離れるか、画面を移動したときに読み直す", async () => {
  const { send, refresh, invalidateAll } = setup();
  const release = holdSessionRefresh();
  cleanups.push(release);
  await send({ type: "account", key: null });
  expect(invalidateAll).not.toHaveBeenCalled();
  release();
  await expect.poll(() => invalidateAll.mock.calls.length).toBe(1);

  const releaseAgain = holdSessionRefresh();
  cleanups.push(releaseAgain);
  await send({ type: "account", key: null });
  expect(invalidateAll).toHaveBeenCalledTimes(1);
  refresh.afterNavigate();
  expect(invalidateAll).toHaveBeenCalledTimes(2);
  releaseAgain();
});

test("書きかけの欄からフォーカスが外れたときに読み直す", async () => {
  const { send, invalidateAll } = setup();
  const field = document.createElement("textarea");
  document.body.appendChild(field);
  cleanups.push(() => field.remove());
  field.value = "書きかけ";
  field.focus();

  await send("session_ended");
  expect(invalidateAll).not.toHaveBeenCalled();
  field.blur();
  await expect.poll(() => invalidateAll.mock.calls.length).toBe(1);
  expect(field.value).toBe("書きかけ");
});

test("知らせ直しを受けて本人が変わらなくても送り返さない", async () => {
  const { send, peer, invalidateAll } = setup();
  const received: unknown[] = [];
  const marker = "test:reply";
  const delivered = new Promise<void>((resolve) => {
    peer.addEventListener("message", (event: MessageEvent) => {
      if (event.data.key === marker) resolve();
      else received.push(event.data);
    });
  });

  await send({ type: "account", key: "guest:other", reply: true });
  expect(invalidateAll).toHaveBeenCalledTimes(1);
  // もし返事があれば、同じ送信元から送る目印より前に届く。
  notifyAccount(marker);
  await delivered;
  expect(received).toEqual([]);
});

test("履歴キャッシュから戻ったときに読み直す", () => {
  const { invalidateAll } = setup();
  window.dispatchEvent(new PageTransitionEvent("pageshow"));
  expect(invalidateAll).not.toHaveBeenCalled();
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  expect(invalidateAll).toHaveBeenCalledTimes(1);
});

test("ゲスト作成の二つの要求を順番に送り、作ったときだけ知らせる", async () => {
  const peer = new BroadcastChannel("tetraboard:session");
  const notices: unknown[] = [];
  peer.addEventListener("message", (event: MessageEvent) => notices.push(event.data));
  cleanups.push(() => peer.close());
  const first = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(null, { status: 200 })))
    .mockReturnValueOnce(first.promise);
  vi.stubGlobal("fetch", fetch);

  const pendingFirst = createGuestSession();
  const pendingSecond = createGuestSession();
  try {
    await expect
      .poll(async () =>
        (await navigator.locks.query()).pending?.some(({ name }) => name === "tetraboard:guest"),
      )
      .toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    first.resolve(new Response(null, { status: 201 }));
    await Promise.all([pendingFirst, pendingSecond]);
  }
  expect((await pendingFirst).status).toBe(201);
  expect((await pendingSecond).status).toBe(200);
  expect(fetch.mock.calls).toEqual(
    Array.from({ length: 2 }, () => ["/api/session/guest", { method: "POST" }]),
  );
  // 後の 200 の知らせがあれば、目印より前に届く。
  notifyAccount("test:marker");
  await expect.poll(() => notices.length).toBe(2);
  expect(notices).toEqual([
    { type: "account", key: null },
    { type: "account", key: "test:marker" },
  ]);
});

test("Web Locks と BroadcastChannel がなくてもゲストを作れる", async () => {
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("BroadcastChannel", undefined);
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", fetch);

  const ended = vi.fn<() => void>();
  cleanups.push(onSessionEnded(ended));
  expect(() => notifyAccount("none:")).not.toThrow();
  expect(() => notifySessionEnded()).not.toThrow();
  expect(ended).toHaveBeenCalledTimes(1);
  expect((await createGuestSession()).status).toBe(201);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/session/guest", { method: "POST" });
});

test("本人のキーが変わらない引き継ぎの完了もほかのタブへ知らせる", async () => {
  const peer = new BroadcastChannel("tetraboard:session");
  cleanups.push(() => peer.close());
  const notice = new Promise<MessageEvent>((resolve) =>
    peer.addEventListener("message", resolve, { once: true }),
  );
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const screen = await render(MergeForm);

  await screen.getByRole("button", { name: "引き継ぐ", exact: true }).click();

  expect((await notice).data).toMatchObject({ type: "account", key: null });
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/account/merge", { method: "POST" });
  expect(goto).toHaveBeenCalledWith("/", { invalidateAll: true });
});

test("シートが開いている間は読み直さず、閉じたときに読み直す", async () => {
  const { send, invalidateAll } = setup();
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  cleanups.push(() => dialog.remove());
  dialog.showModal();

  await send({ type: "account", key: null });
  expect(invalidateAll).not.toHaveBeenCalled();
  dialog.close();
  await expect.poll(() => invalidateAll.mock.calls.length).toBe(1);
});

test("ログインを始めたタブが戻ったときだけ、ほかのタブへ 1 回知らせる", async () => {
  const peer = new BroadcastChannel("tetraboard:session");
  const notices: unknown[] = [];
  peer.addEventListener("message", (event: MessageEvent) => notices.push(event.data));
  cleanups.push(() => peer.close());
  sessionStorage.removeItem("tetraboard:login-started");

  // ふつうにルームを開いただけでは知らせない。
  notifyLoginReturned();
  markLoginStarted();
  // ログインから戻ったページ（ルームなど）で 1 回だけ知らせる。
  notifyLoginReturned();
  notifyLoginReturned();
  notifyAccount("test:marker");
  await expect.poll(() => notices.length).toBe(2);
  expect(notices).toEqual([
    { type: "account", key: null },
    { type: "account", key: "test:marker" },
  ]);
});
