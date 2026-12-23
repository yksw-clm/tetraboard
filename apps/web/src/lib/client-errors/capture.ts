import { sameOriginPath, scrubMessage, stackFrames } from "./scrub";

export interface ClientErrors {
  setRoute(id: string): void;
  report(kind: "kit", error: unknown): void;
}

interface Options {
  route: string;
  send?: (body: string) => Promise<unknown> | void;
}

// 送信の開始や、イベントの値の読み出しに失敗しても画面には伝えない。
function listen<T>(handler: (value: T) => void) {
  return (value: T) => {
    try {
      handler(value);
    } catch {}
  };
}

export function installClientErrors(win: Window & typeof globalThis, { route, send }: Options) {
  try {
    const seen = new Set<string>();
    const origin = win.location.origin;
    let leaving = false;
    let capturing = false;
    const post =
      send ??
      ((body: string) =>
        win.fetch("/api/client-errors", {
          method: "POST",
          keepalive: true,
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body,
        }));

    function capture(
      kind: string,
      error: unknown,
      url = "",
      line = 0,
      col = 0,
      name = "",
      message = "",
    ) {
      if (leaving || capturing || seen.size >= 5 || win.navigator.onLine === false) return;
      capturing = true;
      try {
        let rawStack = "";
        if (error instanceof win.Error) {
          name = error.name;
          message = error.message;
          rawStack = error.stack || "";
        }
        if (name === "AbortError" || (url + rawStack).includes("-extension:")) return;
        if (
          /^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/.test(
            message,
          )
        )
          return;

        const pagePath = win.location.pathname;
        const file = sameOriginPath(url, origin);
        const path = file === pagePath ? null : file;
        const stack = stackFrames(rawStack, origin, pagePath);
        const source = path && line && col ? path + ":" + line + ":" + col : path || stack[0] || "";
        if (
          !source &&
          kind !== "csp" &&
          !(name === "SyntaxError" && (kind === "error" || kind === "rejection")) &&
          !/Failed to fetch dynamically imported module|Importing a module script failed\./.test(
            message,
          )
        )
          return;
        message = scrubMessage(message, origin);
        const key = JSON.stringify([kind, name, message, source]);
        if (seen.has(key)) return;
        seen.add(key);
        void post(JSON.stringify({ kind, route, name, message, source, stack }))?.catch(() => {});
      } finally {
        capturing = false;
      }
    }

    win.addEventListener(
      "error",
      listen((event: ErrorEvent) => {
        const target = event.target;
        if (target instanceof win.HTMLScriptElement) {
          return capture("resource", null, target.src, 0, 0, "script");
        } else if (
          target instanceof win.HTMLLinkElement &&
          /(?:^|\s)(stylesheet|modulepreload)(?:\s|$)/i.test(target.rel)
        ) {
          return capture("resource", null, target.href, 0, 0, "link");
        } else if (!(target instanceof win.Element)) {
          return capture(
            "error",
            event.error,
            event.filename,
            event.lineno,
            event.colno,
            "Error",
            event.message,
          );
        }
      }),
      true,
    );
    win.addEventListener(
      "unhandledrejection",
      listen((event: PromiseRejectionEvent) => {
        if (event.reason instanceof win.Error) return capture("rejection", event.reason);
      }),
    );
    win.addEventListener(
      "securitypolicyviolation",
      listen((event: SecurityPolicyViolationEvent) => {
        const { blockedURI, sourceFile, lineNumber, columnNumber, effectiveDirective } = event;
        if (
          (/^(inline|eval)$/.test(blockedURI) || sameOriginPath(blockedURI, origin)) &&
          (!sourceFile || sameOriginPath(sourceFile, origin))
        ) {
          return capture("csp", null, sourceFile, lineNumber, columnNumber, effectiveDirective);
        }
      }),
    );
    win.addEventListener("pagehide", () => {
      leaving = true;
    });
    const reportKit = listen((error: unknown) => capture("kit", error));
    win["__tbClientErrors"] = {
      setRoute(id) {
        route = id;
      },
      report: (_, error) => reportKit(error),
    };
  } catch {
    // 記録の仕組みを付けられなくても画面は動かす。
  }
}
