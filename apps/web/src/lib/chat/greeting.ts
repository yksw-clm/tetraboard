export type GreetingStamp = "greeting_start" | "greeting_end";

export type GreetingState = { end: boolean; startSent: boolean };

export function updateGreeting(
  state: GreetingState,
  event: "finished" | "started" | GreetingStamp,
): GreetingState {
  switch (event) {
    case "finished":
      return { end: true, startSent: false };
    case "started":
    case "greeting_end":
      return { ...state, end: false };
    case "greeting_start":
      return { ...state, startSent: true };
  }
}

export function readGreeting(roomId: string): GreetingState {
  try {
    const raw = sessionStorage.getItem(`tetraboard:chat-greeting:${roomId}`);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (
        value !== null &&
        typeof value === "object" &&
        "end" in value &&
        typeof value.end === "boolean" &&
        "startSent" in value &&
        typeof value.startSent === "boolean"
      ) {
        return { end: value.end, startSent: value.startSent };
      }
    }
  } catch {
    // 保存できないときも画面の状態は使える。
  }
  return { end: false, startSent: false };
}

export function saveGreeting(roomId: string, state: GreetingState): void {
  try {
    sessionStorage.setItem(`tetraboard:chat-greeting:${roomId}`, JSON.stringify(state));
  } catch {
    // 画面の状態だけを使う。
  }
}
