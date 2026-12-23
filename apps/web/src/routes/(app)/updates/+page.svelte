<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import AnnouncementKindBadge from "#lib/announcements/AnnouncementKindBadge.svelte";
  import EmptyPanel from "#lib/shell/EmptyPanel.svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const pageHref = (n: number) => `/updates${n > 1 ? `?page=${n}` : ""}`;
  const slash = (date: string) => date.replaceAll("-", "/");
</script>

<PageMeta
  title="お知らせ | TetraBoard"
  noindex
  description="TetraBoard の改善、新機能、大会のお知らせです。"
/>

<main>
  <GreenBand compact>
    <div class="head">
      <h1>お知らせ</h1>
      <p>改善、新機能、大会のお知らせです。</p>
    </div>
  </GreenBand>
  <div class="body">
    {#if data.items.length === 0}
      <EmptyPanel message="まだお知らせはありません。" />
    {:else}
      <ul class="rows" role="list">
        {#each data.items as item (item.id)}
          <li>
            <a href={`/updates/${item.id}`}>
              <time datetime={item.date}>{slash(item.date)}</time>
              <span class="badge"><AnnouncementKindBadge kind={item.kind} /></span>
              <span class="title">{item.title}</span>
              <span class="chevron" aria-hidden="true">›</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
    {#if data.current > 1 || data.hasNext}
      <nav class="pager" aria-label="ページ">
        {#if data.current > 1}
          <Button href={pageHref(data.current - 1)} size="small">‹ 新しいお知らせ</Button>
        {/if}
        {#if data.hasNext}
          <Button href={pageHref(data.current + 1)} size="small" class="older">
            前のお知らせ ›
          </Button>
        {/if}
      </nav>
    {/if}
  </div>
</main>

<style>
  .head {
    max-width: calc(var(--app-settings-width) - 2 * var(--s4));
    margin-inline: auto;
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-title);
  }
  p {
    margin: var(--s1) 0 0;
    font-size: var(--fs-note);
  }
  .body {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s4) var(--s4) var(--s8);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  a {
    color: inherit;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover .title {
      text-decoration: underline;
    }
  }
  time {
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .title {
    font-weight: var(--fw-strong);
  }

  .rows li + li {
    border-top: var(--bw) solid var(--c-border);
  }
  .rows a {
    display: grid;
    grid-template-columns: auto 1fr auto;
    grid-template-areas: "date badge chevron" "title title chevron";
    align-items: center;
    gap: var(--s1) var(--s2);
    padding: var(--s3) var(--s2) var(--s3) var(--s4);
  }
  .rows time {
    grid-area: date;
  }
  .rows .badge {
    grid-area: badge;
  }
  .rows .title {
    grid-area: title;
  }
  .chevron {
    grid-area: chevron;
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
  @media (min-width: 640px) {
    .rows a {
      grid-template-columns: 5.5em 4em 1fr auto;
      grid-template-areas: "date badge title chevron";
      /* 題が折り返しても、日付と札を題の 1 行目にそろえる。 */
      align-items: baseline;
      gap: var(--s3);
    }
    .chevron {
      align-self: center;
    }
  }

  .pager {
    display: flex;
    gap: var(--s2);
    margin-top: var(--s5);
  }
  .pager :global(.older) {
    margin-inline-start: auto;
  }
</style>
