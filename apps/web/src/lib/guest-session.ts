import { notifyAccount } from "./session-signal";

function postGuest(): Promise<Response> {
  return fetch("/api/session/guest", { method: "POST" });
}

export async function createGuestSession(): Promise<Response> {
  const locks = globalThis.navigator?.locks;
  const response = await (locks ? locks.request("tetraboard:guest", postGuest) : postGuest());
  // 200 は、ほかのタブが先に作ったゲスト（またはログイン）をそのまま使う。知らせはそのタブが送っている。
  if (response.status === 201) notifyAccount(null);
  return response;
}
