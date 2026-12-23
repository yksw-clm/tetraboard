const channelName = "tetraboard:session";
const message = "session_ended";
type AccountSignal = { type: "account"; key: string | null; reply?: true };
type SessionSignal = typeof message | AccountSignal;

const listeners = new Set<() => void>();
const remoteListeners = new Set<(signal: SessionSignal) => void>();
let channel: BroadcastChannel | undefined;

function publish() {
  for (const listener of Array.from(listeners)) listener();
}

function send(signal: SessionSignal) {
  if (typeof BroadcastChannel === "undefined") return;
  const sender = channel ?? new BroadcastChannel(channelName);
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
  sender.postMessage(signal);
  if (sender !== channel) sender.close();
}

function subscribe<Listener>(set: Set<Listener>, listener: Listener): () => void {
  set.add(listener);
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(channelName);
    channel.addEventListener("message", (event: MessageEvent<SessionSignal>) => {
      const signal = event.data;
      if (signal === message) publish();
      else if (
        signal?.type !== "account" ||
        (signal.key !== null && typeof signal.key !== "string")
      )
        return;

      for (const receive of remoteListeners) receive(signal);
    });
  }
  return () => {
    set.delete(listener);
    if (listeners.size === 0 && remoteListeners.size === 0) {
      channel?.close();
      channel = undefined;
    }
  };
}

export function notifySessionEnded(): void {
  send(message);
  publish();
}

export function onSessionEnded(listener: () => void): () => void {
  return subscribe(listeners, listener);
}

export function notifyAccount(key: string | null, reply?: true): void {
  send({ type: "account", key, reply });
}

export function onRemoteSessionSignal(listener: (signal: SessionSignal) => void): () => void {
  return subscribe(remoteListeners, listener);
}
