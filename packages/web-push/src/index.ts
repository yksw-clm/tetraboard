const encoder = new TextEncoder();

export function isPushEndpoint(value: string): boolean {
  if (value.length > 1024 || /[\\\s\p{Cc}]/u.test(value)) return false;
  const match = /^https:\/\/([a-z0-9.-]+)(\/.*)$/iu.exec(value);
  const [, host, path] = match ?? [];
  if (!host || !path) return false;
  const authority = host.toLowerCase();
  if (authority === "fcm.googleapis.com")
    return /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:-]+$/u.test(path);
  if (authority === "updates.push.services.mozilla.com")
    return /^\/wpush\/v[12]\/[A-Za-z0-9_-]+=*$/u.test(path);
  if (/^(?:[a-z0-9-]+\.)+push\.apple\.com$/u.test(authority))
    return /^\/[A-Za-z0-9_-]+$/u.test(path);
  return (
    /^(?:[a-z0-9-]+\.)+notify\.windows\.com$/u.test(authority) &&
    /^\/w\/\?token=(?:[A-Za-z0-9_.~+=-]|%[A-Fa-f0-9]{2})+$/u.test(path)
  );
}

export function decodeBase64url(value: string, length: number): Uint8Array<ArrayBuffer> {
  if (value.length !== Math.ceil((length * 8) / 6) || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new Error("Invalid Web Push key format");
  }
  const bytes = Uint8Array.from(
    atob(value.replaceAll("-", "+").replaceAll("_", "/")),
    (character) => character.charCodeAt(0),
  );
  if (bytes.length !== length || encodeBase64url(bytes) !== value) {
    throw new Error("Invalid Web Push key format");
  }
  return bytes;
}

function encodeBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

export function decodePublicKey(value: string): Uint8Array<ArrayBuffer> {
  const bytes = decodeBase64url(value, 65);
  if (bytes[0] !== 4) throw new Error("Invalid Web Push public key format");
  return bytes;
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(
  key: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
) {
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8),
  );
}

interface SubscriptionKeys {
  p256dh: string;
  auth: string;
}

export async function encryptPayload(
  plaintext: Uint8Array,
  subscription: SubscriptionKeys,
  options?: { salt?: Uint8Array; serverKeys?: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  if (plaintext.length > 3000) throw new Error("Web Push payload exceeds 3000 bytes");
  const salt = options?.salt
    ? new Uint8Array(options.salt)
    : crypto.getRandomValues(new Uint8Array(16));
  if (salt.length !== 16) throw new Error("Invalid Web Push salt length");
  const recipient = decodePublicKey(subscription.p256dh);
  const auth = decodeBase64url(subscription.auth, 16);
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const server =
    options?.serverKeys ??
    ((await crypto.subtle.generateKey(curve, false, ["deriveBits"])) as CryptoKeyPair);
  const recipientKey = await crypto.subtle.importKey("raw", recipient, curve, false, []);
  const sender = new Uint8Array(
    (await crypto.subtle.exportKey("raw", server.publicKey)) as ArrayBuffer,
  );
  const algorithm = { name: "ECDH", public: recipientKey };
  const shared = await crypto.subtle.deriveBits(algorithm, server.privateKey, 256);
  const sharedKey = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]);
  const ikm = await hkdf(
    sharedKey,
    auth,
    join(encoder.encode("WebPush: info\0"), recipient, sender),
    32,
  );
  const ikmKey = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const [cek, nonce] = await Promise.all([
    hkdf(ikmKey, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16),
    hkdf(ikmKey, salt, encoder.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    key,
    join(plaintext, Uint8Array.of(2)),
  );
  return join(salt, Uint8Array.of(0, 0, 16, 0, 65), sender, new Uint8Array(ciphertext));
}

interface VapidKeys {
  subject: string;
  publicKey: string;
  privateKey: string;
}

async function signVapidToken({
  endpoint,
  subject,
  publicKey,
  privateKey,
  expiresAt,
}: VapidKeys & {
  endpoint: string;
  expiresAt: number;
}) {
  const point = decodePublicKey(publicKey);
  decodeBase64url(privateKey, 32);
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: encodeBase64url(point.subarray(1, 33)),
        y: encodeBase64url(point.subarray(33)),
        d: privateKey,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  } catch {
    throw new Error("Invalid VAPID key pair");
  }
  const header = encodeBase64url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = encodeBase64url(
    encoder.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: expiresAt, sub: subject })),
  );
  const token = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(token),
  );
  return { token, signature };
}

export async function vapidAuthorization(options: Parameters<typeof signVapidToken>[0]) {
  const { token, signature } = await signVapidToken(options);
  return `vapid t=${token}.${encodeBase64url(new Uint8Array(signature))}, k=${options.publicKey}`;
}

export async function verifyVapidKeys(vapid: VapidKeys, now: number): Promise<void> {
  const { token, signature } = await signVapidToken({
    ...vapid,
    endpoint: "https://fcm.googleapis.com",
    expiresAt: Math.floor(now / 1000) + 43_200,
  });
  const key = await crypto.subtle.importKey(
    "raw",
    decodePublicKey(vapid.publicKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  if (
    !(await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      signature,
      encoder.encode(token),
    ))
  ) {
    throw new Error("Invalid VAPID key pair");
  }
}

export function createVapidSigner(vapid: VapidKeys, now: number) {
  const authorizations = new Map<string, Promise<string>>();
  return (endpoint: string) => {
    const origin = new URL(endpoint).origin;
    const cached = authorizations.get(origin);
    if (cached) return cached;
    const authorization = vapidAuthorization({
      ...vapid,
      endpoint: origin,
      expiresAt: Math.floor(now / 1000) + 43_200,
    });
    authorizations.set(origin, authorization);
    return authorization;
  };
}

export async function sendPush(
  fetcher: typeof fetch,
  subscription: SubscriptionKeys & { endpoint: string },
  message: {
    payload: Uint8Array;
    ttl: number;
    urgency: "very-low" | "low" | "normal" | "high";
    topic?: string;
  },
  vapid: VapidKeys,
  now: number,
  authorize = createVapidSigner(vapid, now),
): Promise<{ result: "sent" | "gone" | "retry" | "rejected"; status: number | null }> {
  const { endpoint } = subscription;
  if (!isPushEndpoint(endpoint)) return { result: "rejected", status: null };
  const { ttl, urgency, topic, payload } = message;
  if (!Number.isInteger(ttl) || ttl < 0) throw new Error("Invalid Web Push TTL");
  if (topic !== undefined && !/^[a-zA-Z0-9_-]{1,32}$/u.test(topic))
    throw new Error("Invalid Web Push topic");

  const [body, authorization] = await Promise.all([
    encryptPayload(payload, subscription),
    authorize(endpoint),
  ]);
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      redirect: "manual",
      body,
      headers: {
        TTL: String(ttl),
        Urgency: urgency,
        ...(topic === undefined ? {} : { Topic: topic }),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        Authorization: authorization,
      },
    });
  } catch {
    return { result: "retry", status: null };
  }
  const { status } = response;
  await response.body?.cancel().catch(() => {});
  if (response.ok) return { result: "sent", status };
  if (status === 404 || status === 410) return { result: "gone", status };
  if (status === 429 || (status >= 500 && status <= 599)) return { result: "retry", status };
  return { result: "rejected", status };
}
