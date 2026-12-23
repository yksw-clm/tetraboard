<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import ChoiceChip from "@tetraboard/ui/ChoiceChip";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import TopicList from "#lib/board/TopicList.svelte";
  import { boardDescription as description, boardGameHref } from "#lib/board/topic.ts";
  import { lobbyGames } from "#lib/lobby/catalog.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta title="掲示板 | TetraBoard" {description} robots="noindex, follow" />

<main class="board">
  <GreenBand compact>
    <div class="intro">
      <div>
        <h1 class="board-heading">掲示板</h1>
        <p>{description}</p>
      </div>
      <Button href={boardGameHref("/board/new", data.game)} variant="band-primary">
        話題を作る
      </Button>
    </div>
  </GreenBand>
  <div class="listing">
    <nav class="chips" aria-label="ゲームで絞り込む">
      <ChoiceChip pressed={!data.game} href="/board">すべて</ChoiceChip>
      {#each lobbyGames as option (option.id)}
        <ChoiceChip pressed={data.game === option.id} href={boardGameHref("/board", option.id)}>
          {option.name}
        </ChoiceChip>
      {/each}
    </nav>
    {#key data.topics}
      <TopicList initial={data} game={data.game} now={data.now} />
    {/key}
  </div>
</main>

<style>
  .intro {
    display: grid;
    gap: var(--s3);
  }
  .intro p {
    font-size: var(--fs-note);
    margin-top: var(--s1);
  }
  .listing {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  .chips {
    display: flex;
    gap: var(--s2);
    overflow-x: auto;
    margin-inline: calc(-1 * var(--s4));
    padding: var(--s1) var(--s4) var(--s2);
    margin-bottom: var(--s3);
  }
  @media (min-width: 1024px) {
    .intro {
      grid-template-columns: 1fr auto;
      align-items: center;
    }
    .chips {
      flex-wrap: wrap;
    }
  }
</style>
