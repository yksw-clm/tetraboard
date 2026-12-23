const channelName = "tetraboard:session";
const message = "session_ended";
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;

function publish() {
  for (const listener of Array.from(listeners)) listener();
}

export function notifySessionEnded(): void {
  if (typeof BroadcastChannel !== "undefined") {
    const sender = channel ?? new BroadcastChannel(channelName);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
    sender.postMessage(message);
    if (sender !== channel) sender.close();
  }
  publish();
}

export function onSessionEnded(listener: () => void): () => void {
  listeners.add(listener);
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(channelName);
    channel.addEventListener("message", (event) => {
      if (event.data === message) publish();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      channel?.close();
      channel = undefined;
    }
  };
}
