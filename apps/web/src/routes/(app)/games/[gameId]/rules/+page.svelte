<script lang="ts">
  import { page } from "$app/state";
  import { rulesBreadcrumbJsonLd, rulesBreadcrumbName } from "#lib/seo/structured-data.ts";
  import Button from "@tetraboard/ui/Button";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import HowToPlay from "#lib/how-to-play/HowToPlay.svelte";
  import { rulesContent } from "#lib/how-to-play/content.ts";
  import TutorialCard from "#lib/tutorial/TutorialCard.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { rulesMeta } from "#lib/how-to-play/meta.ts";
  import type { PageProps } from "./$types";

  let { data }: Pick<PageProps, "data"> = $props();
  const game = $derived(data.game);
  const gamePath = $derived(`/games/${game.id}`);
</script>

<PageMeta {...rulesMeta(game)} jsonLd={rulesBreadcrumbJsonLd(page.url.origin, game)} />

<main>
  <GreenBand compact>
    <nav aria-label="パンくず">
      <a href={gamePath}>{game.name}</a>
      <span aria-hidden="true">›</span>
      <span aria-current="page">{rulesBreadcrumbName}</span>
    </nav>
    <h1>{game.name}のルールと遊び方</h1>
    <p>{rulesContent[game.id].lead}</p>
  </GreenBand>
  <div class="body">
    {#if game.id === "four-shogi"}
      <TutorialCard href={`${gamePath}/practice`} />
    {/if}
    <HowToPlay gameId={game.id} />
    <div class="play">
      <Button href={gamePath} size="large" variant="primary">{game.name}で遊ぶ</Button>
    </div>
  </div>
</main>

<style>
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
    margin-block-end: var(--s2);
    font-size: var(--fs-note);
  }
  nav a {
    color: inherit;
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-greeting);
  }
  p {
    margin: var(--s2) 0 0;
    line-height: 1.7;
  }
  .body {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s6);
    display: grid;
    gap: var(--s4);
  }
  .play {
    display: flex;
    justify-content: center;
  }
</style>
