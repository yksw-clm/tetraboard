import { expect, test, vi } from "vitest";
import { discord } from "./discord";

const clientId = "test-client";
const clientSecret = "test-secret";
const input = {
  redirectUri: "https://example.com/api/auth/callback/discord",
  code: "test-code",
  codeVerifier: "test-verifier",
};

function fakeProvider(
  tokenResponse: Response,
  userResponse: Response = new Response(null, { status: 500 }),
) {
  const requests: Request[] = [];
  const fakeFetch = vi.fn<typeof fetch>(async (url, init) => {
    const request = new Request(url, init);
    expect(request.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    requests.push(request);
    return requests.length === 1 ? tokenResponse : userResponse;
  });
  return { provider: discord(clientId, clientSecret, fakeFetch), requests };
}

function token() {
  return Response.json({ access_token: "test-token" });
}

function user(id: unknown) {
  return Response.json({ id });
}

test("Discord の認可 URL に必要な項目を付ける", () => {
  const provider = discord(clientId, clientSecret, fetch);
  const url = provider.authorizationUrl({
    redirectUri: input.redirectUri,
    state: "state",
    codeChallenge: "challenge",
  });
  expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
  expect(url.hash).toBe("");
  expect([...url.searchParams]).toEqual(
    Object.entries({
      response_type: "code",
      client_id: clientId,
      redirect_uri: input.redirectUri,
      scope: "identify",
      state: "state",
      code_challenge: "challenge",
      code_challenge_method: "S256",
      prompt: "consent",
    }),
  );
});

test("Discord に認可コードを送り、アクセストークンで本人 ID を読む", async () => {
  const id = "1234567890123456789";
  const { provider, requests } = fakeProvider(token(), user(id));
  await expect(provider.subject(input)).resolves.toBe(id);
  expect(requests).toHaveLength(2);
  const [tokenRequest, userRequest] = requests;
  expect(tokenRequest!.url).toBe("https://discord.com/api/oauth2/token");
  expect(tokenRequest!.method).toBe("POST");
  expect(tokenRequest!.headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
  expect(tokenRequest!.headers.get("Authorization")).toBe(null);
  expect(Object.fromEntries(new URLSearchParams(await tokenRequest!.text()))).toEqual({
    code: input.code,
    code_verifier: input.codeVerifier,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
  });

  expect(userRequest!.url).toBe("https://discord.com/api/users/@me");
  expect(userRequest!.method).toBe("GET");
  expect(userRequest!.headers.get("Authorization")).toBe("Bearer test-token");
});

test.each([302, 502])("トークンの窓口が %i を返すと本人の窓口を呼ばない", async (status) => {
  const { provider, requests } = fakeProvider(new Response(null, { status }));
  await expect(provider.subject(input)).rejects.toThrow("Discord のトークンの取得に失敗しました");
  expect(requests).toHaveLength(1);
});

test.each([null, {}, { access_token: "" }, { access_token: 123 }])(
  "トークンの形式が違う場合は本人の窓口を呼ばない（%j）",
  async (json) => {
    const { provider, requests } = fakeProvider(Response.json(json));
    await expect(provider.subject(input)).rejects.toThrow("Discord のトークンの形式が違います");
    expect(requests).toHaveLength(1);
  },
);

test.each([302, 502])("本人の窓口が %i を返すと失敗する", async (status) => {
  const { provider } = fakeProvider(token(), new Response(null, { status }));
  await expect(provider.subject(input)).rejects.toThrow("Discord の本人 ID の取得に失敗しました");
});

test.each(["", "not-numeric", 123, undefined])(
  "本人 ID の形式が違う場合は失敗する（%j）",
  async (id) => {
    const { provider } = fakeProvider(token(), user(id));
    await expect(provider.subject(input)).rejects.toThrow("Discord の本人 ID の形式が違います");
  },
);
