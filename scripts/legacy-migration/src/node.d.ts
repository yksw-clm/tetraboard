// 移行と復元の道具が使う Node 標準 API の型。
declare module "node:buffer" {
  export const Buffer: { byteLength(value: string): number };
}
declare module "node:fs" {
  export function createReadStream(
    path: string,
    options: { encoding: "utf8" },
  ): AsyncIterable<string>;
  export function openSync(path: string, flags: "r"): number;
  export function closeSync(fd: number): void;
  export function readSync(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ): number;
  export function lstatSync(
    path: string,
    options: { throwIfNoEntry: false },
  ): { isDirectory(): boolean; isFile(): boolean } | undefined;
  export function linkSync(existingPath: string, newPath: string): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): void;
  export function mkdtempSync(prefix: string): string;
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string): Uint8Array;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function realpathSync(path: string): string;
  export function renameSync(oldPath: string, newPath: string): void;
  export function rmdirSync(path: string): void;
  export function rmSync(path: string, options: { recursive?: boolean; force?: boolean }): void;
  export function symlinkSync(target: string, path: string): void;
  export function writeFileSync(
    path: string,
    content: string | Uint8Array,
    options?: { mode?: number; flag?: string },
  ): void;
}
declare module "node:path" {
  export const sep: string;
  export function basename(path: string): string;
  export function dirname(path: string): string;
  export function isAbsolute(path: string): boolean;
  export function join(...paths: string[]): string;
  export function relative(from: string, to: string): string;
  export function resolve(...paths: string[]): string;
}
declare module "node:url" {
  export function fileURLToPath(url: URL): string;
}
declare module "node:process" {
  const process: {
    argv: string[];
    env: Record<string, string | undefined>;
    platform: string;
    exitCode?: number;
  };
  export default process;
}
declare module "node:os" {
  export function tmpdir(): string;
}
declare module "node:crypto" {
  interface Hash {
    update(data: string): Hash;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: string): Hash;
}
declare module "node:child_process" {
  export function spawnSync(
    command: string,
    args: string[],
    options: {
      cwd?: string;
      env?: Record<string, string | undefined>;
      encoding: "utf8" | "latin1";
      stdio?: ["ignore", "pipe", "pipe"];
      maxBuffer?: number;
      timeout?: number;
    },
  ): { status: number | null; stdout: string; stderr: string; error?: Error & { code?: string } };
}
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string, options?: { enableForeignKeyConstraints?: boolean });
    exec(sql: string): void;
    prepare(sql: string): {
      all(...params: (string | number)[]): Record<string, unknown>[];
      get(...params: string[]): Record<string, unknown> | undefined;
      run(...params: (string | number)[]): void;
    };
    close(): void;
  }
}

declare module "node:util" {
  export function isDeepStrictEqual(left: unknown, right: unknown): boolean;
  export function stripVTControlCharacters(value: string): string;
}
