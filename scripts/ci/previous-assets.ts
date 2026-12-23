// 前の版の画面の素材（/_app/immutable/）を、今回のビルドの出力に足す（ADR 0213）。
// 反映が広がる間や反映のあとも、前の版の HTML が指す素材を新しい版から返せるようにする。
// 前の版の素材を取れないときは警告だけ出して、反映は続ける。
//
// 使い方: bun scripts/ci/previous-assets.ts [verify] --mode staging|production <素材の出力のディレクトリ>
// verify は反映のあとに、サイトの Worker を通して一覧と前の版の素材が返るかを確かめ、返らなければ警告する。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export const keepDays = 7;
export const maxExtraFiles = 5000;
export const releasesPath = "_app/releases.json";
const immutableDir = "_app/immutable";

export type Release = { version: string; at: string; files: string[] };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const timeout = () => AbortSignal.timeout(15_000);

const extensions = new Map<string, RegExp>([
  ["js", /javascript/],
  ["css", /^text\/css/],
  ["avif", /^image\/avif/],
  ["webp", /^image\/webp/],
  ["png", /^image\/png/],
  ["svg", /^image\/svg\+xml/],
  ["mp3", /^audio\/(mpeg|mp3)/],
  ["woff2", /^font\/woff2/],
  ["wasm", /^application\/wasm/],
]);

/** 環境ごとのサイト。ステージングと本番の素材を混ぜないよう、取りに行く先は環境だけで決める。 */
export function originOf(mode: string): string {
  if (mode === "staging") return "https://next.tetraboard.net";
  if (mode === "production") return "https://tetraboard.net";
  throw new Error(`--mode は staging か production: ${mode}`);
}

/** `/_app/immutable/` の下の、ビルドが作る形の名前だけを通す。`..` や絶対パス、知らない種類は通さない。 */
export function isAssetName(name: unknown): name is string {
  if (typeof name !== "string" || name.length > 200) return false;
  const match = /^(?:[A-Za-z0-9_-]+\/){0,3}[A-Za-z0-9_-][A-Za-z0-9_.-]*\.([a-z0-9]+)$/.exec(name);
  return !!match && extensions.has(match[1]!) && !name.includes("..");
}

export function parseReleases(value: unknown): Release[] {
  const list = (value as { releases?: unknown } | null)?.releases;
  if (!Array.isArray(list)) throw new Error("releases.json の形が違います");
  const releases: Release[] = [];
  for (const item of list) {
    const { version, at, files } = (item ?? {}) as Record<string, unknown>;
    if (
      typeof version !== "string" ||
      !/^[\w.-]{1,40}$/.test(version) ||
      typeof at !== "string" ||
      Number.isNaN(Date.parse(at)) ||
      !Array.isArray(files) ||
      !files.every(isAssetName)
    )
      continue;
    releases.push({ version, at, files: [...new Set(files as string[])] });
  }
  return releases;
}

/** 新しい順に、7 日以内の版を、足す素材が上限を超えない所まで選ぶ。版の途中では切らない。 */
export function selectReleases(
  releases: Release[],
  current: ReadonlySet<string>,
  currentVersion: string,
  now: number,
): Release[] {
  const since = now - keepDays * 24 * 60 * 60 * 1000;
  const extra = new Set<string>();
  const selected: Release[] = [];
  const sorted = releases
    .filter((release) => release.version !== currentVersion && Date.parse(release.at) >= since)
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const release of sorted) {
    const added = release.files.filter((file) => !current.has(file) && !extra.has(file));
    if (extra.size + added.length > maxExtraFiles) break;
    added.forEach((file) => extra.add(file));
    selected.push(release);
  }
  return selected;
}

/** HTML や 404 のページ、種類の違う中身を入れない。 */
export function acceptable(name: string, response: Response, body: Uint8Array): boolean {
  if (response.status !== 200 || response.redirected) return false;
  const type = (response.headers.get("content-type") ?? "").toLowerCase();
  const extension = name.slice(name.lastIndexOf(".") + 1);
  if (type.includes("text/html") || !extensions.get(extension)!.test(type)) return false;
  const head = new TextDecoder().decode(body.subarray(0, 64)).trimStart().toLowerCase();
  return !head.startsWith("<!doctype") && !head.startsWith("<html");
}

function listFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(relative(root, path).split(sep).join("/"));
    }
  };
  walk(root);
  return files.toSorted();
}

async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>) {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await task(items[index]!);
      }
    }),
  );
  return results;
}

export type Result = { kept: string[]; added: number; warnings: string[] };

