import { runInDurableObject } from "cloudflare:test";

/** ルームの Durable Object が書いた行の数。料金の「書いた行」に数えられるものを分けて持つ。 */
export interface StorageWrites {
  /** SQL の文が書いた行（カーソルの rowsWritten の合計）。文によっては索引の行も含む。 */
  readonly sqlRows: number;
  /** 同期の KV（storage.kv）の put と delete の回数。1 回 1 行。 */
  readonly kvRows: number;
  /** setAlarm の回数。1 回 1 行。 */
  readonly alarmSets: number;
  /** deleteAlarm の回数。料金の表に書かれていないので合計に入れない。 */
  readonly alarmDeletes: number;
  readonly total: number;
  /** 文ごとの SQL の行（空白を詰めた文の先頭 60 文字で分ける）。 */
  readonly byStatement: Readonly<Record<string, number>>;
}

/**
 * fn を実行するあいだに、stub の Durable Object が書いた行を数える。
 * 同じ isolate の SqlStorage・SyncKvStorage・DurableObjectStorage の prototype を差し替えて数え、終わったら戻す。
 */
export async function countStorageWrites(
  stub: DurableObjectStub,
  fn: () => Promise<unknown>,
): Promise<StorageWrites> {
  const cursors: {
    statement: string;
    cursor: SqlStorageCursor<Record<string, SqlStorageValue>>;
  }[] = [];
  let kvRows = 0;
  let alarmSets = 0;
  let alarmDeletes = 0;
  const restore: (() => void)[] = [];
  const patch = <T extends object, K extends keyof T>(
    target: T,
    key: K,
    wrap: (original: T[K]) => T[K],
  ) => {
    const original = target[key];
    target[key] = wrap(original);
    restore.push(() => {
      target[key] = original;
    });
  };
  await runInDurableObject(stub, (_, state) => {
    const sqlProto = Object.getPrototypeOf(state.storage.sql) as SqlStorage;
    patch(
      sqlProto,
      "exec",
      (original) =>
        function (this: SqlStorage, query: string, ...bindings: unknown[]) {
          const cursor = (original as SqlStorage["exec"]).call(this, query, ...bindings);
          cursors.push({ statement: query.trim().replace(/\s+/g, " ").slice(0, 60), cursor });
          return cursor;
        } as SqlStorage["exec"],
    );
    const kvProto = Object.getPrototypeOf(state.storage.kv) as SyncKvStorage;
    for (const key of ["put", "delete"] as const) {
      patch(
        kvProto,
        key,
        (original) =>
          function (this: SyncKvStorage, ...args: unknown[]) {
            kvRows++;
            return (original as (...a: unknown[]) => unknown).apply(this, args);
          } as never,
      );
    }
    const storageProto = Object.getPrototypeOf(state.storage) as DurableObjectStorage;
    patch(
      storageProto,
      "setAlarm",
      (original) =>
        function (this: DurableObjectStorage, ...args: unknown[]) {
          alarmSets++;
          return (original as (...a: unknown[]) => unknown).apply(this, args);
        } as never,
    );
    patch(
      storageProto,
      "deleteAlarm",
      (original) =>
        function (this: DurableObjectStorage, ...args: unknown[]) {
          alarmDeletes++;
          return (original as (...a: unknown[]) => unknown).apply(this, args);
        } as never,
    );
  });
  try {
    await fn();
  } finally {
    for (const undo of restore.toReversed()) undo();
  }
  const byStatement: Record<string, number> = {};
  let sqlRows = 0;
  for (const { statement, cursor } of cursors) {
    const rows = cursor.rowsWritten;
    if (rows === 0) continue;
    sqlRows += rows;
    byStatement[statement] = (byStatement[statement] ?? 0) + rows;
  }
  return {
    sqlRows,
    kvRows,
    alarmSets,
    alarmDeletes,
    total: sqlRows + kvRows + alarmSets,
    byStatement,
  };
}
