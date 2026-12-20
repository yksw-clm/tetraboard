import type { ProviderId } from "#lib/auth.ts";
import { discord } from "./discord";
import { google } from "./google";
import { x } from "./x";

export interface LoginProvider {
  id: ProviderId;
  authorizationUrl(input: { redirectUri: string; state: string; codeChallenge: string }): URL;
  subject(input: { redirectUri: string; code: string; codeVerifier: string }): Promise<string>;
}

interface ProviderEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
}

export function loginProviders(
  env: ProviderEnv,
  fetchToken: typeof fetch = fetch,
): LoginProvider[] {
  const providers: LoginProvider[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.push(google(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, fetchToken));
  }
  if (env.X_CLIENT_ID && env.X_CLIENT_SECRET) {
    providers.push(x(env.X_CLIENT_ID, env.X_CLIENT_SECRET, fetchToken));
  }
  if (env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET) {
    providers.push(discord(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET, fetchToken));
  }
  return providers;
}
