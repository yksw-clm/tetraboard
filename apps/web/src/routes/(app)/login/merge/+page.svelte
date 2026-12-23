<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import MergeForm from "#lib/shell/MergeForm.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta title="ゲストの記録の引き継ぎ | TetraBoard" noindex />

<MergeForm returnTo={data.returnTo} />
