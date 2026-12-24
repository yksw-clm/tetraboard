export const localD1Id = "00000000-0000-4000-8000-000000000008";

export const stagingHost = "next.tetraboard.net";

export const observability = {
  enabled: true,
  redactQueryString: true,
  logs: { enabled: true, invocationLogs: false, persist: true, headSamplingRate: 1 },
};

// エンジンの Worker をデプロイした環境だけ true にする（docs/deploy.md）。ステージングは 2026-12-24 にデプロイした。
const engineDeployed = { staging: true, prod: false };

export function deployConfig(mode: string | undefined, { needsDatabase = true } = {}) {
  const environment = mode === "staging" ? "staging" : mode === "production" ? "prod" : "local";
  const localEngine = environment === "local" ? process.env.ENGINE_WORKER?.trim() : undefined;
  const staging = environment === "staging";
  const databaseName = {
    local: "tetraboard",
    staging: "tetraboard-staging-apac",
    prod: "tetraboard-prod",
  }[environment];
  const realtimeName = `tetraboard-${environment}-realtime`;
  const databaseId = staging
    ? process.env.D1_DATABASE_ID?.trim()
    : mode === "development"
      ? localD1Id
      : undefined;

  if (staging && needsDatabase && !databaseId) {
    throw new Error(
      `D1_DATABASE_ID is required in staging mode. Set it to the ${databaseName} D1 database ID.`,
    );
  }

  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || undefined;
  if (vapidPublicKey && !/^B[A-P][A-Za-z0-9_-]{84}[AEIMQUYcgkosw048]$/u.test(vapidPublicKey)) {
    throw new Error("VAPID_PUBLIC_KEY の形が違います（P-256 の非圧縮公開鍵が必要です）");
  }

  return {
    webName: `tetraboard-${environment}-web`,
    gateName: `tetraboard-${environment}-gate`,
    realtimeName,
    engineName: localEngine || `tetraboard-${environment}-engine`,
    engineBinding: environment === "local" ? Boolean(localEngine) : engineDeployed[environment],
    engineFake: environment === "local" && !localEngine,
    vapidPublicKey,
    // 対局が終わってルームが休止するまで待ち、デプロイで接続が切れるルームを減らす（docs/deploy.md）。
    realtimeCodeUpdateMaxDelaySeconds: 3600,
    // 旧版の大会を移すまでは本番で番号を振らない（docs/cutover.md）。
    weeklyTournaments: environment === "prod" ? ("closed" as const) : ("open" as const),
    coverUploads: environment === "prod" ? ("closed" as const) : ("open" as const),
    avatarUploads: environment === "prod" ? ("closed" as const) : ("open" as const),
    premiumCheckout: "closed" as const,
    imageBucket: `tetraboard-${environment}-images`,
    gameRoom: { worker: realtimeName, exportName: "GameRoom" },
    tournamentQueue: { worker: realtimeName, exportName: "TournamentQueue" },
    matchQueue: { worker: realtimeName, exportName: "MatchQueue" },
    database: {
      name: databaseName,
      ...(databaseId ? { id: databaseId } : {}),
    },
    rateLimit: {
      ws: staging ? "2001" : "1001",
      guest: staging ? "2002" : "1002",
      roomCreate: staging ? "2003" : "1003",
      roomAccess: staging ? "2004" : "1004",
      roomShape: staging ? "2005" : "1005",
      login: staging ? "2006" : "1006",
      report: staging ? "2007" : "1007",
      players: staging ? "2008" : "1008",
      feedback: staging ? "2009" : "1009",
      startSwitch: staging ? "2010" : "1010",
      gateOwner: staging ? "2011" : "1011",
      profile: staging ? "2012" : "1012",
      imageUpload: staging ? "2013" : "1013",
      favorite: staging ? "2014" : "1014",
      usage: staging ? "2015" : "1015",
      usageVisit: staging ? "2016" : "1016",
      ratedTicket: staging ? "2017" : "1017",
      premium: staging ? "2018" : "1018",
      loginMethod: staging ? "2019" : "1019",
      push: staging ? "2020" : "1020",
      tournamentTicket: staging ? "2021" : "1021",
      clientError: staging ? "2023" : "1023",
    },
    // 利用状況の計測のデータセット。本番は、プライバシーポリシーの改定が出てから足す（docs/cutover.md）。
    // データセットがない Worker は何も書かない。
    usageDataset: environment === "prod" ? undefined : `tetraboard_${environment}_events`,
    exposure: environment === "local" ? {} : { workersDev: false, previewUrls: false },
    webDomains: staging ? [stagingHost] : undefined,
    realtimeRoute: staging ? { pattern: `${stagingHost}/ws/*`, zone: "tetraboard.net" } : undefined,
    deployEnv: mode === "staging" || mode === "production" ? mode : undefined,
  };
}
