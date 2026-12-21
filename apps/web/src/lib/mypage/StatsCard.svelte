<script lang="ts">
  import { modeLabels } from "#lib/games/shared/mode.ts";
  import { lobbyGames, type LobbyMode, type LobbyGame } from "#lib/lobby/catalog.ts";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import ResultsBar from "./ResultsBar.svelte";
  import { rate, type MatchResult, type Standing } from "./records";

  let { standings }: { standings: Standing[] } = $props();
  let selected = $state<LobbyGame>();
  let mode = $state<LobbyMode>("singles");
  const game = $derived(
    selected ??
      lobbyGames.find(({ id }) => standings.some((row) => row.gameId === id)) ??
      lobbyGames[0],
  );
  const rows = $derived(standings.filter((row) => row.gameId === game.id && row.mode === mode));
  const total = $derived(rows.reduce((sum, row) => sum + row.count, 0));
  const results = $derived<MatchResult[]>(
    game.seats === 4 && mode === "singles" ? [1, 2, 3, 4] : ["win", "draw", "loss"],
  );
  const buckets = $derived(
    results.map((result) => ({
      result,
      count: rows.find((row) => row.result === result)?.count ?? 0,
    })),
  );
</script>

<div class="games" role="group" aria-label="ゲーム">
  {#each lobbyGames as option (option.id)}
    <ChoiceChip
      pressed={game.id === option.id}
      onclick={() => {
        selected = option;
        mode = "singles";
      }}
    >
      {option.name}
    </ChoiceChip>
  {/each}
</div>
<div class="card">
  <div class="heading">
    <h3>{game.name}</h3>
    <!-- レートはゲーム名とモードの切り替えの間に表示する。 -->
    {#if game.seats === 4}
      <div class="modes" role="group" aria-label="モード">
        {#each game.modes as option (option)}
          <ChoiceChip pressed={mode === option} onclick={() => (mode = option)}>
            {modeLabels[option]}
          </ChoiceChip>
        {/each}
      </div>
    {/if}
  </div>
  {#if total === 0}
    <p class="empty">まだ対局がありません。</p>
  {:else}
    <p class="count">
      <span><b>{total}</b>局</span>
      <span>{buckets[0].result === 1 ? "1位率" : "勝率"} {rate(buckets[0].count, total)}</span>
    </p>
    <ResultsBar {buckets} />
  {/if}
  <p class="note">対人戦の記録です。CPU が入った対局は数えません。</p>
</div>

<style>
  .games,
  .modes {
    display: flex;
  }
  .games {
    gap: var(--s2);
    overflow-x: auto;
    margin-bottom: var(--s4);
    padding: var(--bw-strong);
    margin-inline: calc(-1 * var(--bw-strong));
    scrollbar-width: none;
    --choice-padding: var(--s3);
  }
  .modes {
    gap: var(--s1);
    --choice-height: var(--mypage-mode-height);
    --choice-padding: var(--s2);
    --choice-font: var(--fs-label);
  }
  .card {
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    padding: var(--s4);
  }
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
  }
  h3 {
    margin: 0;
    font-size: var(--fs-lobby-game);
  }
  .count,
  .empty,
  .note {
    margin: var(--s3) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: var(--s4);
    margin-bottom: var(--s2);
  }
  .count b {
    color: var(--c-text);
    font-size: var(--fs-mypage-total);
  }
  .note {
    font-size: var(--fs-small);
  }
</style>
