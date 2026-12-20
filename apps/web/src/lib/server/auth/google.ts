import type { LoginProvider } from "./providers";

export function google(
  clientId: string,
  clientSecret: string,
  fetchToken: typeof fetch,
  now = Date.now,
): LoginProvider {
  return {
    id: "google",
    authorizationUrl({ redirectUri, state, codeChallenge }) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "openid",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      }).toString();
      return url;
    },
    async subject({ redirectUri, code, codeVerifier }) {
      const response = await fetchToken("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          code_verifier: codeVerifier,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
        // Workers は redirect: "error" を受け付けない。転送の応答は ok でないので、下で失敗にする。
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Google の認証に失敗しました");

      const { id_token } = await response.json<{ id_token?: unknown }>();
      const parts = typeof id_token === "string" ? id_token.split(".") : [];
      const payload = parts[1] ?? "";
      if (parts.length !== 3 || !/^[\w-]+$/.test(payload)) {
        throw new Error("ID トークンの形式が違います");
      }
      const bytes = Uint8Array.from(atob(payload.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
        c.charCodeAt(0),
      );
      const { iss, aud, exp, sub } = JSON.parse(new TextDecoder().decode(bytes)) as Record<
        string,
        unknown
      >;
      if (
        (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") ||
        aud !== clientId ||
        typeof exp !== "number" ||
        !Number.isFinite(exp) ||
        exp <= now() / 1000 ||
        typeof sub !== "string" ||
        sub.length === 0
      ) {
        throw new Error("ID トークンの内容が違います");
      }
      return sub;
    },
  };
}
