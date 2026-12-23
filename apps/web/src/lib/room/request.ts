import { createGuestSession } from "#lib/guest-session.ts";
/** ロビーとルームの両方が使う要求。ルームの接続の部品（`connection.ts`）をロビーに読ませないよう分ける。 */
export async function post(
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
) {
  return fetch(url, {
    method: "POST",
    ...(signal ? { signal } : {}),
    ...(body === undefined
      ? headers
        ? { headers }
        : {}
      : {
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        }),
  });
}

export type JoinResult =
  | { readonly ok: true; readonly guestCreated: boolean }
  | {
      readonly ok: false;
      readonly code: string | undefined;
      readonly guestCreated: boolean;
      readonly roomId?: string;
    };

/**
 * 参加の API（`POST /api/rooms/:roomId/join`）を呼ぶ、ただ 1 つの場所。
 * `seat` を省くと、ルームが空いている席のうち最初の席に座らせる。セッションがなければ
 * （`guestFirst` か `401`）ゲストのセッションを作って呼び直す。通信の失敗は `code` のない失敗にする。
 * `guestCreated` が真なら、セッションが変わったので、つながっている接続は券を取り直す。
 */
export async function requestJoin(
  roomId: string,
  {
    seat,
    guestFirst = false,
    cancelled = () => false,
  }: { seat?: number; guestFirst?: boolean; cancelled?: () => boolean } = {},
): Promise<JoinResult> {
  const url = `/api/rooms/${encodeURIComponent(roomId)}/join`;
  const body = seat === undefined ? {} : { seat };
  let guestCreated = false;
  async function createGuest() {
    const guest = await createGuestSession();
    if (!guest.ok) throw new Error("guest");
    guestCreated = true;
  }
  try {
    if (guestFirst) await createGuest();
    let response = await post(url, body);
    if (response.status === 401 && !cancelled()) {
      await createGuest();
      if (!cancelled()) response = await post(url, body);
    }
    if (response.ok) return { ok: true, guestCreated };
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: string };
      roomId?: unknown;
    } | null;
    const playingRoomId = failure?.roomId;
    // ほかの対局を指していれば、そのルームの ID を返す（ADR 0184 決定 4）。
    return typeof playingRoomId === "string"
      ? { ok: false, code: failure?.error?.code, guestCreated, roomId: playingRoomId }
      : { ok: false, code: failure?.error?.code, guestCreated };
  } catch {
    return { ok: false, code: undefined, guestCreated };
  }
}
