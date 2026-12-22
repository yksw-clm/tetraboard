import type { PlayerId } from "@tetraboard/realtime-api";

// TODO: ADR 0043 決定 13 の 3 で待ち行列に送る。
export async function ratedStarted(_roomId: string): Promise<void> {}

export async function ratedAborted(
  _roomId: string,
  _returnees: readonly PlayerId[],
): Promise<void> {}
