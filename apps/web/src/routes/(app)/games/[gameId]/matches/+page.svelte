<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import GameMatchList from "#lib/records/GameMatchList.svelte";
  import { emptyMatches, matchKindLabels } from "#lib/records/match-kind.ts";
  import { matchPages } from "#lib/records/match-pages.svelte.ts";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  const kinds = [undefined, "rated", "human", "tournament"] as const;
  const title = $derived(`${data.game.name}の最近の対局`);
  const history = matchPages(
    () => data.recent,
    () => (data.kind ? { kind: data.kind } : {}),
    () => `/api/games/${data.game.id}/matches`,
  );
</script>

<PageMeta game={data.game} title={`${title} | TetraBoard`} description={title} noindex />

<main>
  <GreenBand compact>
    <a class="back" href={`/games/${data.game.id}`}>‹ {data.game.name}</a>
    <h1>{title}</h1>
  </GreenBand>
  <div class="body">
    <div class="filters" role="group" aria-label="対局の種類">
      {#each kinds as kind (kind)}
        <ChoiceChip
          check
          pressed={kind === history.filter.kind}
          onclick={() => history.select(kind ? { kind } : {})}
        >
          {kind ? matchKindLabels[kind] : "すべて"}
        </ChoiceChip>
      {/each}
    </div>
    <div aria-busy={history.busy} class:loading={history.busy}>
      {#if history.matches.length}
        <GameMatchList matches={history.matches} now={data.now} />
      {:else if !history.busy && !history.failed}
        <EmptyPanel message={emptyMatches(history.filter)} />
      {/if}
    </div>
    {#if history.failed}
      <p class="error" role="alert">対局を読み込めませんでした。</p>
      <Button onclick={history.retry}>もう一度読む</Button>
    {:else if history.before}
      <div class="more">
        <Button disabled={history.busy} onclick={history.more}>もっと見る</Button>
      </div>
    {/if}
  </div>
</main>

<style>
  .back {
    color: var(--c-lobby-lime);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  .body {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    margin-bottom: var(--s3);
  }
  .loading {
    opacity: var(--disabled-opacity);
  }
  .more {
    display: flex;
    justify-content: center;
    margin-top: var(--s3);
  }
  .error {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
