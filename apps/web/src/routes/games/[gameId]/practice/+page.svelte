<script lang="ts">
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { practiceMeta } from "#lib/shell/page-meta.ts";
  import PracticeView from "#lib/practice/PracticeView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const look = () => shogiLook(data.appearance.shogi);
  provideShogiLook(look);
</script>

<PageMeta {...practiceMeta(data.game)} />

{#key data.game.id}
  <PracticeView game={data.game} player={data.player} />
{/key}
