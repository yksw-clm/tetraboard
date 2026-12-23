import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ data }) => ({
  ...data,
  TournamentPlay:
    data.version === "current" && data.event.status === "running"
      ? (await import("#lib/tournaments/TournamentPlay.svelte")).default
      : null,
});
