import {
  CHAT_INTERVAL_MS,
  isChatStampId,
  parseChatText,
  type ChatMessage,
  type ChatStampId,
  type PlayerId,
  type RoomResult,
  type StoredChatMessage,
} from "@tetraboard/realtime-api";
import { activeSeatOf, type LoadedRoom } from "./room.ts";

type ChatRow = {
  id: string;
  player_id: PlayerId;
  seat: number;
  sent_at: number;
  hidden_at: number | null;
} & ({ kind: "text"; body: string } | { kind: "stamp"; body: ChatStampId });

function toMessage(row: ChatRow): ChatMessage {
  const { id, player_id: playerId, seat, sent_at: sentAt, kind, body } = row;
  const fields = { id, playerId, seat, sentAt };
  return kind === "text" ? { ...fields, kind, text: body } : { ...fields, kind, stamp: body };
}

export function readChatMessages(sql: SqlStorage): ChatMessage[] {
  return sql
    .exec<ChatRow>(
      "SELECT * FROM chat_messages WHERE hidden_at IS NULL ORDER BY seq DESC LIMIT 100",
    )
    .toArray()
    .toReversed()
    .map(toMessage);
}

export function readChatMessage(sql: SqlStorage, id: string): StoredChatMessage | null {
  const [row] = sql.exec<ChatRow>("SELECT * FROM chat_messages WHERE id = ?", id);
  return row === undefined ? null : { ...toMessage(row), hiddenAt: row.hidden_at };
}

export function hideChatMessage(sql: SqlStorage, messageId: string, hidden: boolean, now: number) {
  const [row] = sql.exec<{ hiddenAt: number | null }>(
    `UPDATE chat_messages
      SET hidden_at = CASE WHEN ? THEN COALESCE(hidden_at, ?) ELSE NULL END
      WHERE id = ? RETURNING hidden_at AS hiddenAt`,
    hidden ? 1 : 0,
    now,
    messageId,
  );
  return row ?? null;
}

/** 呼び出す側で transactionSync に入れる。 */
export function postChat(
  sql: SqlStorage,
  room: LoadedRoom | null,
  playerId: PlayerId | null,
  input: { kind: "text"; text: unknown } | { kind: "stamp"; stamp: unknown },
  now: number,
  newId: () => string,
): RoomResult<ChatMessage> {
  if (room === null) return { ok: false, error: { code: "room_not_found" } };
  const seat = activeSeatOf(room, playerId);
  if (seat === null || playerId === null) return { ok: false, error: { code: "not_seated" } };

  const { kind } = input;
  const body =
    kind === "text" ? parseChatText(input.text) : isChatStampId(input.stamp) ? input.stamp : null;
  if (body === null) {
    return { ok: false, error: { code: "invalid_chat" } };
  }
  const [last] = sql.exec<{ sent_at: number }>(
    "SELECT sent_at FROM chat_messages WHERE player_id = ? ORDER BY sent_at DESC LIMIT 1",
    playerId,
  );
  if (last !== undefined && now - last.sent_at < CHAT_INTERVAL_MS) {
    return { ok: false, error: { code: "chat_rate_limited" } };
  }
  const [row] = sql.exec<ChatRow>(
    "INSERT INTO chat_messages (id, player_id, seat, kind, body, sent_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *",
    newId(),
    playerId,
    seat,
    kind,
    body,
    now,
  );
  sql.exec("DELETE FROM chat_messages WHERE seq <= (SELECT MAX(seq) FROM chat_messages) - 100");
  return { ok: true, value: toMessage(row!) };
}
