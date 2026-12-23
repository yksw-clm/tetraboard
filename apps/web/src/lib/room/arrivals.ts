import type { RoomSnapshot } from "@tetraboard/realtime-api";

/** 席ごとの人の内部 ID（人がいない席は null）。 */
export type SeatPlayers = readonly (string | null)[];

export function seatPlayers(snapshot: RoomSnapshot): SeatPlayers {
  return snapshot.seats.map((seat) => (seat?.kind === "human" ? seat.playerId : null));
}

export function arrivalTitle(count: number): string {
  return `(${count}) 参加者が来ました`;
}

/** 隠れている間に新しく座った人の数を返す。 */
export function countArrivals(baseline: SeatPlayers, current: SeatPlayers): number {
  const seen = new Set(baseline);
  seen.add(null);
  let count = 0;
  for (const player of current) {
    if (seen.has(player)) continue;
    seen.add(player);
    count++;
  }
  return count;
}

export type RoomNotice =
  | { kind: "arrival"; filled: number; seats: number }
  | { kind: "full"; seats: number }
  | { kind: "started" };

/** 隠れている間の変化から、出す知らせを 1 つ決める。 */
export function roomNotice(input: {
  arrivals: number;
  filled: number;
  seats: number;
  status: string;
  startedWhileHidden: boolean;
}): RoomNotice | undefined {
  const { arrivals, filled, seats, status, startedWhileHidden } = input;
  if (startedWhileHidden && status === "playing") return { kind: "started" };
  if (status !== "waiting" || arrivals === 0) return;
  return filled === seats ? { kind: "full", seats } : { kind: "arrival", filled, seats };
}

export function noticeText(
  notice: RoomNotice,
  {
    gameName,
    roomName,
  }: {
    gameName: string;
    roomName: string;
  },
): { title: string; body: string } {
  const room = `${gameName}「${roomName}」`;
  switch (notice.kind) {
    case "arrival":
      return { title: `ルームに人が来ました（${notice.filled}/${notice.seats}人）`, body: room };
    case "full":
      return { title: `${notice.seats}人そろいました`, body: "準備完了を押すと始まります。" };
    case "started":
      return { title: "対局が始まりました", body: `${room}。持ち時間が減っています。` };
  }
}
