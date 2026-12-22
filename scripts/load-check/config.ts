export const limits = Object.freeze({ connections: 400, rooms: 80, guests: 200, minutes: 90 });

const origins = Object.freeze({
  staging: "https://next.tetraboard.net",
  local: "http://localhost:5173",
  loopback: "http://127.0.0.1:5173",
});
type Target = "local" | "staging";

export interface Stage {
  rooms: number;
  spectators: number;
  concentrated?: number;
  lobby?: boolean;
}

const stages: Record<string, Stage> = {
  L1: { rooms: 2, spectators: 4 },
  L2: { rooms: 6, spectators: 10, lobby: true },
  S1: { rooms: 2, spectators: 10 },
  S2: { rooms: 10, spectators: 10 },
  S3: { rooms: 30, spectators: 10 },
  S4: { rooms: 80, spectators: 10, lobby: true },
  S5: { rooms: 80, spectators: 10, concentrated: 100, lobby: true },
};

export const gameIds = [
  "shogi",
  "reversi",
  "gomoku",
  "four-shogi",
  "four-reversi",
  "four-gomoku",
] as const;
export type GameId = (typeof gameIds)[number];

export function options(args: string[]) {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]!;
    const value = args[i + 1];
    if (
      ![
        "--target",
        "--stages",
        "--out",
        "--minutes",
        "--cpu-percent",
        "--moves-min",
        "--moves-max",
      ].includes(flag) ||
      !value ||
      value.startsWith("--") ||
      values.has(flag)
    ) {
      throw new Error("引数が不正です。docs/load-check.md を参照してください。");
    }
    values.set(flag, value);
  }
  const target = values.get("--target");
  if (target !== "local" && target !== "staging")
    throw new Error("--target は local または staging を指定してください。");
  const names = (values.get("--stages") ?? (target === "local" ? "L1,L2" : "S1,S2,S3,S4,S5")).split(
    ",",
  );
  const prefix = target === "local" ? "L" : "S";
  if (
    names.some(
      (name, i) =>
        !name.startsWith(prefix) ||
        !Object.hasOwn(stages, name) ||
        (i > 0 && name <= names[i - 1]!),
    )
  ) {
    throw new Error("--stages は送り先に対応する段を昇順で指定してください。");
  }
  function number(flag: string, fallback: number, min: number, max: number) {
    const value = Number(values.get(flag) ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max)
      throw new Error(`${flag} は ${min}〜${max} の整数を指定してください。`);
    return value;
  }
  const movesMin = number("--moves-min", 20, 1, 60);
  return {
    target: target as Target,
    stages: names.map((name) => ({ name, ...stages[name]! })),
    out: values.get("--out"),
    minutes: number("--minutes", limits.minutes, 2, limits.minutes),
    cpuPercent: number("--cpu-percent", 25, 0, 100),
    movesMin,
    movesMax: number("--moves-max", 60, movesMin, 60),
  };
}

export function originFor(target: Target) {
  return origins[target];
}

export function endpoint(origin: string, path: string, ticket?: string) {
  const url = new URL(path, origin);
  if (
    !Object.values(origins).some((allowed) => allowed === origin && url.origin === allowed) ||
    url.username ||
    url.password
  ) {
    throw new Error("送り先が許可されていません。");
  }
  if (ticket !== undefined) {
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
  }
  return url;
}

export function label(n: number) {
  return `負荷確認${String(n).padStart(3, "0")}`;
}
