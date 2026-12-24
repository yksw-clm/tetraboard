import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, truncateSync } from "node:fs";
import { createInterface } from "node:readline";
import type { Position, PlayAction } from "../src/index.ts";
import { encode } from "../src/cpu/position.ts";

const pieces = {
  rook: "R",
  bishop: "B",
  gold: "G",
  silver: "S",
  knight: "N",
  lance: "L",
  pawn: "P",
};
const ranks = "abcdefghi";
const square = ({ x, y }: Position) => String(9 - x) + ranks[y];
export function toUsiAction(action: PlayAction): string {
  return action.type === "move"
    ? square(action.from) + square(action.to) + (action.promote ? "+" : "")
    : pieces[action.piece] + "*" + square(action.to);
}

const coordinates = (file: string, rank: string): Position => ({
  x: 9 - Number(file),
  y: ranks.indexOf(rank),
});
export function usiToMove(move: string): number {
  const normal = /^([1-9])([a-i])([1-9])([a-i])(\+)?$/.exec(move);
  if (normal) {
    return encode({
      type: "move",
      from: coordinates(normal[1]!, normal[2]!),
      to: coordinates(normal[3]!, normal[4]!),
      promote: !!normal[5],
    });
  }
  const drop = /^([RBGSNLP])\*([1-9])([a-i])$/.exec(move);
  const piece =
    drop &&
    (Object.keys(pieces) as (keyof typeof pieces)[]).find((kind) => pieces[kind] === drop[1]);
  if (drop && piece) return encode({ type: "drop", piece, to: coordinates(drop[2]!, drop[3]!) });
  throw new Error("USI の手が不正です: " + move);
}

export type Candidate = { move: string; score: number };
/** 定跡に残す手の、最善からの幅（cp）。最初の 4 手は広く残して、初手から散らす。 */
export const bookMargin = (ply: number) => (ply < 4 ? 150 : 60);
/** 定跡の手の重みの温度（cp）。重みは exp((点 - 最善) / 温度)。 */
export const BOOK_TEMPERATURE = 25;
export type BookSample = { moves: string[]; reach: number; candidates: Candidate[] };
export type GameSample = {
  seed: number;
  nodes: number;
  result: number;
  reason: string;
  moves: string[];
  scores: (number | null)[];
};

export function numberArg(
  value: string | undefined,
  name: string,
  min: number,
  integer = true,
): number {
  const number = Number(value);
  if (
    !value?.trim() ||
    !Number.isFinite(number) ||
    number < min ||
    (integer && !Number.isSafeInteger(number))
  ) {
    throw new Error(name + " の値が不正です: " + value);
  }
  return number;
}

export function* readJsonLines<T>(path: string): Generator<T> {
  const lines = readFileSync(path, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line) as T;
    } catch (cause) {
      throw new Error(path + ":" + (index + 1) + " の JSON が不正です", { cause });
    }
  }
}

// 末尾の書きかけの行だけを除いて再開する。
export function resumeJsonLines<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  const contents = readFileSync(path);
  if (contents.length && contents.at(-1) !== 10) {
    const lastNewline = contents.lastIndexOf(10);
    try {
      JSON.parse(contents.subarray(lastNewline + 1).toString());
      appendFileSync(path, "\n");
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      truncateSync(path, lastNewline + 1);
    }
  }
  return [...readJsonLines<T>(path)];
}

export function appendJsonLine(path: string, record: object): void {
  appendFileSync(path, JSON.stringify(record) + "\n");
}

export type EngineSpec = {
  bin: string;
  nodes: number;
  cwd?: string;
  options?: Record<string, string | number | boolean>;
};

export function engineSpec(json: string): EngineSpec {
  const spec = JSON.parse(json) as EngineSpec;
  if (!spec?.bin || typeof spec.bin !== "string") throw new Error("USI の bin を指定してください");
  const nodes = numberArg(String(spec.nodes), "nodes", 1);
  if (spec.cwd !== undefined && typeof spec.cwd !== "string") {
    throw new Error("USI の cwd は文字列で指定してください");
  }
  if (
    spec.options !== undefined &&
    (spec.options === null ||
      Array.isArray(spec.options) ||
      typeof spec.options !== "object" ||
      Object.values(spec.options).some(
        (value) => !["string", "number", "boolean"].includes(typeof value),
      ))
  ) {
    throw new Error("USI の options はオプション名と値の対応で指定してください");
  }
  return { ...spec, nodes };
}

export async function openUsi(spec: EngineSpec) {
  const child = spawn(spec.bin, [], { cwd: spec.cwd, stdio: ["pipe", "pipe", "inherit"] });
  const stdout = createInterface({ input: child.stdout });
  let pending:
    | {
        accept: (line: string) => boolean;
        resolve: (line: string) => void;
        reject: (error: Error) => void;
      }
    | undefined;
  let failure: Error | undefined;
  let candidates = new Map<number, Candidate>();
  const fail = (error: Error) => {
    failure ??= error;
    pending?.reject(error);
    pending = undefined;
  };
  child.on("error", fail);
  child.stdin.on("error", fail);
  stdout.on("close", () => fail(new Error("USI の出力が閉じました: " + spec.bin)));
  stdout.on("line", (raw) => {
    const line = raw.trim();
    if (line.startsWith("info ")) {
      const score = / score (cp|mate) ([+-]?\d+|[+-])(?= |$)/.exec(line);
      const move = / pv (\S+)/.exec(line)?.[1];
      if (score && move) {
        const value =
          score[1] === "cp" ? Number(score[2]) : score[2]!.startsWith("-") ? -30000 : 30000;
        const pv = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
        if (Number.isFinite(value)) candidates.set(pv, { move, score: value });
      }
    }
    if (pending?.accept(line)) {
      pending.resolve(line);
      pending = undefined;
    }
  });

  const send = (command: string) => child.stdin.write(command + "\n");
  function request(commands: string[], accept: (line: string) => boolean): Promise<string> {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      pending = { accept, resolve, reject };
      for (const command of commands) send(command);
    });
  }
  function close() {
    if (!failure) child.stdin.end("quit\n");
    child.kill();
    stdout.close();
  }

  try {
    await request(["usi"], (line) => line === "usiok");
    const options = Object.entries(spec.options ?? {}).map(([name, value]) => {
      if (/[\r\n]/.test(name + value)) throw new Error("USI のオプションに改行は使えません");
      return "setoption name " + name + " value " + value;
    });
    await request([...options, "isready"], (line) => line === "readyok");
    return {
      newGame: () => send("usinewgame"),
      async think(moves: readonly string[], nodes = spec.nodes, multi?: number) {
        candidates = new Map();
        const commands = multi === undefined ? [] : ["setoption name MultiPV value " + multi];
        commands.push(
          moves.length ? "position startpos moves " + moves.join(" ") : "position startpos",
        );
        commands.push("go nodes " + nodes);
        const answer = await request(commands, (line) => line.startsWith("bestmove "));
        return { best: answer.split(/\s+/)[1]!, candidates: [...candidates.values()] };
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