export async function carryPreviousAssets(options: {
  assets: string;
  origin: string;
  fetch?: Fetch;
  now?: number;
}): Promise<Result> {
  const { assets, origin, fetch: get = fetch, now = Date.now() } = options;
  const immutable = resolve(assets, immutableDir);
  const currentFiles = listFiles(immutable);
  if (currentFiles.length === 0) throw new Error(`今回のビルドの素材がありません: ${immutable}`);
  const currentVersion = JSON.parse(readFileSync(join(assets, "_app/version.json"), "utf8"))
    .version as string;
  const current = new Set(currentFiles);
  const warnings: string[] = [];

  let previous: Release[] = [];
  try {
    // 検索部分で、途中のキャッシュに残った古い一覧を避ける（素材は検索部分を見ずに返る）。
    const response = await get(`${origin}/${releasesPath}?t=${now}`, {
      headers: { "Cache-Control": "no-cache" },
      redirect: "manual",
      signal: timeout(),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    previous = parseReleases(await response.json());
  } catch (error) {
    warnings.push(`前の版の一覧を取れませんでした（${String(error)}）。今回の素材だけで上げます`);
  }

  let selected = selectReleases(previous, current, currentVersion, now);
  const wanted = [...new Set(selected.flatMap((release) => release.files))].filter(
    (file) => !current.has(file),
  );
  const fetched = new Map<string, Uint8Array>();
  await mapLimit(wanted, 16, async (file) => {
    try {
      const response = await get(`${origin}/${immutableDir}/${file}`, {
        redirect: "manual",
        signal: timeout(),
      });
      const body = new Uint8Array(await response.arrayBuffer());
      if (acceptable(file, response, body)) fetched.set(file, body);
    } catch {}
  });
  const dropped = selected.filter((release) =>
    release.files.some((file) => !current.has(file) && !fetched.has(file)),
  );
  if (dropped.length > 0) {
    warnings.push(
      `素材を取れなかった前の版を外しました: ${dropped.map((release) => release.version).join(", ")}`,
    );
    selected = selected.filter((release) => !dropped.includes(release));
  }

  const written = new Set<string>();
  for (const release of selected) {
    for (const file of release.files) {
      if (current.has(file) || written.has(file)) continue;
      const path = resolve(immutable, file);
      // 名前は確かめてあるが、書く先が素材のディレクトリの中かをもう一度見る。今回の素材は上書きしない。
      if (!path.startsWith(immutable + sep) || existsSync(path)) continue;
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, fetched.get(file)!);
      written.add(file);
    }
  }

  const releases: Release[] = [
    { version: currentVersion, at: new Date(now).toISOString(), files: currentFiles },
    ...selected,
  ];
  writeFileSync(join(assets, releasesPath), JSON.stringify({ releases }));
  return { kept: selected.map((release) => release.version), added: written.size, warnings };
}

/**
 * 反映のあと、新しい版の一覧が返り、前の版の素材（版ごとに 1 つ）が 200 で返るかを確かめる。
 * 反映が全部の拠点に届くまで待つので、一覧が新しい版になるまで間をあけて取り直す。
 */
export async function verifyDeployed(options: {
  assets: string;
  origin: string;
  fetch?: Fetch;
  wait?: (ms: number) => Promise<void>;
  attempts?: number;
}): Promise<string[]> {
  const { assets, origin, fetch: get = fetch, attempts = 12 } = options;
  const wait = options.wait ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const local = parseReleases(JSON.parse(readFileSync(join(assets, releasesPath), "utf8")));
  const [current, ...previous] = local;
  if (!current) return ["反映した一覧が読めません"];
  let served: Release[] | undefined;
  let last = "";
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await wait(10_000);
    try {
      const response = await get(`${origin}/${releasesPath}?t=${Date.now()}`, {
        redirect: "manual",
        signal: timeout(),
      });
      last = `HTTP ${response.status}`;
      if (response.status !== 200) continue;
      const releases = parseReleases(await response.json());
      last = `版 ${releases[0]?.version ?? "なし"}`;
      if (releases[0]?.version === current.version) {
        served = releases;
        break;
      }
    } catch (error) {
      last = String(error);
    }
  }
  if (!served) return [`反映した版の一覧（/${releasesPath}）が返りません（最後は ${last}）`];
  const warnings: string[] = [];
  const currentFiles = new Set(current.files);
  for (const release of previous) {
    const file = release.files.find((name) => !currentFiles.has(name));
    if (!file) continue;
    try {
      const response = await get(`${origin}/${immutableDir}/${file}`, {
        redirect: "manual",
        signal: timeout(),
      });
      const body = new Uint8Array(await response.arrayBuffer());
      if (!acceptable(file, response, body)) {
        warnings.push(
          `前の版 ${release.version} の素材が返りません: ${file}（HTTP ${response.status}）`,
        );
      }
    } catch (error) {
      warnings.push(`前の版 ${release.version} の素材を取れません: ${file}（${String(error)}）`);
    }
  }
  return warnings;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const verify = args[0] === "verify";
  if (verify) args.shift();
  const modeIndex = args.indexOf("--mode");
  const mode = modeIndex >= 0 ? args.splice(modeIndex, 2)[1] : undefined;
  const assets = args[0];
  if (!mode || !assets) {
    console.error(
      "使い方: bun scripts/ci/previous-assets.ts [verify] --mode staging|production <素材の出力のディレクトリ>",
    );
    process.exit(2);
  }
  if (verify) {
    const warnings = await verifyDeployed({ assets, origin: originOf(mode) });
    for (const warning of warnings) console.log(`::warning::${warning}（ADR 0213）`);
    if (warnings.length === 0)
      console.log("一覧と前の版の素材が Worker から返ることを確かめました");
  } else {
    const result = await carryPreviousAssets({ assets, origin: originOf(mode) });
    for (const warning of result.warnings) console.log(`::warning::${warning}`);
    console.log(
      `前の版の素材を ${result.added} 個足しました（残した版: ${result.kept.length} 個${
        result.kept.length ? `、${result.kept.join(", ")}` : ""
      }）`,
    );
  }
}
