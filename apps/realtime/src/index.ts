import { exports } from "cloudflare:workers";
import { type ErrorEvent, guard, logError } from "@tetraboard/error-log";
import { cleanupGuests } from "./guest-cleanup.ts";
import { cleanupNotifications } from "./notification-cleanup.ts";
import { cleanupPushSubscriptions } from "./push/cleanup.ts";
import { sendTournamentStarts, TOURNAMENT_PUSH_BUDGET_MS } from "./push/tournament-start.ts";
import { cleanupSessions } from "./session-cleanup.ts";
import { checkEndedTournaments } from "./tournament/finalize.ts";
import { createWeeklyTournaments } from "./weekly-tournaments.ts";
import { handleRequest } from "./ws-route.ts";

export { MatchQueue } from "./rated/match-queue.ts";
export { GameRoom } from "./room/game-room.ts";
export { TournamentQueue } from "./tournament/queue.ts";
export { StartSwitch } from "./start-switch.ts";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return guard("realtime.fetch", () =>
      handleRequest(request, {
        limiter: env.WS_RATE_LIMITER,
        rooms: exports.GameRoom,
        queues: exports.MatchQueue,
        tournaments: exports.TournamentQueue,
        startSwitch: {
          key: env.START_SWITCH_KEY,
          limiter: env.START_SWITCH_RATE_LIMITER,
          switches: exports.StartSwitch,
        },
      }),
    );
  },
  scheduled(controller, env): Promise<void> {
    const now = controller.scheduledTime;
    if (controller.cron === "*/5 * * * *") {
      return guard("realtime.scheduled", () =>
        runScheduledTasks([
          {
            event: "tournament_push_failed",
            entry: "sendTournamentStarts",
            async run() {
              const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
              if (!publicKey || !privateKey) {
                console.log("tournament push: off");
                return;
              }
              const counts = await sendTournamentStarts(env.DB, now, {
                vapid: { subject: "https://tetraboard.net", publicKey, privateKey },
                fetcher: (input, init) => fetch(input, init),
                deadline: controller.scheduledTime + TOURNAMENT_PUSH_BUDGET_MS,
              }).catch(() => {
                throw new Error("Tournament push failed");
              });
              console.log("tournament push", counts);
            },
          },
        ]),
      );
    }
    return guard("realtime.scheduled", () =>
      runScheduledTasks([
        {
          event: "guest_cleanup_failed",
          entry: "cleanupGuests",
          async run() {
            const guests = await cleanupGuests(env.DB, now);
            console.log(
              guests === null ? "guest cleanup: off" : `guest accounts deleted: ${guests}`,
            );
          },
        },
        {
          event: "session_cleanup_failed",
          entry: "cleanupSessions",
          async run() {
            const deleted = await cleanupSessions(env.DB, now);
            console.log(`sessions deleted: ${deleted}`);
          },
        },
        {
          event: "notification_cleanup_failed",
          entry: "cleanupNotifications",
          async run() {
            const deleted = await cleanupNotifications(env.DB, now);
            console.log(`notifications deleted: ${deleted}`);
          },
        },
        {
          event: "weekly_tournaments_failed",
          entry: "createWeeklyTournaments",
          async run() {
            if (env.WEEKLY_TOURNAMENTS !== "open") {
              console.log("weekly tournaments: closed");
              return;
            }
            const created = await createWeeklyTournaments(env.DB, now);
            console.log(`weekly tournaments created: ${created}`);
          },
        },
        {
          event: "tournament_finalize_check_failed",
          entry: "checkEndedTournaments",
          run: () => checkEndedTournaments(env.DB, now),
        },
        {
          event: "push_cleanup_failed",
          entry: "cleanupPushSubscriptions",
          async run() {
            const deleted = await cleanupPushSubscriptions(env.DB, now);
            console.log(`push subscriptions deleted: ${deleted}`);
          },
        },
      ]),
    );
  },
} satisfies ExportedHandler<Env>;

async function runScheduledTasks(
  tasks: readonly { event: ErrorEvent; entry: string; run: () => Promise<void> }[],
): Promise<void> {
  const failures: { event: ErrorEvent; entry: string; error: unknown }[] = [];
  for (const { event, entry, run } of tasks) {
    try {
      await run();
    } catch (error) {
      failures.push({ event, entry, error });
    }
  }

  // 最後の誤りは guard が記録する。先の誤りも処理ごとの名前で残す（ADR 0157 決定 2）。
  const lastFailure = failures.pop();
  for (const { event, entry, error } of failures) logError(event, { entry }, error);
  if (lastFailure) {
    if (lastFailure.event === "tournament_push_failed") {
      logError(lastFailure.event, { entry: lastFailure.entry }, lastFailure.error);
    }
    throw lastFailure.error;
  }
}
