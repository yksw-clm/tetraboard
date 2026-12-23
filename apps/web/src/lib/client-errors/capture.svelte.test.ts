import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installClientErrors } from "./capture";

let frame: HTMLIFrameElement;
let win: Window & typeof globalThis;
let url: string;
const file = location.origin + "/_app/chunk.js";

beforeEach(async () => {
  url = URL.createObjectURL(new Blob(["<!doctype html>"], { type: "text/html" }));
  frame = document.createElement("iframe");
  frame.src = url;
  const loaded = new Promise<void>((resolve) =>
    frame.addEventListener("load", () => resolve(), { once: true }),
  );
  document.body.appendChild(frame);
  await loaded;
  win = frame.contentWindow as Window & typeof globalThis;
});

afterEach(() => {
  frame.remove();
  URL.revokeObjectURL(url);
});

function error(message: string, filename = file, thrown?: Error) {
  const event = new win.ErrorEvent("error", {
    message,
    filename,
    lineno: 1,
    colno: 2,
    error: thrown,
    cancelable: true,
  });
  return win.dispatchEvent(event);
}

function failure(message: string, filename = file) {
  const reason = new win.TypeError(message);
  reason.stack = "fn@" + filename + ":3:4";
  return reason;
}

function reject(reason: unknown) {
  win.dispatchEvent(
    new win.PromiseRejectionEvent("unhandledrejection", {
      reason,
      promise: Promise.resolve(),
    }),
  );
}

test("同じ組は 1 回だけ送り、1 ページで 5 件に絞る", async () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/rooms/[roomId]", send });
  expect(error('Bad "first secret"')).toBe(true);
  await Promise.resolve();
  error('Bad "second secret"');
  for (const message of ["Two", "Three", "Four", "Five", "Six"]) {
    error(message);
    await Promise.resolve();
  }
  expect(send).toHaveBeenCalledTimes(5);
  expect(JSON.parse(send.mock.calls[0][0])).toEqual({
    kind: "error",
    route: "/rooms/[roomId]",
    name: "Error",
    message: 'Bad "…"',
    source: "/_app/chunk.js:1:2",
    stack: [],
  });
});

test("拡張機能、外の origin、通信の失敗、場所のない値を除く", async () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/", send });
  error("extension", "chrome-extension://extension/chunk.js");
  error("foreign", "https://other.example/chunk.js");
  error("Script error.", "");
  error("WebKit のファイル名なし", "undefined");
  reject("unknown");
  reject(failure("extension", "moz-extension://extension/chunk.js"));
  reject(failure("Failed to fetch"));
  reject(failure("Load failed"));
  reject(failure("NetworkError when attempting to fetch resource."));
  const abort = failure("aborted");
  abort.name = "AbortError";
  reject(abort);
  expect(send).not.toHaveBeenCalled();

  reject(failure("Importing a module script failed.", "https://other.example/chunk.js"));
  await Promise.resolve();
  reject(failure("unexpected"));
  expect(send.mock.calls.map(([body]) => JSON.parse(body).stack)).toEqual([
    [],
    ["/_app/chunk.js:3:4"],
  ]);
});

test("オフラインと pagehide のあとは送らない", () => {
  const send = vi.fn<() => void>();
  let online = false;
  Object.defineProperty(win.navigator, "onLine", { get: () => online });
  installClientErrors(win, { route: "/", send });
  error("offline");
  expect(send).not.toHaveBeenCalled();
  online = true;
  error("first");
  win.dispatchEvent(new win.Event("pagehide"));
  error("after hiding");
  expect(send).toHaveBeenCalledTimes(1);
});

test("捕捉中の再入を防ぎ、送信完了を待たずに次の誤りを送る", () => {
  const pending = new Promise<void>(() => {});
  const send = vi.fn<(body: string) => Promise<void>>(() => {
    error("during capture");
    return pending;
  });
  installClientErrors(win, { route: "/", send });
  error("first");
  reject(failure("second"));
  expect(send.mock.calls.map(([body]) => JSON.parse(body))).toMatchObject([
    { kind: "error", message: "first" },
    { kind: "rejection", message: "second" },
  ]);
});

