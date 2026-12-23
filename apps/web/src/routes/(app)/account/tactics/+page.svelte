<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import TacticDex from "#lib/tactics/TacticDex.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta title="戦法図鑑 | TetraBoard" noindex />
<TacticDex records={data.records} />
