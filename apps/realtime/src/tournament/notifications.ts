import type { TournamentQueueRpc } from "@tetraboard/realtime-api";
import { deliverRoomNotice } from "../room/notifications.ts";

type Method = keyof TournamentQueueRpc;
type Input<M extends Method> = Parameters<TournamentQueueRpc[M]>[0];

/**
 * 大会の内部 ID を名前にした待ち合わせへの知らせ（ADR 0179 決定 5）。1 回だけ送り、失敗は記録だけにする。
 * 待ち合わせ（ADR 0172 決定 5）ができるまでは送る先がないので、何もしない。
 */
function deliver<M extends Method>(method: M, _tournamentId: string, _input: Input<M>) {
  return deliverRoomNotice("tournament_queue_notice_failed", method, async () => {});
}

export function tournamentRoomStarted(tournamentId: string, input: Input<"tournamentRoomStarted">) {
  return deliver("tournamentRoomStarted", tournamentId, input);
}

export function tournamentRoomAborted(tournamentId: string, input: Input<"tournamentRoomAborted">) {
  return deliver("tournamentRoomAborted", tournamentId, input);
}

export function tournamentRoomSaved(tournamentId: string, input: Input<"tournamentRoomSaved">) {
  return deliver("tournamentRoomSaved", tournamentId, input);
}
