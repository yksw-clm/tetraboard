// 使い方: bun scripts/perf/measure.ts --origin https://next.tetraboard.net --runs 3 --states cold,warm,guest / /games/shogi /games/shogi/practice
// 初回は bunx playwright install chromium を実行する。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type BrowserContext, type Page } from "playwright";
import playwright from "playwright/package.json";

const { values, positionals: paths } = parseArgs({
  allowPositionals: true,
  options: {
    origin: { type: "string" },
    runs: { type: "string", default: "3" },
    states: { type: "string", default: "cold,warm,guest" },
    cpu: { type: "string", default: "4" },
    network: { type: "string", default: "slow4g" },
    block: { type: "string" },
    out: { type: "string" },
  },
});

if (!values.origin || !paths.length) throw new Error("--origin と測るパスを指定する");
const origin = new URL(values.origin);
if (!["http:", "https:"].includes(origin.protocol) || origin.href !== origin.origin + "/") {
  throw new Error("--origin には HTTP または HTTPS のオリジンを指定する");
}
// 旧版のホストは測らない（ADR 0086）。切り替えのあとは tetraboard.net と www を外す。
// 旧版の開発用の dev.tetraboard.net は、旧版を消すまで止めておく。
if (
  ["tetraboard.net", "www.tetraboard.net", "dev.tetraboard.net"].includes(
    origin.hostname.replace(/\.$/, ""),
  )
) {
  throw new Error("旧版のホストは計測対象外です。手元のビルドかステージングを指定してください");
}
const targets = paths.map((path) => {
  const url = new URL(path, origin);
  if (!path.startsWith("/") || url.origin !== origin.origin) {
    throw new Error("測るパスは / から始まる同じオリジンのパスにする");
  }
  return url.href;
});
const runs = Number(values.runs);
if (!Number.isSafeInteger(runs) || runs < 1) throw new Error("--runs は正の整数にする");
const states = [...new Set(values.states.split(","))];
if (states.some((state) => !["cold", "warm", "guest"].includes(state))) {
  throw new Error("--states は cold,warm,guest から選ぶ");
}
const cpu = Number(values.cpu);
if (!Number.isFinite(cpu) || cpu < 1) throw new Error("--cpu は 1 以上の数にする");
if (values.network !== "slow4g" && values.network !== "none") {
  throw new Error("--network は slow4g または none にする");
}
const block = values.block === undefined ? undefined : new RegExp(values.block);

const device = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  locale: "ja-JP",
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
};

type PaintEntry = PerformanceEntry & { element: Element | null; url: string };
type ShiftEntry = PerformanceEntry & { hadRecentInput: boolean; value: number };
type InteractionEntry = PerformanceEventTiming & { interactionId: number };

function observePage() {
  performance.setResourceTimingBufferSize(2000);
  const metrics = {
    fcp: null as number | null,
    lcp: null as number | null,
    lcpElement: null as { tag: string | null; class: string | null; file: string | null } | null,
    board: null as number | null,
    cls: 0,
    inp: null as number | null,
  };
  Object.assign(window, { perfMetrics: metrics });

  const boardObserver = new MutationObserver(() => {
    if (!document.querySelector("[data-room-board] > *")) return;
    metrics.board = performance.now();
    boardObserver.disconnect();
  });
  boardObserver.observe(document, { childList: true, subtree: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.name === "first-contentful-paint") metrics.fcp = entry.startTime;
    }
  }).observe({ type: "paint", buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PaintEntry[]) {
      metrics.lcp = entry.startTime;
      metrics.lcpElement = {
        tag: entry.element?.localName ?? null,
        class: entry.element?.getAttribute("class") ?? null,
        file:
          entry.url && !entry.url.startsWith("data:")
            ? (new URL(entry.url).pathname.split("/").at(-1) ?? null)
            : null,
      };
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });

  let windowStart = -Infinity;
  let lastShift = -Infinity;
  let windowScore = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as ShiftEntry[]) {
      if (entry.hadRecentInput) continue;
      if (entry.startTime - lastShift >= 1000 || entry.startTime - windowStart >= 5000) {
        windowStart = entry.startTime;
        windowScore = 0;
      }
      windowScore += entry.value;
      lastShift = entry.startTime;
      metrics.cls = Math.max(metrics.cls, windowScore);
    }
  }).observe({ type: "layout-shift", buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as InteractionEntry[]) {
      if (entry.interactionId) metrics.inp = Math.max(metrics.inp ?? 0, entry.duration);
    }
  }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  return metrics;
}

