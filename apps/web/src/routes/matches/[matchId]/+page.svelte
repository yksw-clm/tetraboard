<script lang="ts">
  import { page } from "$app/state";
  import { gameEntry } from "#lib/games/index.ts";
  import { initialStep, replaySteps } from "#lib/replay/frames.ts";
  import ReplayView from "#lib/replay/ReplayView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const { record, definition, rules } = $derived(data);
  const entry = $derived(gameEntry(record.gameId));
  const steps = $derived(
    definition && rules ? replaySteps(definition, rules.isAutomaticEvent, record) : null,
  );
  const start = $derived(
    steps ? initialStep(page.url.searchParams.get("step"), steps.length - 1) : 0,
  );
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
  <title>{entry ? `${entry.shape.title}の対局` : "対局の再生"} | TetraBoard</title>
  {#each entry?.preload ?? [] as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#if entry && definition && steps && rules}
  {#key record.publicId}
    <ReplayView
      {record}
      {definition}
      {steps}
      {start}
      describeStep={rules.describeStep}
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
