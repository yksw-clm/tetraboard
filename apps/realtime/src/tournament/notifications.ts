import { exports } from "cloudflare:workers";
import type { TournamentQueueRpc } from "@tetraboard/realtime-api";
import { deliverRoomNotice } from "../room/notifications.ts";

type Input<M extends keyof TournamentQueueRpc> = Parameters<TournamentQueueRpc[M]>[0];

export function tournamentRoomStarted(tournamentId: string, input: Input<"tournamentRoomStarted">) {
  return deliverRoomNotice("tournament_queue_notice_failed", "tournamentRoomStarted", () =>
    exports.TournamentQueue.getByName(tournamentId).tournamentRoomStarted(input),
  );
}

export function tournamentRoomAborted(tournamentId: string, input: Input<"tournamentRoomAborted">) {
  return deliverRoomNotice("tournament_queue_notice_failed", "tournamentRoomAborted", () =>
    exports.TournamentQueue.getByName(tournamentId).tournamentRoomAborted(input),
  );
}

export function tournamentRoomSaved(tournamentId: string, input: Input<"tournamentRoomSaved">) {
  return deliverRoomNotice("tournament_queue_notice_failed", "tournamentRoomSaved", () =>
    exports.TournamentQueue.getByName(tournamentId).tournamentRoomSaved(input),
  );
}
