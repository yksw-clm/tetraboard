import type { LoginProvider } from "./providers";

export function discord(
  clientId: string,
  clientSecret: string,
  fetchToken: typeof fetch,
): LoginProvider {
  return {
    id: "discord",
    authorizationUrl({ redirectUri, state, codeChallenge }) {
      const url = new URL("https://discord.com/oauth2/authorize");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "identify",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "consent",
      }).toString();
      return url;
    },
    async subject({ redirectUri, code, codeVerifier }) {
      const tokenResponse = await fetchToken("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          code,
          code_verifier: codeVerifier,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenResponse.ok) throw new Error("Discord のトークンの取得に失敗しました");
      const token = await tokenResponse.json<{ access_token?: unknown }>().catch(() => null);
      const accessToken = token?.access_token;
      // トークンの形はプロバイダーが決める。ヘッダーに入れられない文字だけを断る。
      if (typeof accessToken !== "string" || !/^[\x21-\x7e]+$/.test(accessToken)) {
        throw new Error("Discord のトークンの形式が違います");
      }

      const userResponse = await fetchToken("https://discord.com/api/users/@me", {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!userResponse.ok) throw new Error("Discord の本人 ID の取得に失敗しました");
      const user = await userResponse.json<{ id?: unknown }>().catch(() => null);
      const id = user?.id;
      if (typeof id !== "string" || !/^[0-9]+$/.test(id)) {
        throw new Error("Discord の本人 ID の形式が違います");
      }
      return id;
    },
  };
}
