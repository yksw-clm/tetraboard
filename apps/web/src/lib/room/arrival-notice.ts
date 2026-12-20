let notice: { roomId: string; message: string } | undefined;

export function setArrivalNotice(roomId: string, message: string) {
  notice = { roomId, message };
}

export function takeArrivalNotice(roomId: string): string | undefined {
  if (notice?.roomId !== roomId) return;
  const { message } = notice;
  notice = undefined;
  return message;
}