type ResourceKind = "js" | "css" | "img" | "font" | "audio" | "data" | "other" | "html";
type Sizes = { count: number; transferSize: number; encodedBodySize: number };

async function readMetrics(page: Page) {
  return page.evaluate(() => {
    // ページで動く関数に含め、Playwright が一緒に渡せるようにする。
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    function kind(entry: PerformanceResourceTiming, pathname: string): ResourceKind {
      if (/\.(?:m?js)$/i.test(pathname) || entry.initiatorType === "script") return "js";
      if (/\.css$/i.test(pathname)) return "css";
      if (
        /\.(?:png|webp|jpe?g|svg|avif|gif|ico)$/i.test(pathname) ||
        entry.initiatorType === "img"
      ) {
        return "img";
      }
      if (/\.(?:woff2?|ttf|otf)$/i.test(pathname)) return "font";
      if (/\.(?:mp3|ogg|wav|m4a|aac|flac)$/i.test(pathname) || entry.initiatorType === "audio") {
        return "audio";
      }
      if (/\.json$/i.test(pathname) || pathname.startsWith("/api/")) return "data";
      return "other";
    }

    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const by: Partial<Record<ResourceKind, Sizes>> = {};
    const resources = [
      nav,
      ...(performance.getEntriesByType("resource") as PerformanceResourceTiming[]),
    ]
      .filter((entry) => !entry.name.startsWith("data:"))
      .map((entry) => {
        const pathname = new URL(entry.name).pathname;
        const type = entry === nav ? "html" : kind(entry, pathname);
        const sizes = (by[type] ??= { count: 0, transferSize: 0, encodedBodySize: 0 });
        sizes.count++;
        sizes.transferSize += entry.transferSize;
        sizes.encodedBodySize += entry.encodedBodySize;
        return {
          type,
          file: type === "html" ? "(HTML)" : pathname.split("/").at(-1),
          start: entry.startTime,
          end: entry.responseEnd,
          transferSize: entry.transferSize,
          encodedBodySize: entry.encodedBodySize,
        };
      })
      .toSorted((a, b) => a.start - b.start);

    const metrics = (window as Window & { perfMetrics: ReturnType<typeof observePage> })
      .perfMetrics;
    return { ...metrics, ttfb: nav.responseStart, load: nav.loadEventEnd, by, resources };
  });
}

async function openPage(context: BrowserContext, url: string) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (values.network === "slow4g") {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 562.5,
      downloadThroughput: (1474.56 * 1024) / 8,
      uploadThroughput: (675 * 1024) / 8,
    });
  }
  if (cpu !== 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  const response = await page.goto(url, { waitUntil: "load", timeout: 120_000 });
  if (!response?.ok())
    throw new Error(`ページを開けなかった (${response?.status() ?? "応答なし"})`);
  return page;
}

async function measure(context: BrowserContext, url: string, state: string) {
  if (block) await context.route(block, (route) => route.abort());
  await context.addInitScript(observePage);
  if (state === "warm") {
    const warmup = await openPage(context, url);
    await Bun.sleep(4000);
    await warmup.close();
  }
  const page = await openPage(context, url);
  await Bun.sleep(3000);
  const menu = page
    .locator(
      'button[aria-label="ナビゲーションを開く"]:visible, button[aria-label="メニュー"]:visible',
    )
    .first();
  const tapped = await menu.isVisible();
  if (tapped) {
    await menu.tap({ timeout: 5000 });
    await Bun.sleep(1500);
  }
  return { ...(await readMetrics(page)), tapped };
}

type Measurement = Awaited<ReturnType<typeof measure>>;
const ms = (value: number) => value.toFixed(0);
const kib = (value: number) => (value / 1024).toFixed(1);
const cls = (value: number) => value.toFixed(3);

function range(samples: (number | null)[], format = ms) {
  const sorted = samples.filter((value) => value !== null).toSorted((a, b) => a - b);
  if (!sorted.length) return "—";
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return `${format(median)} (${format(sorted[0])}〜${format(sorted.at(-1)!)})`;
}

