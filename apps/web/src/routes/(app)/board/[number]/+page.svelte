<script lang="ts">
  import { goto, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import TopicDetail from "#lib/board/TopicDetail.svelte";
  import { boardTopicTitle } from "#lib/board/topic.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  async function refreshAfterOpeningDeletion() {
    const path = page.url.pathname;
    await invalidateAll();
    if (page.url.pathname === path && page.status === 404)
      await goto("/board", { replaceState: true });
  }
</script>

<PageMeta title={`${boardTopicTitle(data.topic)} | 掲示板 | TetraBoard`} noindex />

{#key data.topic.number}
  <TopicDetail
    {data}
    origin={page.url.origin}
    path={page.url.pathname}
    {refreshAfterOpeningDeletion}
  />
{/key}
