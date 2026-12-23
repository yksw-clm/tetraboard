<script lang="ts">
  import { untrack } from "svelte";
  import { provideShogiLook, shogiLook } from "@tetraboard/shogi-ui/look";
  import {
    createCurrentAppearance,
    provideCurrentAppearance,
  } from "#lib/appearance/current.svelte.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { practiceMeta } from "#lib/shell/page-meta.ts";
  import PracticeView from "#lib/practice/PracticeView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  // 1 度だけ作り、data を読み直したときは選んだ組を残して合わせる。
  const current = createCurrentAppearance(untrack(() => data));
  $effect.pre(() => current.sync(data));
  provideCurrentAppearance(() => current);
  const look = () => shogiLook(current.appearance.shogi);
  provideShogiLook(look);
</script>

<PageMeta {...practiceMeta(data.game)} />

{#key data.game.id}
  <PracticeView game={data.game} player={data.player} />
{/key}
