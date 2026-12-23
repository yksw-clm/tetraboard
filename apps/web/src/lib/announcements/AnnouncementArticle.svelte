<script lang="ts">
  import AnnouncementBody from "./AnnouncementBody.svelte";
  import { announcementKinds, parseAnnouncementKind } from "./kinds";

  let { date, kind, title, body }: { date: string; kind: string; title: string; body: string } =
    $props();
  const parsedKind = $derived(parseAnnouncementKind(kind));
</script>

<article>
  <div class="meta">
    {#if date}<time datetime={date}>{date.replaceAll("-", "/")}</time>{/if}
    {#if parsedKind}<span>{announcementKinds[parsedKind]}</span>{/if}
  </div>
  {#if title}<h3>{title}</h3>{/if}
  <AnnouncementBody {body} />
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
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  span {
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
  }
  h3 {
    margin: 0;
    font-size: var(--fs-heading);
  }
</style>
