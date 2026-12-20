<script lang="ts">
  import { gameEntry } from "#lib/games/index.ts";
  import { replayPositions } from "#lib/replay/frames.ts";
  import ReplayView from "#lib/replay/ReplayView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const { record, definition, rules } = $derived(data);
  const entry = $derived(gameEntry(record.gameId));
  const positions = $derived(
    definition && rules && replayPositions(definition, rules.isAutomaticEvent, record),
  );
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
  <title>{entry ? `${entry.shape.title}の対局` : "対局の再生"} | TetraBoard</title>
  {#each entry?.preload ?? [] as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#if entry && positions}
  {#key record.publicId}
    <ReplayView
      publicId={record.publicId}
      endedAt={record.endedAt}
      {positions}
      component={entry.component}
    />
  {/key}
{:else}
  <main><p>この対局は再生できません</p></main>
{/if}

<style>
  main {
    padding: var(--s4);
  }
</style>
