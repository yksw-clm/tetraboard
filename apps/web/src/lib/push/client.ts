import type { PushGames } from "./games.ts";

const api = "/api/push/subscription";

function keyBytes(publicKey: string) {
  return Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
    char.charCodeAt(0),
  );
}

async function matchingSubscription(registration: ServiceWorkerRegistration, key: Uint8Array) {
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;
  const current = subscription.options.applicationServerKey;
  const bytes = current && new Uint8Array(current);
  if (bytes && bytes.length === key.length && bytes.every((byte, index) => key[index] === byte))
    return subscription;
  await subscription.unsubscribe();
  return null;
}

async function put(subscription: PushSubscription, games?: PushGames): Promise<PushGames> {
  const response = await fetch(api, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...subscription.toJSON(), games }),
  });
  if (!response.ok) throw new Error("Push subscription could not be saved");
  const result: { games: PushGames } = await response.json();
  return result.games;
}

export async function readGames(publicKey: string): Promise<PushGames | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription =
    registration && (await matchingSubscription(registration, keyBytes(publicKey)));
  return subscription ? put(subscription) : null;
}

export async function ensureRegistration() {
  const workers = navigator.serviceWorker;
  const registration = await workers.getRegistration("/");
  if (registration?.active) return registration;
  if (!registration) {
    await workers.register("/service-worker.js", {
      type: import.meta.env.DEV ? "module" : "classic",
    });
  }
  return workers.ready;
}

export async function setGames(publicKey: string, games: PushGames): Promise<PushGames | null> {
  const enabled = games["four-shogi"] || games["four-reversi"];
  const registration = enabled
    ? await ensureRegistration()
    : await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  const key = keyBytes(publicKey);
  let subscription = await matchingSubscription(registration, key);
  if (!enabled) {
    if (!subscription) return null;
    const saved = await put(subscription, games);
    await subscription.unsubscribe().catch(() => {});
    return saved;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  return put(subscription, games);
}

export async function forgetDevice() {
  const registration = await navigator.serviceWorker?.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await fetch(api, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
  } finally {
    await subscription.unsubscribe();
  }
}
