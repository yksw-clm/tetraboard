/// <reference lib="webworker" />

const worker = self as unknown as ServiceWorkerGlobalScope;

function localPath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\p{Cc}]/u.test(value)
  )
    return "/";
  return value;
}

worker.addEventListener("install", (event) => event.waitUntil(worker.skipWaiting()));
worker.addEventListener("activate", (event) => event.waitUntil(worker.clients.claim()));

worker.addEventListener("push", (event) => {
  let notification: { title?: string; body?: string; tag?: string; url?: string } | undefined;
  try {
    notification = event.data?.json();
  } catch {
    // 中身が読めないときも通知を出す。
  }
  const title =
    typeof notification?.title === "string" && notification.title
      ? notification.title
      : "TetraBoard";
  event.waitUntil(
    worker.registration.showNotification(title, {
      body: typeof notification?.body === "string" ? notification.body : "",
      tag: typeof notification?.tag === "string" ? notification.tag : "",
      icon: "/apple-touch-icon.png",
      data: { url: localPath(notification?.url) },
    }),
  );
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(localPath(event.notification.data?.url), worker.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((client) => {
        const current = new URL(client.url);
        return current.origin === url.origin && current.pathname === url.pathname;
      });
      if (existing) await existing.focus();
      else await worker.clients.openWindow(url.href);
    })(),
  );
});

worker.addEventListener("pushsubscriptionchange", (event) => {
  const { oldSubscription } = event as ExtendableEvent & { oldSubscription?: PushSubscription };
  const applicationServerKey = oldSubscription?.options.applicationServerKey;
  if (!applicationServerKey) return;
  event.waitUntil(
    (async () => {
      const replacement = await worker.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      await fetch("/api/push/subscription", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...replacement.toJSON(), replaces: oldSubscription?.endpoint }),
      });
    })().catch(() => {}),
  );
});
