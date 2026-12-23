// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces

import type { GameRoomRpc, MatchQueueRpc, TournamentQueueRpc } from "@tetraboard/realtime-api";

declare global {
  interface Window {
    __tbClientErrors?: import("#lib/client-errors/capture.ts").ClientErrors;
    __tbRoute?: string;
    __tbNoReload?: 1;
  }
  interface CacheStorage {
    readonly default: Cache;
  }
  namespace App {
    interface Error {
      message: string;
      roomNotFound?: true;
      matchPublicId?: string;
    }
    interface Locals {
      admin?: string;
      session: import("#lib/server/account/session.ts").Session | null;
    }
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
  namespace Cloudflare {
    interface Env {
      VAPID_PUBLIC_KEY?: string;
      PUSH_RATE_LIMITER: RateLimit;
      DEPLOY_ENV?: string;
      PREMIUM_CHECKOUT?: string;
      STRIPE_SECRET_KEY?: string;
      STRIPE_WEBHOOK_SECRET?: string;
      STRIPE_PRICE_MONTH?: string;
      STRIPE_PRICE_YEAR?: string;
      ADMIN_ACCOUNT_IDS?: string;
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_CLIENT_SECRET?: string;
      DISCORD_CLIENT_ID?: string;
      DISCORD_CLIENT_SECRET?: string;
      X_CLIENT_ID?: string;
      X_CLIENT_SECRET?: string;
      // ステージングと本番の Worker にだけ付く（ADR 0116）。ローカルの型の生成では出ないので、ここで足す。
      USAGE_SQL?: import("#lib/server/admin/numbers.ts").AnalyticsSql;
      USAGE_DATASET?: string;
      PREMIUM_RATE_LIMITER: RateLimit;
      LOGIN_RATE_LIMITER: RateLimit;
      LOGIN_METHOD_RATE_LIMITER: RateLimit;
      FAVORITE_RATE_LIMITER: RateLimit;
      // 別 Worker の binding に RPC の契約から型を付ける（ADR 0005）。
      TOURNAMENT_QUEUE: DurableObjectNamespace<TournamentQueueRpc & Rpc.DurableObjectBranded>;
      MATCH_QUEUE: DurableObjectNamespace<MatchQueueRpc & Rpc.DurableObjectBranded>;
      GAME_ROOM: DurableObjectNamespace<GameRoomRpc & Rpc.DurableObjectBranded>;
    }
  }
}

export {};
