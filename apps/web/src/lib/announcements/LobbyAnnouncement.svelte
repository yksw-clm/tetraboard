<script lang="ts">
  import AnnouncementKindBadge from "./AnnouncementKindBadge.svelte";

  let {
    announcement,
  }: {
    announcement: { id: string; title: string; kind: string; date: string };
  } = $props();
  const date = $derived(announcement.date.slice(5).split("-").map(Number).join("/"));
</script>

<div class="announcement">
  <a href={`/updates/${announcement.id}`}>
    <span class="text">
      <span class="meta">
        <AnnouncementKindBadge kind={announcement.kind} />
        <time datetime={announcement.date}>{date}</time>
      </span>
      <span class="title">{announcement.title}</span>
    </span>
    <span class="chevron" aria-hidden="true">›</span>
  </a>
</div>

<style>
  .announcement {
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) 0;
  }
  a {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    color: inherit;
    text-decoration: none;
  }
  .text {
    display: grid;
    flex: 1;
    gap: var(--s1);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
  }
  .title {
    font-weight: var(--fw-strong);
  }
  .chevron {
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
    line-height: 1;
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover .title {
      text-decoration: underline;
    }
  }
</style>
