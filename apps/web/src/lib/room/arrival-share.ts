let pendingRoomId: string | undefined;

export function setArrivalShare(roomId: string) {
  pendingRoomId = roomId;
}

export function takeArrivalShare(roomId: string): boolean {
  if (pendingRoomId !== roomId) return false;
  pendingRoomId = undefined;
  return true;
}
