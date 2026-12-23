import { expect, test, vi } from "vitest";
import {
  createVapidSigner,
  encryptPayload,
  isPushEndpoint,
  sendPush,
  vapidAuthorization,
} from "../src/index.ts";

const from = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
    char.charCodeAt(0),
  );
const encode = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");

async function derive(
  input: ArrayBuffer,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bits: number,
) {
  const hkdf = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, hkdf, bits);
}

const utf8 = new TextEncoder();
const curve = { name: "ECDH", namedCurve: "P-256" };
const endpoint = "https://fcm.googleapis.com/fcm/send/example";
const publicKey =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const subscription = {
  endpoint,
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const plaintext = from("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24");

test.each([
  endpoint,
  "https://updates.push.services.mozilla.com/wpush/v2/token",
  "HTTPS://WEB.PUSH.APPLE.COM/token",
  "https://a.b.notify.windows.com/w/?token=Ab%2Fcd%3D",
  "https://fcm.googleapis.com/wp/abc:def",
  "https://updates.push.services.mozilla.com/wpush/v1/token==",
  "https://na.push.apple.com/token",
])("既知の push service を受け付ける %s", (url) => expect(isPushEndpoint(url)).toBe(true));

test.each([
  "http://fcm.googleapis.com/fcm/send/x",
  "https://fcm.googleapis.com/wp/",
  "https://fcm.googleapis.com/fcm/send/token?extra=1",
  "https://fcm.googleapis.com/wp/token#",
  "https://updates.push.services.mozilla.com/wpush/v3/token",
  "https://updates.push.services.mozilla.com/wpush/v2/token/subpath",
  "https://web.push.apple.com/..",
  "https://web.push.apple.com/token%2Fpath",
  "https://a.notify.windows.com/w/?token=a&extra=1",
  "https://a.notify.windows.com/w/?token=%zz",
  "https://a.notify.windows.com/w/?token=a#fragment",
  "https://a.notify.windows.com/token",
  "https://fcm.googleapis.com:8443/x",
  "https://fcm.googleapis.com:443/x",
  "https://user@fcm.googleapis.com/x",
  "https://fcm.googleapis.com.example.com/x",
  "https://evilpush.apple.com/x",
  "https://push.apple.com/x",
  "https://127.0.0.1/x",
  "https://[::1]/x",
  "",
  "bad URL",
  endpoint.padEnd(1025, "x"),
])("許可されていない送り先を断る %s", (url) => expect(isPushEndpoint(url)).toBe(false));

test("RFC 8291 Appendix A の本文と一致する", async () => {
  const raw = from(publicKey);
  const serverKeys = {
    publicKey: await crypto.subtle.importKey("raw", raw, curve, true, []),
    privateKey: await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: encode(raw.slice(1, 33)),
        y: encode(raw.slice(33)),
        d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
      },
      curve,
      false,
      ["deriveBits"],
    ),
  };
  const body = await encryptPayload(plaintext, subscription, {
    salt: from("DGv6ra1nlYgDCS1FRnbzlw"),
    serverKeys,
  });
  expect(encode(body.slice(0, 86))).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  );
  expect(encode(body.slice(86))).toBe(
    "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
  );
  await expect(encryptPayload(new Uint8Array(3001), subscription)).rejects.toThrow(/3000/u);
});

test("端末の使い捨て鍵で復号できる", async () => {
  const pair = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const recipient = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptPayload(plaintext, { p256dh: encode(recipient), auth: encode(auth) });
  const sender = body.slice(21, 86);
  const senderKey = await crypto.subtle.importKey("raw", sender, curve, false, []);
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: senderKey },
    pair.privateKey,
    256,
  );
  const info = Uint8Array.of(...utf8.encode("WebPush: info\0"), ...recipient, ...sender);
  const ikm = await derive(shared, auth, info, 256);
  const salt = body.slice(0, 16);
  const cek = await derive(ikm, salt, utf8.encode("Content-Encoding: aes128gcm\0"), 128);
  const iv = await derive(ikm, salt, utf8.encode("Content-Encoding: nonce\0"), 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, body.slice(86)),
  );
  expect(decrypted).toEqual(Uint8Array.of(...plaintext, 2));
});

async function keys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    pair,
    vapid: {
      subject: "https://example.test",
      publicKey: encode(new Uint8Array(raw)),
      privateKey: jwk.d!,
    },
  };
}

test("VAPID の署名・claims と origin ごとの再利用", async () => {
  const { pair, vapid } = await keys();
  const signer = createVapidSigner(vapid, 1_001);
  expect(signer(endpoint)).toBe(signer("https://fcm.googleapis.com/other"));
  const header = await signer(endpoint);
  const [jwt, key] = header.replace(/^vapid t=/u, "").split(", k=");
  expect(key).toBe(vapid.publicKey);
  const [algorithm, payload, signature] = jwt!.split(".");
  const decode = (part: string) => JSON.parse(new TextDecoder().decode(from(part)));
  expect(decode(algorithm!)).toEqual({ typ: "JWT", alg: "ES256" });
  expect(decode(payload!)).toEqual({
    aud: "https://fcm.googleapis.com",
    exp: 43_201,
    sub: vapid.subject,
  });
  expect(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      from(signature!),
      utf8.encode(`${algorithm}.${payload}`),
    ),
  ).toBe(true);
  await expect(
    vapidAuthorization({ ...vapid, endpoint, expiresAt: 100, privateKey: "invalid" }),
  ).rejects.toThrow("Invalid Web Push key format");
});

test("送る際に URL を再検証し、応答を分類して転送には従わない", async () => {
  const { vapid } = await keys();
  const message = { payload: plaintext, ttl: 60, urgency: "high", topic: "tournament-1" } as const;
  const fetcher = vi.fn<typeof fetch>();
  expect(
    await sendPush(
      fetcher,
      { ...subscription, endpoint: "https://example.com" },
      message,
      vapid,
      0,
    ),
  ).toEqual({ result: "rejected", status: null });
  expect(fetcher).not.toHaveBeenCalled();
  const authorize = createVapidSigner(vapid, 0);
  for (const [status, result] of [
    [201, "sent"],
    [301, "rejected"],
    [302, "rejected"],
    [307, "rejected"],
    [308, "rejected"],
    [400, "rejected"],
    [401, "rejected"],
    [403, "rejected"],
    [413, "rejected"],
    [404, "gone"],
    [410, "gone"],
    [429, "retry"],
    [503, "retry"],
  ] as const) {
    fetcher
      .mockReset()
      .mockResolvedValue(
        new Response(null, { status, headers: { Location: "https://example.com" } }),
      );
    expect(await sendPush(fetcher, subscription, message, vapid, 0, authorize)).toEqual({
      result,
      status,
    });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      expect.objectContaining({
        method: "POST",
        redirect: "manual",
        body: expect.any(Uint8Array),
        headers: {
          TTL: "60",
          Urgency: "high",
          Topic: "tournament-1",
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          Authorization: await authorize(endpoint),
        },
      }),
    );
  }
  fetcher.mockRejectedValue(new Error("offline"));
  expect(await sendPush(fetcher, subscription, message, vapid, 0, authorize)).toEqual({
    result: "retry",
    status: null,
  });
  await expect(
    sendPush(fetcher, subscription, { ...message, topic: "a=".repeat(17) }, vapid, 0),
  ).rejects.toThrow(/topic/u);
  await expect(sendPush(fetcher, subscription, { ...message, ttl: -1 }, vapid, 0)).rejects.toThrow(
    /TTL/u,
  );
});
