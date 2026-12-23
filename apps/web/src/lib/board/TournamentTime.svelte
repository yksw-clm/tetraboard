<script lang="ts">
  import { boardClock, boardDate, boardWeekday } from "./time";
  import type { BoardTopic } from "./types";

  let {
    tournament,
    now,
    short = false,
  }: {
    tournament: NonNullable<BoardTopic["tournament"]>;
    now: number;
    short?: boolean;
  } = $props();

  const status = $derived(
    tournament.cancelled
      ? "中止"
      : now < tournament.startsAt
        ? "これから"
        : now < tournament.endsAt
          ? "開催中"
          : "終わりました",
  );
  const hours = $derived(`${boardClock(tournament.startsAt)}〜${boardClock(tournament.endsAt)}`);
</script>

<span class="schedule">
  {#if short}
    <strong class:active={status === "開催中"}>{status}</strong> · {hours}
  {:else}
    {boardDate(tournament.startsAt)}({boardWeekday(tournament.startsAt)}) {hours} ·
    <strong class:active={status === "開催中"}>{status}</strong>
  {/if}
</span>

<style>
  .schedule {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .active {
    color: var(--c-accent-text);
  }
</style>
