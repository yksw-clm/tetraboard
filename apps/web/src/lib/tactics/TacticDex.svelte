<script lang="ts">
  import { tactics, type TacticId } from "@tetraboard/four-shogi/tactics-table";
  import TacticCard from "./TacticCard.svelte";
  import TacticDetail from "./TacticDetail.svelte";
  import type { TacticRecord } from "./data";

  let { records }: { records: TacticRecord[] } = $props();
  let openId = $state<TacticId>();
  const byId = $derived(new Map(records.map((r) => [r.id, r])));
  const opened = $derived(tactics.find(({ id }) => id === openId));
  const record = $derived(openId ? byId.get(openId) : undefined);
</script>

<main>
  <a class="back" href="/account">‹ マイページ</a>
  <h1>戦法図鑑 <span>{records.length}/{tactics.length}</span></h1>
  <p class="lead">四人将棋のシングルスで組んだ戦法です。押すと順位の内訳を出します。</p>
  <ul role="list">
    {#each tactics as tactic (tactic.id)}
      <li>
        <TacticCard {tactic} record={byId.get(tactic.id)} open={() => (openId = tactic.id)} />
      </li>
    {/each}
  </ul>
</main>
{#if opened && record}
  <TacticDetail tactic={opened} {record} close={() => (openId = undefined)} />
{/if}

<style>
  main {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  .back {
    color: var(--c-accent-text);
    font-size: var(--fs-note);
    text-decoration: none;
  }
  h1 {
    margin: var(--s2) 0 var(--s1);
    font-size: var(--fs-lobby-title);
  }
  h1 span {
    color: var(--c-muted);
    font-size: var(--fs-note);
    font-weight: var(--fw-text);
  }
  .lead {
    margin: 0 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s2);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
  }
  @media (min-width: 640px) {
    ul {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @media (min-width: 1024px) {
    ul {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: var(--s3);
    }
  }
</style>
