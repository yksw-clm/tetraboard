import { expect, test, vi } from "vitest";

test("ルームの通知を押すと同じパスのタブを前に出す", async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const focus = vi.fn<() => void>();
  const openWindow = vi.fn<() => void>();
  const matchAll = vi.fn<() => Promise<unknown[]>>().mockResolvedValue([
    { url: "https://tetraboard.example/rooms/other", focus: vi.fn<() => void>() },
    { url: "https://tetraboard.example/rooms/abc?from=lobby", focus },
  ]);
  vi.stubGlobal("self", {
    location: { origin: "https://tetraboard.example" },
    clients: { matchAll, openWindow },
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  });
  try {
    await import("../../service-worker.ts");
    const close = vi.fn<() => void>();
    const waitUntil = vi.fn<(work: Promise<void>) => void>();
    listeners.get("notificationclick")!({
      notification: { data: { url: "/rooms/abc" }, close },
      waitUntil,
    });
    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0]![0];
    expect(close).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
