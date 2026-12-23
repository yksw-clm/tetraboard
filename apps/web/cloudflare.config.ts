import { bindings, defineConfig } from "cf/config";
import { deployConfig, observability } from "../../packages/deploy-env/index.ts";

export default defineConfig(({ mode }) => {
  const config = deployConfig(mode);
  return {
    worker: {
      name: config.webName,
      compatibilityDate: "2026-12-01",
      observability,
      ...config.exposure,
      ...(config.webDomains ? { domains: config.webDomains } : {}),
      env: {
        DB: bindings.d1(config.database),
        WEEKLY_TOURNAMENTS: bindings.text(config.weeklyTournaments),
        COVER_UPLOADS: bindings.text(config.coverUploads),
        AVATAR_UPLOADS: bindings.text(config.avatarUploads),
        PREMIUM_CHECKOUT: bindings.text(config.premiumCheckout),
        ...(config.usageDataset
          ? { USAGE_EVENTS: bindings.analyticsEngineDataset({ name: config.usageDataset }) }
          : {}),
        // 管理画面の「数字」が出来事を読む（ADR 0116）。Analytics SQL はローカルでは動かず、いつも本物を読むので、
        // ステージングと本番の Worker にだけ付ける。
        ...(config.usageDataset && config.deployEnv
          ? {
              USAGE_SQL: bindings.analyticsSql(),
              USAGE_DATASET: bindings.text(config.usageDataset),
            }
          : {}),
        IMAGE_BUCKET: bindings.r2({ name: config.imageBucket }),
        IMAGE_UPLOAD_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.imageUpload,
          simple: { limit: 10, period: 60 },
        }),
        ADMIN_ACCOUNT_IDS: bindings.secret(),
        GOOGLE_CLIENT_ID: bindings.secret(),
        GOOGLE_CLIENT_SECRET: bindings.secret(),
        DISCORD_CLIENT_ID: bindings.secret(),
        DISCORD_CLIENT_SECRET: bindings.secret(),
        X_CLIENT_ID: bindings.secret(),
        X_CLIENT_SECRET: bindings.secret(),
        ...(config.deployEnv ? { DEPLOY_ENV: bindings.text(config.deployEnv) } : {}),
        GUEST_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.guest,
          simple: { limit: 20, period: 60 },
        }),
        LOGIN_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.login,
          simple: { limit: 10, period: 60 },
        }),
        LOGIN_METHOD_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.loginMethod,
          simple: { limit: 5, period: 60 },
        }),
        // period を変えたら、ルーム API の Retry-After も合わせる。
        ROOM_CREATE_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.roomCreate,
          simple: { limit: 10, period: 60 },
        }),
        ROOM_ACCESS_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.roomAccess,
          simple: { limit: 60, period: 60 },
        }),
        // 読み込み用の形の取得は、入室券の上限を使わないよう別に数える（ADR 0026）。
        ROOM_SHAPE_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.roomShape,
          simple: { limit: 60, period: 60 },
        }),
        // 通報は、ゲストを作り直してもアカウントごとの上限を超えないよう、接続元でも数える（ADR 0048）。
        // period を変えたら、通報の API の Retry-After も合わせる。
        REPORT_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.report,
          simple: { limit: 10, period: 60 },
        }),
        // ルームの画面が名前とアイコンを引く API（ADR 0062）。
        PLAYERS_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.players,
          simple: { limit: 60, period: 60 },
        }),
        // period を変えたら、フィードバック API の Retry-After も合わせる。
        ...(config.vapidPublicKey
          ? { VAPID_PUBLIC_KEY: bindings.text(config.vapidPublicKey) }
          : {}),
        // period を変えたら API の Retry-After も合わせる。
        PUSH_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.push,
          simple: { limit: 20, period: 60 },
        }),
        FEEDBACK_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.feedback,
          simple: { limit: 5, period: 60 },
        }),
        // 画面から送る練習対局の出来事（ADR 0113）。超えた分は数えずに 204 を返す。
        USAGE_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.usage,
          simple: { limit: 60, period: 60 },
        }),
        // 訪問は練習対局より低い上限にする（ADR 0113 の決定 2）。
        USAGE_VISIT_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.usageVisit,
          simple: { limit: 30, period: 60 },
        }),
        CLIENT_ERROR_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.clientError,
          simple: { limit: 10, period: 60 },
        }),
        RATED_TICKET_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.ratedTicket,
          simple: { limit: 30, period: 60 },
        }),
        PREMIUM_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.premium,
          simple: { limit: 10, period: 60 },
        }),
        TOURNAMENT_TICKET_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.tournamentTicket,
          simple: { limit: 30, period: 60 },
        }),
        TOURNAMENT_QUEUE: bindings.durableObject(config.tournamentQueue),
        MATCH_QUEUE: bindings.durableObject(config.matchQueue),
        GAME_ROOM: bindings.durableObject(config.gameRoom),
        PROFILE_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.profile,
          simple: { limit: 20, period: 60 },
        }),
        // period を変えたら、お気に入り API の Retry-After も合わせる。
        FAVORITE_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.favorite,
          simple: { limit: 30, period: 60 },
        }),
      },
    },
  };
});
