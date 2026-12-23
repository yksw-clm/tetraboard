<script lang="ts">
  import AnnouncementBody from "./AnnouncementBody.svelte";
  import AnnouncementKindBadge from "./AnnouncementKindBadge.svelte";

  let {
    date,
    kind,
    title,
    body,
    heading = "h3",
  }: {
    date: string;
    kind: string;
    title: string;
    body: string;
    heading?: "h1" | "h3";
  } = $props();
</script>

<article>
  <div class="meta">
    {#if date}<time datetime={date}>{date.replaceAll("-", "/")}</time>{/if}
    <AnnouncementKindBadge {kind} />
  </div>
  {#if title}<svelte:element this={heading} class="title">{title}</svelte:element>{/if}
  <div class="text"><AnnouncementBody {body} /></div>
</article>

<style>
  article {
    display: grid;
    gap: var(--s3);
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  time {
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .title {
    margin: 0;
    font-size: var(--fs-lobby-title);
    line-height: 1.4;
  }
  .text {
    border-top: var(--bw) solid var(--c-border);
    padding-top: var(--s3);
    line-height: 1.8;
  }
  .text :global(a) {
    color: var(--c-accent-text);
  }
</style>
