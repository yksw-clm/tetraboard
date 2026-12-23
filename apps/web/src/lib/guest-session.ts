import { notifyAccount } from "./session-signal";

function postGuest(): Promise<Response> {
  return fetch("/api/session/guest", { method: "POST" });
}

export async function createGuestSession(): Promise<Response> {
  const locks = globalThis.navigator?.locks;
  const response = await (locks ? locks.request("tetraboard:guest", postGuest) : postGuest());
  if (response.ok) notifyAccount(null);
  return response;
}
