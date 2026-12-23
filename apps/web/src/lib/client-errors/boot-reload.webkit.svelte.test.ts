import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installClientErrors } from "./capture";

// iframe の中で、起動の読み込みの失敗を起こし、本当に開き直す（load がもう一度来る）かを見る（ADR 0213）。
// 待ち時間は、iframe の setTimeout をすぐ動くものに替えて縮める。
let frame: HTMLIFrameElement;
let url: string;
const key = "tb:boot-reload";
const chunk = location.origin + "/_app/immutable/chunks/missing.js";
const style = location.origin + "/_app/immutable/assets/missing.css";

beforeEach(async () => {
  sessionStorage.removeItem(key);
  url = URL.createObjectURL(new Blob(["<!doctype html><title>x</title>"], { type: "text/html" }));
  frame = document.createElement("iframe");
  frame.src = url + "#hash";
  const loaded = nextLoad();
  document.body.appendChild(frame);
  await loaded;
});

afterEach(() => {
  frame.remove();
  URL.revokeObjectURL(url);
  sessionStorage.removeItem(key);
});

function nextLoad() {
  return new Promise<void>((resolve) =>
    frame.addEventListener("load", () => resolve(), { once: true }),
  );
}

/** 今の iframe の文書に記録の仕組みを付ける。 */
function install(reload = true) {
  const win = frame.contentWindow as Window & typeof globalThis;
  win.setTimeout = ((handler: () => void) => {
    void Promise.resolve().then(handler);
    return 1;
  }) as typeof setTimeout;
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/", reload, send });
  return { win, send, errors: win["__tbClientErrors"]! };
}

/** 読めなかった部品の error を、本物と同じく要素から window へ伝える。 */
function fail(win: Window, tag: "script" | "modulepreload" | "stylesheet") {
  let element: HTMLElement;
  if (tag === "script") {
    const script = win.document.createElement("script");
    script.type = "text/plain";
    script.src = chunk;
    element = script;
  } else {
    const link = win.document.createElement("link");
    link.rel = tag;
    link.media = "not all";
    link.href = tag === "stylesheet" ? style : chunk;
    element = link;
  }
  win.document.head.appendChild(element);
  element.dispatchEvent(new Event("error"));
}

/** load が来れば true、来なければ false。 */
async function reloaded(wait = 300) {
  return Promise.race([
    nextLoad().then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), wait)),
  ]);
}

test("起動の JS が読めなければ開き直し、URL とハッシュと履歴は変えない", async () => {
  const { win } = install();
  const length = win.history.length;
  const waiting = reloaded(2000);
  fail(win, "script");
  expect(await waiting).toBe(true);
  expect(frame.contentWindow!.location.href).toBe(url + "#hash");
  expect(frame.contentWindow!.history.length).toBe(length);
  expect(JSON.parse(sessionStorage.getItem(key)!).n).toBe(1);
});

test("3 回まで開き直し、それでも直らなければ boot を 1 件だけ送って止まる", async () => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { win, send } = install();
    const waiting = reloaded(2000);
    fail(win, attempt === 2 ? "modulepreload" : "script");
    expect(await waiting).toBe(true);
    expect(send.mock.calls.some(([body]) => JSON.parse(body).kind === "boot")).toBe(false);
  }
  const { win, send } = install();
  const waiting = reloaded();
  fail(win, "script");
  expect(await waiting).toBe(false);
  const boot = send.mock.calls.map(([body]) => JSON.parse(body)).filter((b) => b.kind === "boot");
  expect(boot).toEqual([
    {
      kind: "boot",
      route: "/",
      name: "script",
      message: "",
      source: "/_app/immutable/chunks/missing.js",
      stack: [],
    },
  ]);

  // 手で開き直しても、同じ窓の中ではもう送らない。
  const again = install();
  fail(again.win, "script");
  expect(await reloaded()).toBe(false);
  expect(again.send.mock.calls.some(([body]) => JSON.parse(body).kind === "boot")).toBe(false);
});

test("hydrate のあとは、JS が読めなくても開き直さない", async () => {
  const { win, errors } = install();
  errors.ready();
  const waiting = reloaded();
  fail(win, "script");
  win.dispatchEvent(
    new win.PromiseRejectionEvent("unhandledrejection", {
      reason: new win.TypeError("Importing a module script failed."),
      promise: Promise.resolve(),
    }),
  );
  errors.report("kit", new win.TypeError("Failed to fetch dynamically imported module: x"));
  expect(await waiting).toBe(false);
  expect(sessionStorage.getItem(key)).toBe(null);
});

test("CSS だけが読めず hydrate したら開き直さない。hydrate しなければ開き直す", async () => {
  const first = install();
  const win = first.win;
  // 待ちを止めておき、hydrate してから動かす。
  let pending: (() => void) | undefined;
  win.setTimeout = ((handler: () => void) => {
    pending = handler;
    return 1;
  }) as typeof setTimeout;
  win.clearTimeout = (() => {
    pending = undefined;
  }) as typeof clearTimeout;
  fail(win, "stylesheet");
  first.errors.ready();
  const waiting = reloaded();
  pending?.();
  expect(await waiting).toBe(false);

  const second = install();
  const again = reloaded(2000);
  fail(second.win, "stylesheet");
  expect(await again).toBe(true);
});

test("起動の途中の import の失敗（Promise と SvelteKit の handleError）でも開き直す", async () => {
  const { win } = install();
  const waiting = reloaded(2000);
  win.dispatchEvent(
    new win.PromiseRejectionEvent("unhandledrejection", {
      reason: new win.TypeError("Importing a module script failed."),
      promise: Promise.resolve(),
    }),
  );
  expect(await waiting).toBe(true);

  const next = install();
  const again = reloaded(2000);
  next.errors.report(
    "kit",
    new next.win.TypeError("Failed to fetch dynamically imported module: x"),
  );
  // エラーの画面が hydrate しても、起動の JS が読めなかったので開き直す。
  next.errors.ready();
  expect(await again).toBe(true);
});

test("sessionStorage に書けないとき・フォームの送信の結果のページでは開き直さない", async () => {
  const { win } = install();
  Object.defineProperty(win, "sessionStorage", {
    get() {
      throw new DOMException("denied", "SecurityError");
    },
  });
  const waiting = reloaded();
  fail(win, "script");
  expect(await waiting).toBe(false);

  const posted = install(false);
  const again = reloaded();
  fail(posted.win, "script");
  expect(await again).toBe(false);
  expect(sessionStorage.getItem(key)).toBe(null);
});

test("ほかの origin や /_app/immutable/ の外の部品では開き直さない", async () => {
  const { win } = install();
  const script = win.document.createElement("script");
  script.type = "text/plain";
  script.src = "https://other.example/_app/immutable/x.js";
  win.document.head.appendChild(script);
  const waiting = reloaded();
  script.dispatchEvent(new Event("error"));
  const local = win.document.createElement("script");
  local.type = "text/plain";
  local.src = location.origin + "/vendor/x.js";
  win.document.head.appendChild(local);
  local.dispatchEvent(new Event("error"));
  expect(await waiting).toBe(false);
});
