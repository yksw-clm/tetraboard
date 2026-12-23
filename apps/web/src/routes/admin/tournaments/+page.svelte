<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";
  import { enhance } from "$app/forms";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import { adminTime, gameName } from "#lib/admin/presentation.ts";
  import {
    TOURNAMENT_CREATION_CLOSED,
    tournamentClockName,
    tournamentTimeRange,
  } from "#lib/admin/tournament-input.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let confirming = $state<PageProps["data"]["items"][number]>();
  let busy = $state(false);
  const viewLabels = {
    upcoming: "これから",
    active: "開催中・結果待ち",
    finished: "終わり",
    cancelled: "中止",
  };
  const empty = {
    upcoming: "これからの大会はありません。",
    active: "開催中・結果待ちの大会はありません。",
    finished: "終わった大会はありません。",
    cancelled: "中止した大会はありません。",
  };
  const statusLabels = {
    upcoming: "開催前",
    running: "開催中",
    closing: "結果待ち",
    finished: "終わり",
    cancelled: "中止",
  };
  const cancelAction = "?/cancel";
</script>

<section class="admin-panel">
  <div class="header">
    <h1>大会</h1>
    {#if data.creationOpen}
      <Button href="/admin/tournaments/new">特別な回を足す</Button>
    {/if}
  </div>
  {#if !data.creationOpen}<p class="admin-note">{TOURNAMENT_CREATION_CLOSED}</p>{/if}
  {#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
  {#if data.created}<p role="status">第 {data.created} 回を足しました。</p>{/if}
  {#if data.cancelled}<p role="status">第 {data.cancelled} 回を中止しました。</p>{/if}
  <nav aria-label="大会の状態" class="tabs">
    {#each Object.entries(viewLabels) as [view, label] (view)}
      <a href={`?view=${view}`} aria-current={view === data.view ? "page" : undefined}>{label}</a>
    {/each}
  </nav>
  {#if data.items.length === 0}
    <p class="admin-muted">{empty[data.view]}</p>
  {:else}
    <ul class="admin-list">
      {#each data.items as item (item.id)}
        <li class="entry">
          <div class="summary">
            <div class="line">
              <strong>第 {item.number} 回</strong>
              <span>{gameName(item.gameId)}</span>
              <span class="admin-chip">{item.kind === "weekly" ? "毎週" : "特別"}</span>
              <span class="admin-chip">{statusLabels[item.status]}</span>
            </div>
            <div class="line detail">
              <time datetime={new Date(item.startsAt).toISOString()}>
                {tournamentTimeRange(item.startsAt, item.endsAt)}
              </time>
              <span>
                {item.settings
                  ? tournamentClockName(item.settings.timeControl)
                  : "時計の設定を確認できません"}
              </span>
              {#if item.cancelledAt !== null}
                <span>
                  中止日時 <time datetime={new Date(item.cancelledAt).toISOString()}>
                    {adminTime(item.cancelledAt, true)}
                  </time>
                </span>
              {/if}
            </div>
          </div>
          {#if item.status === "upcoming"}
            <Button onclick={() => (confirming = item)}>中止する…</Button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if data.page > 1 || data.hasNext}
    <nav aria-label="大会のページ">
      {#if data.page > 1}<Button href={`?view=${data.view}&page=${data.page - 1}`}>
          前のページ
        </Button>{/if}
      {#if data.hasNext}<Button href={`?view=${data.view}&page=${data.page + 1}`}>
          次のページ
        </Button>{/if}
    </nav>
  {/if}
</section>

{#if confirming}
  {@const title = `第 ${confirming.number} 回 ${gameName(confirming.gameId)}（${tournamentTimeRange(confirming.startsAt, confirming.endsAt)}）を中止しますか？`}
  <Dialog {busy} label={title} close={() => (confirming = undefined)} focusTarget="h2">
    <h2>{title}</h2>
    <p>
      中止は取り消せません。毎週の回は、中止しても作り直されません。一覧と詳細には「中止」と出ます。
    </p>
    <form
      method="POST"
      action={cancelAction}
      use:enhance={({ cancel }) => {
        if (busy) {
          cancel();
          return;
        }
        busy = true;
        return async ({ update }) => {
          try {
            await update();
          } finally {
            confirming = undefined;
            busy = false;
          }
        };
      }}
    >
      <input type="hidden" name="id" value={confirming.id} />
      <Button onclick={() => (confirming = undefined)} disabled={busy}>やめる</Button>
      <Button variant="danger" type="submit" disabled={busy}>中止する</Button>
    </form>
  </Dialog>
{/if}

<style>
  h1 {
    margin: 0;
  }
  .header,
  .line,
  nav,
  form {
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2) var(--s4);
    padding-inline: var(--s2);
  }
  .summary {
    display: grid;
    gap: var(--s1);
    min-width: 0;
  }
  .detail {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .entry,
  h2,
  p {
    overflow-wrap: anywhere;
  }
  .tabs {
    margin-bottom: var(--s4);
  }
  .tabs a {
    border-radius: var(--r-pill);
    padding: var(--s2) var(--s4);
    background: var(--c-surface);
    color: var(--c-text);
    text-decoration: none;
  }
  .tabs a[aria-current] {
    background: var(--c-accent-soft);
  }
  @media (hover: hover) and (pointer: fine) {
    .tabs a:hover {
      background: var(--c-accent-soft);
    }
  }
  .error {
    color: var(--c-danger);
  }
</style>
