import { bootReload } from "./boot-reload";
import { appPath, sameOriginPath, scrubMessage, stackFrames } from "./scrub";

export interface ClientErrors {
  setRoute(id: string): void;
  report(kind: "kit", error: unknown): void;
  /** ルートのレイアウトが hydrate した。これより後の失敗では開き直さない（ADR 0213）。 */
  ready(): void;
}

interface Options {
  route: string;
  /** 起動の読み込みに失敗したら開き直してよいか。フォームを送った結果のページでは false。 */
  reload?: boolean;
  send?: (body: string) => Promise<unknown> | void;
}

// 部品の import の失敗（Chromium・Firefox・Safari の文）。
const importFailed = /dynamically imported module|Importing a module script failed\./;

// 送信の開始や、イベントの値の読み出しに失敗しても画面には伝えない。
function listen<T>(handler: (value: T) => void) {
  return (value: T) => {
    try {
      handler(value);
    } catch {}
  };
}

export function installClientErrors(
  win: Window & typeof globalThis,
  { route, reload = false, send }: Options,
) {
  try {
    const seen = new Set<string>();
    const origin = win.location.origin;
    const boot = bootReload(win, reload);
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

        const path = appPath(url, origin);
        const stack = stackFrames(rawStack, origin);
        const source = path && line && col ? path + ":" + line + ":" + col : path || stack[0] || "";
        if (
          !source &&
          kind !== "csp" &&
          !(name === "SyntaxError" && (kind === "error" || kind === "rejection")) &&
          !importFailed.test(message)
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

    // 起動の読み込みの失敗。開き直しても直らなかったら、resource とは別の kind で 1 件だけ残す。
    function bootFailed(fatal: boolean, url: string, name: string, message = "") {
      boot.failed(fatal, () => capture("boot", null, url, 0, 0, name, message));
    }
    const built = (url: string) => url.startsWith(origin + "/_app/immutable/");
    // SvelteKit の起動の import や、起動の途中でページの部品を読めなかったときの失敗。
    const importError = (error: unknown) =>
      error instanceof win.Error &&
      importFailed.test(error.message) &&
      bootFailed(true, "", error.name, error.message);

    win.addEventListener(
      "error",
      listen((event: ErrorEvent) => {
        const target = event.target;
        const script = target instanceof win.HTMLScriptElement;
        if (
          script ||
          (target instanceof win.HTMLLinkElement &&
            /(?:^|\s)(stylesheet|modulepreload)(?:\s|$)/i.test(target.rel))
        ) {
          const url = script ? target.src : (target as HTMLLinkElement).href;
          const name = script ? "script" : "link";
          if (built(url)) bootFailed(false, url, name);
          return capture("resource", null, url, 0, 0, name);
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
        const reason = event.reason;
        importError(reason);
        if (reason instanceof win.Error) return capture("rejection", reason);
      }),
    );
    // Vite が後から読む部品（とその CSS）を読めなかった。画面が捕まえて代わりを出すときも来る。
    win.addEventListener(
      "vite:preloadError",
      listen(() => bootFailed(true, "", "preload")),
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
    // SvelteKit が起動の途中でページの部品を読めないと、エラーの画面を出して handleError に渡す。
    const reportKit = listen((error: unknown) => {
      importError(error);
      capture("kit", error);
    });
    win["__tbClientErrors"] = {
      setRoute(id) {
        route = id;
      },
      report: (_, error) => reportKit(error),
      ready: listen<void>(() => boot.ready()),
    };
  } catch {
    // 記録の仕組みを付けられなくても画面は動かす。
  }
}
