<script lang="ts">
  import Trophy from "@tetraboard/ui/Trophy";
  import { lobbyGame } from "../lobby/catalog";
  import type { BoardTopic } from "./types";

  let { kind, gameId }: { kind: BoardTopic["kind"]; gameId?: string | null } = $props();
  const game = $derived(gameId ? lobbyGame(gameId) : undefined);
  const labels = { tournament: "大会", free: "自由", match: "対局" };
</script>

<span class="marks">
  <span class={["mark", kind]}>
    {#if kind === "tournament"}<Trophy />{/if}
    {labels[kind]}
  </span>
  {#if game}<span class="mark game">{game.name}</span>{/if}
</span>

<style>
  .marks {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--s1);
    align-items: center;
  }
  .mark {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    padding: var(--bw-strong) var(--s2);
    border-radius: var(--r-chip);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
    white-space: nowrap;
  }
  .free {
    background: var(--c-chip);
    color: var(--c-chip-text);
  }
  .match {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .tournament {
    background: color-mix(in srgb, var(--c-crown) 25%, var(--c-surface));
    color: var(--c-gold-text);
  }
  .game {
    border: var(--bw) solid var(--c-border);
    color: var(--c-muted);
  }
</style>
