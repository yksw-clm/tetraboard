<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";
  const prompt = lazy(() => import("./RatingPrompt.svelte"));
</script>

<script lang="ts">
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import LazyMount from "#lib/sheet/LazyMount.svelte";
  import { countMatch, markRatingShown } from "./rating-prompt";
  import type { MatchKind } from "./kinds";

  let { snapshot, practice }: { snapshot: RoomSnapshot | undefined; practice: boolean } = $props();
  let previous: RoomSnapshot["status"] | undefined;
  let match = $state.raw<{ gameId: string; matchKind: MatchKind; withCpu: boolean }>();

  $effect(() => {
    if (previous === "playing" && snapshot?.status === "finished" && snapshot.yourSeat !== null)
      countMatch();
    previous = snapshot?.status;
    if (
      !snapshot ||
      snapshot.startsAt !== null ||
      snapshot.status === "playing" ||
      snapshot.yourSeat === null
    )
      close();
  });

  function close() {
    match = undefined;
  }

  export function resultClosed() {
    if (
      !snapshot ||
      snapshot.yourSeat === null ||
      snapshot.tournament ||
      snapshot.startsAt !== null ||
      !markRatingShown()
    )
      return;
    match = {
      gameId: snapshot.gameId,
      matchKind: practice ? "practice" : snapshot.rated ? "rated" : "room",
      withCpu: snapshot.seats.some((seat) => seat?.kind === "cpu"),
    };
  }
</script>

{#if match}
  {@const details = match}
  <LazyMount load={prompt.load} failed={close}>
    {#snippet children({ default: RatingPrompt })}
      <RatingPrompt {...details} {close} />
    {/snippet}
  </LazyMount>
{/if}
