<script lang="ts">
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import type { Appearance } from "#lib/appearance/catalog.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { practiceMeta } from "#lib/shell/page-meta.ts";
  import PracticeView from "#lib/practice/PracticeView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let appearance = $state<Appearance>();
  const look = () => shogiLook((appearance ?? data.appearance).shogi);
  provideShogiLook(look);
</script>

<PageMeta {...practiceMeta(data.game)} />

{#key data.game.id}
  <PracticeView game={data.game} player={data.player} />
{/key}
