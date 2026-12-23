<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { MediaQuery } from "svelte/reactivity";
  import Badge from "./Badge.svelte";
  import BadgeDetail from "./BadgeDetail.svelte";
  import type { BadgeGameId, BadgeKind, BadgeProgress } from "./catalog.ts";

  let {
    gameId,
    badges,
    close,
  }: { gameId: BadgeGameId; badges: BadgeProgress[]; close: () => void } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  let selected = $state<BadgeKind>();
  const detail = $derived(badges.find(({ def }) => def.kind === selected));
</script>

<Overlay label="獲得したバッジ" {close} focusTarget="h2">
  <section>
    <h2 tabindex="-1">獲得したバッジ</h2>
    <ul>
      {#each badges as { def, count, tier } (def.kind)}
        <li>
          <button type="button" onclick={() => (selected = def.kind)}>
            <Badge {gameId} kind={def.kind} {count} {tier} size={54} />
            <span>
              <strong>{def.name} ★{tier}</strong>
              <small>{tier === 3 ? "累計 " : ""}{count.toLocaleString("ja-JP")}{def.unit}</small>
            </span>
            <span class="chevron" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
    <SheetActions>
      <div class="actions"><Button size="large" onclick={close}>閉じる</Button></div>
    </SheetActions>
  </section>
</Overlay>
{#if detail}
  <BadgeDetail {gameId} badge={detail} show="progress" close={() => (selected = undefined)} />
{/if}

<style>
  section,
  .actions {
    display: grid;
    gap: var(--s3);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    background: var(--c-row);
    border-radius: var(--r-chip);
  }
  li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  button {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--s2);
    width: 100%;
    padding: var(--s2);
    border: 0;
    border-radius: var(--r-chip);
    background: transparent;
    color: var(--c-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  button:focus-visible {
    outline: var(--bw-strong) solid var(--c-accent);
    outline-offset: calc(-1 * var(--bw-strong));
  }
  small {
    display: block;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .chevron {
    color: var(--c-accent-text);
    font-size: var(--fs-heading);
    font-weight: var(--fw-strong);
  }
</style>