test("場所のない構文エラーは例外でも Promise の失敗でも送る", () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/", send });
  const syntax = new win.SyntaxError("Unexpected token");
  syntax.stack = "";
  error(syntax.message, "undefined", syntax);
  reject(syntax);
  win["__tbClientErrors"]?.report("kit", syntax);
  error(syntax.message, "chrome-extension://extension/chunk.js", syntax);
  syntax.stack = "fn@moz-extension://extension/chunk.js:3:4";
  reject(syntax);
  expect(send.mock.calls.map(([body]) => JSON.parse(body))).toMatchObject([
    { kind: "error", name: "SyntaxError", source: "", stack: [] },
    { kind: "rejection", name: "SyntaxError", source: "", stack: [] },
  ]);
});

test("script と stylesheet の失敗と Kit の例外を新しいルートで送る", async () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/", send });
  win["__tbClientErrors"]?.setRoute("/(app)/login");
  const doc = win.document;
  const image = doc.createElement("img");
  doc.body.appendChild(image);
  image.dispatchEvent(new win.Event("error"));

  const script = doc.createElement("script");
  script.type = "application/json";
  script.src = file + "?secret";
  doc.body.appendChild(script);
  script.dispatchEvent(new win.Event("error"));
  await Promise.resolve();
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  doc.body.appendChild(link);
  const href = vi
    .spyOn(link, "href", "get")
    .mockReturnValue(location.origin + "/_app/immutable/assets/style.css");
  link.dispatchEvent(new win.Event("error"));
  href.mockRestore();
  await Promise.resolve();
  win["__tbClientErrors"]?.report("kit", failure("kit"));
  expect(send.mock.calls.map(([body]) => JSON.parse(body))).toMatchObject([
    { kind: "resource", route: "/(app)/login", name: "script", source: "/_app/chunk.js" },
    {
      kind: "resource",
      route: "/(app)/login",
      name: "link",
      source: "/_app/immutable/assets/style.css",
    },
    { kind: "kit", route: "/(app)/login", name: "TypeError", stack: ["/_app/chunk.js:3:4"] },
  ]);
});

test("同じ origin とインラインの CSP 違反だけを送る", async () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/", send });
  function csp(blockedURI: string, sourceFile: string) {
    win.dispatchEvent(
      new win.SecurityPolicyViolationEvent("securitypolicyviolation", {
        blockedURI,
        sourceFile,
        effectiveDirective: "script-src-elem",
      }),
    );
  }
  csp("data", file);
  csp("https://other.example/script.js", file);
  csp("inline", "https://other.example/script.js");
  csp("inline", "");
  await Promise.resolve();
  csp(file, file);
  expect(send.mock.calls.map(([body]) => JSON.parse(body))).toMatchObject([
    { kind: "csp", name: "script-src-elem", source: "" },
    { kind: "csp", name: "script-src-elem", source: "/_app/chunk.js" },
  ]);
});

test("ページの中のスクリプトのファイル名は残さず、SyntaxError だけを場所なしで送る", async () => {
  const send = vi.fn<(body: string) => void>();
  installClientErrors(win, { route: "/rooms/[roomId]", send });
  // 最初に開いたページの URL（ID を含む）が、ページの中のスクリプトのファイル名になる。
  const page = location.origin + "/rooms/abcd1234ef";
  error("inline failure", page, failure("inline failure", page));
  reject(failure("inline rejection", page));
  const parse = new win.SyntaxError("Unexpected token '?'");
  parse.stack = "@" + page + ":1:2";
  reject(parse);
  await Promise.resolve();
  const bodies = send.mock.calls.map(([body]) => JSON.parse(body));
  expect(bodies).toEqual([
    {
      kind: "rejection",
      route: "/rooms/[roomId]",
      name: "SyntaxError",
      message: "Unexpected token '?'",
      source: "",
      stack: [],
    },
  ]);
  expect(JSON.stringify(bodies)).not.toContain("abcd1234ef");
});

test("送信が投げたり失敗したりしても次の誤りを送れる", async () => {
  const send = vi
    .fn<(body: string) => Promise<void>>()
    .mockImplementationOnce(() => {
      throw new Error("send");
    })
    .mockRejectedValueOnce(new Error("send"))
    .mockResolvedValueOnce(undefined);
  installClientErrors(win, { route: "/", send });
  expect(() => error("first")).not.toThrow();
  error("second");
  await Promise.resolve();
  error("third");
  expect(send).toHaveBeenCalledTimes(3);
});
