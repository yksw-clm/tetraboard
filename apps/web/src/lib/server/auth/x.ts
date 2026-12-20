import type { LoginProvider } from "./providers";

function formEncode(value: string) {
  return new URLSearchParams({ value }).toString().slice("value=".length);
}

export function x(clientId: string, clientSecret: string, fetchToken: typeof fetch): LoginProvider {
  // RFC 6749 2.3.1 のとおり、それぞれをフォームの形式で符号化してから連結する。
  const authorization = `Basic ${btoa(`${formEncode(clientId)}:${formEncode(clientSecret)}`)}`;
  return {
    id: "x",
    authorizationUrl({ redirectUri, state, codeChallenge }) {
      const url = new URL("https://x.com/i/oauth2/authorize");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "tweet.read users.read",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url;
    },
    async subject({ redirectUri, code, codeVerifier }) {
      const tokenResponse = await fetchToken("https://api.x.com/2/oauth2/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: authorization,
        },
        body: new URLSearchParams({
          code,
          code_verifier: codeVerifier,
          client_id: clientId,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenResponse.ok) throw new Error("X のトークンの取得に失敗しました");
      const token = await tokenResponse.json<{ access_token?: unknown }>().catch(() => null);
      const accessToken = token?.access_token;
      // トークンの形はプロバイダーが決める。ヘッダーに入れられない文字だけを断る。
      if (typeof accessToken !== "string" || !/^[\x21-\x7e]+$/.test(accessToken)) {
        throw new Error("X のトークンの形式が違います");
      }

      const userResponse = await fetchToken("https://api.x.com/2/users/me", {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!userResponse.ok) throw new Error("X の本人 ID の取得に失敗しました");
      const user = await userResponse.json<{ data?: { id?: unknown } }>().catch(() => null);
      const id = user?.data?.id;
      if (typeof id !== "string" || !/^[0-9]+$/.test(id)) {
        throw new Error("X の本人 ID の形式が違います");
      }
      return id;
    },
  };
}
