<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { practiceMeta } from "#lib/shell/page-meta.ts";
  import PracticeView from "#lib/practice/PracticeView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta {...practiceMeta(data.game)} />

{#key data.game.id}
  <PracticeView game={data.game} player={data.player} />
{/key}
