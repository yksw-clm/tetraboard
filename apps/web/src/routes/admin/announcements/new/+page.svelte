<script lang="ts">
  import AnnouncementEditor from "../AnnouncementEditor.svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const initial = $derived(form?.values ?? data.values);
</script>

{#key initial}
  <AnnouncementEditor {initial} now={form?.now ?? data.now} errors={form?.errors} />
{/key}
