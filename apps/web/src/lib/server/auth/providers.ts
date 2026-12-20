import type { ProviderId } from "#lib/auth.ts";
import { google } from "./google";

export interface LoginProvider {
  id: ProviderId;
  authorizationUrl(input: { redirectUri: string; state: string; codeChallenge: string }): URL;
  subject(input: { redirectUri: string; code: string; codeVerifier: string }): Promise<string>;
}

interface ProviderEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export function loginProviders(
  env: ProviderEnv,
  fetchToken: typeof fetch = fetch,
): LoginProvider[] {
  const providers: LoginProvider[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.push(google(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, fetchToken));
  }
  return providers;
}
