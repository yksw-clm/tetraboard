import { expect, test, vi } from "vitest";
import { google } from "./google";

const now = 1_800_000_000_000;
const claims = {
  iss: "https://accounts.google.com",
  aud: "test-client",
  exp: now / 1000 + 60,
  sub: "test-subject",
};
const input = {
  redirectUri: "https://example.com/api/auth/callback/google",
  code: "test-code",
  codeVerifier: "test-verifier",
};

function tokenResponse(overrides: Record<string, unknown> = {}) {
  const payload = btoa(JSON.stringify({ ...claims, ...overrides }))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return Response.json({ id_token: `header.${payload}.signature` });
}

test("Google に認可コードと PKCE の検証値を送り、本人 ID を読む", async () => {
  const fakeFetch = vi.fn<typeof fetch>(async (url, init) => {
    // 本物の Workers が受け付ける設定かを、Request を作って確かめる。
    expect(new Request(url, init).method).toBe("POST");
    return tokenResponse({ iss: "accounts.google.com" });
  });
  const provider = google("test-client", "test-secret", fakeFetch, () => now);
  await expect(provider.subject(input)).resolves.toBe(claims.sub);
  const [url, init] = fakeFetch.mock.calls[0]!;
  expect(url).toBe("https://oauth2.googleapis.com/token");
  expect(init).toMatchObject({
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: expect.any(AbortSignal),
  });
  expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
    code: input.code,
    code_verifier: input.codeVerifier,
    client_id: "test-client",
    client_secret: "test-secret",
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
  });
});

test.each([
  { iss: "https://example.com" },
  { aud: "another-client" },
  { exp: now / 1000 },
  { exp: "1800000060" },
  { sub: "" },
  { sub: 42 },
  { sub: undefined },
])("本人を示す値が違うトークンを受け付けない（%j）", async (overrides) => {
  const provider = google(
    "test-client",
    "test-secret",
    async () => tokenResponse(overrides),
    () => now,
  );
  await expect(provider.subject(input)).rejects.toThrow("ID トークンの内容が違います");
});
