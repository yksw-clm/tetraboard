<script lang="ts">
  import AnnouncementEditor from "../AnnouncementEditor.svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  const initial = $derived(form?.values ?? data.values);
</script>

{#key initial}
  <AnnouncementEditor
    {initial}
    now={form?.now ?? data.now}
    item={data.item}
    latest={form?.latest}
    version={form?.version ?? data.item.version}
    message={form?.message}
    errors={form?.errors}
    saved={data.saved}
  />
{/key}
