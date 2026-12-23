export function readHiddenSenders(roomId: string): readonly string[] {
  try {
    const raw = sessionStorage.getItem(`tetraboard:chat-hidden:${roomId}`);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (Array.isArray(value) && value.every((id) => typeof id === "string")) return value;
    }
  } catch {
    // 保存できないときも画面の状態は使える。
  }
  return [];
}

export function saveHiddenSenders(roomId: string, senders: readonly string[]): void {
  try {
    sessionStorage.setItem(`tetraboard:chat-hidden:${roomId}`, JSON.stringify(senders));
  } catch {
    // 画面の状態だけを使う。
  }
}
