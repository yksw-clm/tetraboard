import { expect, mock, test } from "bun:test";
import { configureVapidKeys, createVapidKeys, storeVapidKeys } from "../vapid-keys.ts";

test("VAPID の鍵を保存する順序と秘密鍵の渡し方", async () => {
  const keys = await createVapidKeys();
  const run = mock(async (_argv: string[], _stdin?: string) => "");
  await storeVapidKeys(keys, "staging", run);
  const [secret, variable] = run.mock.calls;
  expect(run).toHaveBeenCalledTimes(2);
  expect(secret?.[0]).toEqual(["gh", "secret", "set", "VAPID_PRIVATE_KEY", "--env", "staging"]);
  expect(secret?.[1] === keys.privateKey).toBe(true);
  expect(variable?.[0].slice(0, 7)).toEqual([
    "gh",
    "variable",
    "set",
    "VAPID_PUBLIC_KEY",
    "--env",
    "staging",
    "--body",
  ]);
  expect(variable?.[1]).toBeUndefined();
  expect(
    run.mock.calls.every(([argv]) => argv.every((arg) => !arg.includes(keys.privateKey))),
  ).toBe(true);
});

test.each([
  ["secret", "VAPID_PRIVATE_KEY"],
  ["variable", "VAPID_PUBLIC_KEY"],
])("既存の %s は --rotate があるときだけ替える", async (kind, name) => {
  const run = mock(async (argv: string[]) =>
    argv.includes("list") ? JSON.stringify(argv[1] === kind ? [{ name }] : []) : "",
  );
  await expect(configureVapidKeys("staging", false, run)).rejects.toThrow("--rotate");
  expect(run.mock.calls.map(([argv]) => argv.slice(0, 3))).toEqual([
    ["gh", "--version"],
    ["gh", "auth", "status"],
    ["gh", "secret", "list"],
    ["gh", "variable", "list"],
  ]);
});

test("公開鍵で秘密鍵の署名を検証できる", async () => {
  const keys = await createVapidKeys();
  const curve = { name: "ECDSA", namedCurve: "P-256" };
  const raw = Uint8Array.fromBase64(keys.publicKey, { alphabet: "base64url" });
  const publicKey = await crypto.subtle.importKey("raw", raw, curve, true, ["verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", publicKey);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    { ...jwk, key_ops: ["sign"], d: keys.privateKey },
    curve,
    false,
    ["sign"],
  );
  const algorithm = { name: "ECDSA", hash: "SHA-256" };
  const data = Uint8Array.of(1, 2, 3);
  const signature = await crypto.subtle.sign(algorithm, privateKey, data);
  expect(await crypto.subtle.verify(algorithm, publicKey, signature, data)).toBe(true);
});
