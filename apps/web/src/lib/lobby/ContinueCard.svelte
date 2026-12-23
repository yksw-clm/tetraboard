<script lang="ts">
  import { playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import Button from "@tetraboard/ui/Button";
  import GameArt from "./GameArt.svelte";
  import type { LobbyGame } from "./catalog";
  import type { PreviousMatch } from "./previous-match";

  let {
    game,
    previous,
    disabled,
    error,
    playingRoomId,
    create,
  }: {
    game: LobbyGame;
    previous: PreviousMatch;
    disabled: boolean;
    error: string;
    playingRoomId?: string | undefined;
    create: (withCpus: boolean) => void;
  } = $props();

  const descriptions = { cpu: " CPU 戦", friends: "友達と", rated: "レート戦" };
  const withCpus = $derived(
    previous.kind !== "rated" && game.canAddCpu && previous.cpus.length > 0,
  );

  const dateFormat = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
  });
</script>

<div class="continue">
  <div class="art"><GameArt game={game.id} /></div>
  <div class="description">
    <span class="eyebrow">前回の続きから</span>
    <strong>{game.name}</strong>
    <span class="detail">
      前回は{descriptions[previous.kind]}・{dateFormat.format(previous.endedAt)}
    </span>
  </div>
  <div class="actions" class:pair={withCpus}>
    {#if previous.kind === "rated"}
      <Button
        size="large"
        variant="band-primary"
        aria-disabled={disabled}
        href={`/games/${previous.gameId}?rated=1`}
      >
        もう一度マッチング
      </Button>
    {:else}
      {#if previous.cpus.length === 0 || withCpus}
        <Button size="large" variant="band-primary" {disabled} onclick={() => create(true)}>
          もう一局
        </Button>
      {/if}
      {#if previous.cpus.length > 0}
        <Button
          size="large"
          variant={withCpus ? "band" : "band-primary"}
          {disabled}
          onclick={() => create(false)}
        >
          友達を呼ぶ
        </Button>
      {/if}
    {/if}
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if playingRoomId}
    <div class="return-to-game">
      <Button size="compact" href={playingRoomHref(playingRoomId)}>対局へ戻る</Button>
    </div>
  {/if}
</div>

<style>
  .continue {
    display: grid;
    grid-template-columns: var(--lobby-resume-art) minmax(0, 1fr);
    align-items: center;
    gap: var(--s3) var(--s4);
    padding: var(--s4);
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-panel);
    background: var(--c-lobby-panel);
  }
  .art {
    border-radius: var(--r-button);
    overflow: hidden;
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .description {
    display: grid;
  }
  .eyebrow {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .description strong {
    font-size: var(--fs-lobby-title);
  }
  .detail {
    font-size: var(--fs-label);
  }
  .actions {
    grid-column: 1 / -1;
    display: grid;
    gap: var(--s3);
  }
  .pair {
    grid-template-columns: 1.4fr 1fr;
  }
  .return-to-game,
  p {
    grid-column: 1 / -1;
    margin: 0;
    font-size: var(--fs-note);
  }
  @media (min-width: 1024px) {
    .continue {
      grid-template-columns: var(--lobby-resume-art) 1fr minmax(var(--lobby-resume-actions), 0.9fr);
    }
    .actions {
      grid-column: auto;
    }
  }
</style>
