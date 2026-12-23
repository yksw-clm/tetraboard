<script lang="ts">
  import { untrack } from "svelte";
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import {
    createCurrentAppearance,
    provideCurrentAppearance,
  } from "#lib/appearance/current.svelte.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { matchMeta } from "#lib/shell/page-meta.ts";
  import { page } from "$app/state";
  import { gameEntry, gamePreload } from "#lib/games/index.ts";
  import { initialStep, replaySteps } from "#lib/replay/frames.ts";
  import ReplayView from "#lib/replay/ReplayView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  // 1 度だけ作り、data を読み直したときは選んだ組を残して合わせる。
  const current = createCurrentAppearance(untrack(() => data.record));
  $effect.pre(() => current.sync(data.record));
  provideCurrentAppearance(() => current);
  const look = () => shogiLook(current.appearance.shogi);
  provideShogiLook(look);
  const { record, definition, rules } = $derived(data);
  const entry = $derived(gameEntry(record.gameId));
  const steps = $derived(
    definition && rules ? replaySteps(definition, rules.isAutomaticEvent, record) : null,
  );
  const start = $derived(
    steps ? initialStep(page.url.searchParams.get("step"), steps.length - 1) : 0,
  );
</script>

<PageMeta {...matchMeta(record.gameId)} />

<svelte:head>
  {#each gamePreload(record.gameId, look) as href (href)}
    <link rel="preload" as="image" {href} />
  {/each}
</svelte:head>

{#if entry && definition && steps && rules}
  {#key record.publicId}
    <ReplayView
      {record}
      advantageAccess={data.advantageAccess}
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
