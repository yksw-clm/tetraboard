import { clientAddress } from "@tetraboard/client-address";
import type { PlayerId } from "@tetraboard/realtime-api";

/** 1 人（アカウント。ゲストを含む）が 1 つのルームに同時に開ける接続の数（ADR 0117 決定 2）。 */
export const PLAYER_CONNECTION_LIMIT = 4;
/** ログインしていない接続を、接続元のまとまりごとに 1 つのルームで開ける数（ADR 0117 決定 4）。 */
export const SOURCE_CONNECTION_LIMIT = 20;
/** 1 つのルームの接続の合計。席の人はこれを超えても入れる（ADR 0117 決定 3）。 */
export const ROOM_CONNECTION_LIMIT = 200;

/** 古い接続を閉じるときの理由。画面はこれを受けたら自動でつなぎ直さない。 */
export const REPLACED_CLOSE = { code: 4001, reason: "replaced" } as const;
/** 上限で断るときの理由。画面はこれを受けたら自動でつなぎ直さない。 */
export const ROOM_FULL_CLOSE = { code: 4002, reason: "room_full" } as const;

export interface LiveConnection<T> {
  readonly socket: T;
  readonly playerId: PlayerId | null;
  readonly source?: string;
  readonly acceptedAt: number;
}

export type Admission<T> =
  | { readonly ok: true; readonly replaced: readonly T[] }
  | { readonly ok: false };

/**
 * 新しい接続を受けるかと、受けるときに閉じる同じ人の古い接続を決める。
 * `live` は、いま生きている接続（OPEN で、閉じた通知を受けていないもの）。
 */
export function admitConnection<T>(
  live: readonly LiveConnection<T>[],
  incoming: {
    readonly playerId: PlayerId | null;
    readonly source: string;
    readonly seated: boolean;
  },
): Admission<T> {
  let replaced: T[] = [];
  if (incoming.playerId !== null) {
    const own = live
      .filter(({ playerId }) => playerId === incoming.playerId)
      .toSorted((a, b) => a.acceptedAt - b.acceptedAt);
    const excess = own.length + 1 - PLAYER_CONNECTION_LIMIT;
    if (excess > 0) replaced = own.slice(0, excess).map(({ socket }) => socket);
  } else {
    const sameSource = live.filter(
      ({ playerId, source }) => playerId === null && source === incoming.source,
    ).length;
    if (sameSource >= SOURCE_CONNECTION_LIMIT) return { ok: false };
  }
  if (!incoming.seated && live.length - replaced.length + 1 > ROOM_CONNECTION_LIMIT) {
    return { ok: false };
  }
  return { ok: true, replaced };
}

const SALT_KEY = "connection-source-salt";

/**
 * 接続元のまとまり（IPv4 はそのアドレス、IPv6 は /64。ADR 0008 決定 2）を、ルームごとの塩と混ぜて
 * 縮めた値にする。比べるためだけに使い、アドレスそのものは持たない。
 */
export async function connectionSource(kv: SyncKvStorage, request: Request): Promise<string> {
  let salt = kv.get<string>(SALT_KEY);
  if (salt === undefined) {
    salt = crypto.randomUUID();
    kv.put(SALT_KEY, salt);
  }
  const address = clientAddress(request) ?? "unknown";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}\n${address}`),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest, 0, 9)));
}
