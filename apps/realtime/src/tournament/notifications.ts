import type { TournamentQueueRpc } from "@tetraboard/realtime-api";

type TournamentNotice<Method extends keyof TournamentQueueRpc> = (
  tournamentId: string,
  input: Parameters<TournamentQueueRpc[Method]>[0],
) => Promise<void>;

// 待ち合わせ（ADR 0172 決定 5）ができたら大会の内部 ID を名前にした TournamentQueue へ送る。
export const tournamentRoomStarted: TournamentNotice<"tournamentRoomStarted"> = async () => {};
export const tournamentRoomAborted: TournamentNotice<"tournamentRoomAborted"> = async () => {};
export const tournamentRoomSaved: TournamentNotice<"tournamentRoomSaved"> = async () => {};
