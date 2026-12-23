<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";
  import Button from "@tetraboard/ui/Button";
  import { announcementLobbyDate } from "#lib/announcements/input.ts";
  import { announcementKinds, parseAnnouncementKind } from "#lib/announcements/kinds.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  function lobbyStatus(until: number) {
    if (until <= data.now) return "ロビー: 期限切れ";
    const [, month, day] = announcementLobbyDate(until).split("-");
    return `ロビー: ${Number(month)}/${Number(day)} まで`;
  }
</script>

<section class="admin-panel">
  <div class="header">
    <h1>お知らせ</h1>
    <Button href="/admin/announcements/new">お知らせを作る</Button>
  </div>
  {#if data.items.length === 0}
    <p class="admin-muted">お知らせはまだありません。</p>
  {:else}
    <ul class="admin-list">
      {#each data.items as item (item.id)}
        {@const kind = parseAnnouncementKind(item.kind)}
        <li>
          <a class="entry" href={`/admin/announcements/${item.id}`}>
            <time datetime={item.date}>{item.date.replaceAll("-", "/")}</time>
            <span class="admin-chip">{kind ? announcementKinds[kind] : item.kind}</span>
            <span class="admin-chip">{item.published ? "公開" : "非公開"}</span>
            {#if item.lobby_until !== null}<span>{lobbyStatus(item.lobby_until)}</span>{/if}
            <strong>{item.title}</strong>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
  {#if data.page > 1 || data.hasNext}
    <nav aria-label="お知らせのページ">
      {#if data.page > 1}<Button href={`?page=${data.page - 1}`}>前のページ</Button>{/if}
      {#if data.hasNext}<Button href={`?page=${data.page + 1}`}>次のページ</Button>{/if}
    </nav>
  {/if}
</section>

<style>
  h1 {
    margin: 0;
  }
  .header,
  .entry,
  nav {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s2);
  }
  .header {
    justify-content: space-between;
    margin-bottom: var(--s3);
  }
  .entry {
    padding: var(--s2);
    border-radius: var(--r-button);
  }
  @media (hover: hover) and (pointer: fine) {
    .entry:hover {
      background: var(--c-accent-soft);
    }
  }
  strong {
    flex-basis: 100%;
    overflow-wrap: anywhere;
  }
</style>
