<script lang="ts">
  import PracticeView from "#lib/practice/PracticeView.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

{#key data.game.id}
  <PracticeView game={data.game} playerName={data.playerName} />
{/key}
