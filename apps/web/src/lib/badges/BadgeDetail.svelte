<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { MediaQuery } from "svelte/reactivity";
  import Badge from "./Badge.svelte";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import type { BadgeGameId, BadgeProgress, BadgeShow } from "./catalog.ts";

  let {
    gameId,
    badge,
    show,
    close,
  }: {
    gameId: BadgeGameId;
    badge: BadgeProgress;
    show: BadgeShow;
    close: () => void;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const { def, count, tier } = $derived(badge);
</script>

<Overlay label={def.name} {close} focusTarget=".badge-detail">
  <section class="badge-detail" tabindex="-1">
    <header>
      <h2>{def.name}</h2>
      <p>{lobbyGame(gameId)?.name}</p>
    </header>
    <div class="current">
      <Badge {gameId} kind={def.kind} {tier} {count} size={92} />
      <strong>{count.toLocaleString("ja-JP")}{def.unit}</strong>
    </div>
    <ol>
      {#each def.thresholds as threshold, index (threshold)}
        <li>
          <span>★{index + 1} <b>{threshold.toLocaleString("ja-JP")}{def.unit}</b></span>
          {#if index < tier}
            <span class="achieved">達成</span>
          {:else if index === tier && show === "progress"}
            <span class="remaining">
              あと {(threshold - count).toLocaleString("ja-JP")}{def.unit}
            </span>
            <div
              class="progress"
              role="progressbar"
              aria-label="次の目標まで"
              aria-valuenow={count}
              aria-valuemin={0}
              aria-valuemax={threshold}
            >
              <span style:width={`${(100 * count) / threshold}%`}></span>
            </div>
          {/if}
        </li>
      {/each}
    </ol>
    <div class="condition">
      <p>{def.condition}</p>
      {#if def.kind !== "tournaments"}
        <p class="note">
          ふつうのルームで CPU が入った対局は数えません。シングルスだけを数えます。
        </p>
      {/if}
    </div>
    <SheetActions>
      <div class="actions"><Button size="large" onclick={close}>閉じる</Button></div>
    </SheetActions>
  </section>
</Overlay>

<style>
  section {
    display: grid;
    gap: var(--s3);
  }
  section:focus {
    outline: none;
  }
  h2,
  p {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
  }
  header p {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .current {
    display: grid;
    justify-items: center;
    gap: var(--s1);
  }
  .current strong {
    font-size: var(--fs-mypage-total);
    font-weight: var(--fw-strong);
  }
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
    background: var(--c-row);
    border-radius: var(--r-chip);
  }
  li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--s2);
    padding: var(--s2) var(--s3);
    font-size: var(--fs-label);
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  li b {
    margin-inline-start: var(--s2);
  }
  .achieved {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .remaining,
  .note {
    color: var(--c-muted);
  }
  .progress {
    grid-column: 1 / -1;
    height: calc((var(--s1) + var(--s2)) / 2);
    background: var(--c-grid);
    border-radius: var(--r-chip);
    overflow: hidden;
  }
  .progress span {
    display: block;
    height: 100%;
    background: var(--c-accent);
    border-radius: inherit;
  }
  .condition {
    display: grid;
    gap: var(--s1);
    font-size: var(--fs-label);
  }
  .note {
    font-size: var(--fs-small);
  }
  .actions {
    display: grid;
  }
</style>