function maximum(samples: (number | null)[], format = ms) {
  const measured = samples.filter((value) => value !== null);
  return measured.length ? format(Math.max(...measured)) : "—";
}

function transfers(rows: Measurement[], kind: ResourceKind) {
  return `${range(rows.map((row) => row.by[kind]?.count ?? 0))} / ${range(
    rows.map((row) => row.by[kind]?.transferSize ?? 0),
    kib,
  )}`;
}

const browser = await chromium.launch();
const versions = { chromium: browser.version(), playwright: playwright.version };
console.log(`Chromium ${versions.chromium} / Playwright ${versions.playwright}`);
let temporaryDirectory: string | undefined;
const results: (Measurement & { state: string; path: string; run: number })[] = [];
const summary: string[] = [];
try {
  let storageState: string | undefined;
  if (states.includes("guest")) {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "tetraboard-perf-"));
    storageState = join(temporaryDirectory, "guest.json");
    const guest = await browser.newContext(device);
    try {
      const response = await guest.request.post(new URL("/api/session/guest", origin).href, {
        headers: { origin: origin.origin },
        maxRedirects: 0,
      });
      if (!response.ok()) throw new Error(`ゲストを作れなかった (${response.status()})`);
      await guest.storageState({ path: storageState });
    } finally {
      await guest.close();
    }
  }

  for (const [index, url] of targets.entries()) {
    const path = paths[index].replace(/^\/(matches|users)\/[^/?#]+.*$/, "/$1/<id>");
    for (const state of states) {
      const rows: Measurement[] = [];
      for (let run = 1; run <= runs; run++) {
        if (results.length > 0) await Bun.sleep(1000);
        const context = await browser.newContext({
          ...device,
          ...(state === "guest" ? { storageState } : {}),
          ...(block ? { serviceWorkers: "block" } : {}),
        });
        try {
          const row = await measure(context, url, state);
          rows.push(row);
          results.push({ ...row, path, state, run });
          const time = (value: number | null) => (value === null ? "—" : ms(value));
          const notable = row.resources
            .filter(({ type }) => type === "img" || type === "audio")
            .map(
              ({ file, start, encodedBodySize }) =>
                `${file}@${ms(start)}ms ${kib(encodedBodySize)}KiB`,
            );
          const element = row.lcpElement;
          console.log(
            `${path} ${state} #${run} TTFB=${time(row.ttfb)} FCP=${time(row.fcp)} LCP=${time(row.lcp)} 盤=${time(row.board)} CLS=${cls(row.cls)} INP=${time(row.inp)} load=${time(row.load)} JS=${row.by.js?.count ?? 0}/${kib(row.by.js?.transferSize ?? 0)}KiB`,
            element ? JSON.stringify(element) : "",
            notable.join(", "),
          );
        } finally {
          await context.close();
        }
      }
      summary.push(
        [
          path.replaceAll("|", "\\|"),
          state,
          range(rows.map((row) => row.ttfb)),
          range(rows.map((row) => row.fcp)),
          range(rows.map((row) => row.lcp)),
          range(rows.map((row) => row.board)),
          maximum(
            rows.map((row) => row.cls),
            cls,
          ),
          maximum(rows.map((row) => row.inp)),
          ...(["js", "css", "img", "audio"] as const).map((kind) => transfers(rows, kind)),
        ].join(" | "),
      );
    }
  }
  console.log("\n時間は ms。転送量は KiB。中央値（最小〜最大）。— は観測なし。\n");
  console.log(
    "| ページ | 状態 | TTFB | FCP | LCP | 盤 | CLS 最大 | INP 近似最大 | JS 数 / 転送 | CSS 数 / 転送 | 画像 数 / 転送 | 音 数 / 転送 |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const row of summary) console.log(`| ${row} |`);
  if (values.out) {
    await writeFile(
      values.out,
      JSON.stringify(
        {
          versions,
          origin: origin.origin,
          cpu,
          network: values.network,
          block: values.block,
          results,
        },
        null,
        2,
      ) + "\n",
    );
  }
} finally {
  try {
    await browser.close();
  } finally {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
