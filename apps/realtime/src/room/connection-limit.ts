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
  /** 最後の心拍か受け付けから 45 秒を過ぎたか。過ぎた接続は数に入れない（ADR 0117 決定 7）。 */
  readonly stale: boolean;
  /** 退室していない席の人の接続か。席の人の途絶えた接続は心拍の見回りが閉じる（ADR 0044）。 */
  readonly seated: boolean;
}

export type Admission<T> =
  | {
      readonly ok: true;
      /** 同じ人の接続のうち、入れ替えで閉じるもの。 */
      readonly replaced: readonly T[];
      /** 心拍の途絶えた観戦者の接続のうち、場所を空けるために閉じるもの。 */
      readonly stale: readonly T[];
    }
  | { readonly ok: false };

const oldestFirst = (a: { acceptedAt: number }, b: { acceptedAt: number }) =>
  a.acceptedAt - b.acceptedAt;

/**
 * 新しい接続を受けるかと、受けるときに閉じる接続を決める。
 * `live` は、OPEN で、閉じた通知を受けていない接続。心拍の途絶えたものも含む。
 * 心拍の途絶えた接続は、上限の数には入れない。上限を超える分の場所が要るときにだけ、古い順に閉じる。
 */
export function admitConnection<T>(
  live: readonly LiveConnection<T>[],
  incoming: {
    readonly playerId: PlayerId | null;
    readonly source: string;
    readonly seated: boolean;
  },
): Admission<T> {
  const replaced: T[] = [];
  const stale: T[] = [];
  const closing = new Set<T>();
  const remaining = (group: readonly LiveConnection<T>[]) =>
    group.filter(({ socket }) => !closing.has(socket));
  // 上限を超える分だけ、心拍の途絶えた観戦者の接続を古い順に閉じる。
  const makeRoom = (group: readonly LiveConnection<T>[], limit: number) => {
    const rest = remaining(group);
    let excess = rest.length + 1 - limit;
    for (const connection of rest.filter((c) => c.stale && !c.seated).toSorted(oldestFirst)) {
      if (excess <= 0) break;
      stale.push(connection.socket);
      closing.add(connection.socket);
      excess--;
    }
  };

  if (incoming.playerId !== null) {
    // 同じ人の接続は、心拍の途絶えたものを先に、そのあとは古い順に閉じる。
    const own = live
      .filter(({ playerId }) => playerId === incoming.playerId)
      .toSorted((a, b) => Number(b.stale) - Number(a.stale) || oldestFirst(a, b));
    for (const { socket } of own.slice(0, Math.max(0, own.length + 1 - PLAYER_CONNECTION_LIMIT))) {
      replaced.push(socket);
      closing.add(socket);
    }
  } else {
    const sameSource = live.filter(
      ({ playerId, source }) => playerId === null && source === incoming.source,
    );
    if (sameSource.filter((c) => !c.stale).length >= SOURCE_CONNECTION_LIMIT) return { ok: false };
    makeRoom(sameSource, SOURCE_CONNECTION_LIMIT);
  }
  const fresh = remaining(live).filter((c) => !c.stale);
  if (!incoming.seated && fresh.length + 1 > ROOM_CONNECTION_LIMIT) return { ok: false };
  makeRoom(live, ROOM_CONNECTION_LIMIT);
  return { ok: true, replaced, stale };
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
