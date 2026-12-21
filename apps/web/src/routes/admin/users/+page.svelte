<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import {
    adminTime,
    gameName,
    reportsHref,
    statusLabels,
    targetLabels,
    usersHref,
  } from "#lib/admin/presentation.ts";
  import { reportReasonLabels } from "#lib/report/reasons.ts";
  import { playerProfile } from "#lib/profile/players.ts";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data }: PageProps = $props();
  const roomStatuses = { waiting: "待機中", playing: "対局中", finished: "終局後" };
</script>

<svelte:head><title>ユーザー | TetraBoard 管理</title></svelte:head>

<h1>ユーザー</h1>
<form method="GET" action="/admin/users">
  <label for="query">内部 ID かルーム ID</label>
  <div class="search">
    <input id="query" name="q" value={data.q} />
    <Button type="submit" variant="primary">探す</Button>
  </div>
</form>

{#if data.result.kind === "room"}
  {#if data.result.room}
    {@const room = data.result.room}
    <section class="admin-panel">
      <h2>{room.name}</h2>
      <p>{gameName(room.gameId)}・{roomStatuses[room.status]}</p>
      <h3 class="admin-subheading">席の人間</h3>
      {#if !room.players.length}<p class="admin-muted">席に人間はいません。</p>{/if}
      <ul class="admin-list">
        {#each room.players as id (id)}
          <li>{playerProfile(id, room.profiles).name} <a href={usersHref(id)}>{id}</a></li>
        {/each}
      </ul>
    </section>
  {:else}
    <p>ルームが見つかりません</p>
  {/if}
{:else if data.result.kind === "account"}
  {#if data.result.account?.deleted}
    <section class="admin-panel">
      <h2>{data.result.account.profile.name}</h2>
      <p>内部 ID {data.result.account.id}</p>
    </section>
  {:else if data.result.account}
    {@const user = data.result.account}
    {#if user.mergedInto}
      <p>統合済み → <a href={usersHref(user.mergedInto)}>{user.mergedInto}</a></p>
    {/if}
    <div class="admin-grid">
      <section class="admin-panel">
        <span class="admin-chip">{user.providers.length ? "ログイン" : "ゲスト"}</span>
        <h2>{user.profile.name}</h2>
        {#if user.profile.handle}<p>@{user.profile.handle}</p>{/if}
        <dl>
          <dt>内部 ID</dt>
          <dd>{user.id}</dd>
          <dt>ログイン手段</dt>
          <dd>{user.providers.join("、") || "なし"}</dd>
          <dt>作成日時</dt>
          <dd>{adminTime(user.createdAt, true)}</dd>
          <dt>対局の数</dt>
          <dd>{user.matchCount}</dd>
          <dt>最後の対局</dt>
          <dd>{user.lastMatchAt === null ? "なし" : adminTime(user.lastMatchAt, true)}</dd>
          <dt>いま席に着いているルーム</dt>
          <dd>
            {#if user.rooms.length}
              <ul class="admin-list">
                {#each user.rooms as roomId (roomId)}
                  <li><a href={usersHref(roomId)}>{roomId}</a></li>
                {/each}
              </ul>
            {:else}
              なし
            {/if}
          </dd>
        </dl>
      </section>
      <section class="admin-panel" aria-label="通報">
        {#each [{ title: "受けた通報", reports: user.received }, { title: "送った通報", reports: user.sent }] as group (group.title)}
          <h2 class="admin-subheading">{group.title}</h2>
          {#if !group.reports.length}<p class="admin-muted">通報はありません。</p>{/if}
          <ul class="admin-list">
            {#each group.reports as report (report.id)}
              <li>
                <span class="admin-chip">{targetLabels[report.target_kind]}</span>
                <span class="admin-chip">{reportReasonLabels[report.reason] ?? report.reason}</span>
                <time class="admin-muted" datetime={new Date(report.created_at).toISOString()}>
                  {adminTime(report.created_at)}
                </time>
                <a href={reportsHref(report.status, report.target_kind, report.target_id)}>
                  {report.target_kind === "account"
                    ? (report.name ?? report.target_id)
                    : (report.room_name ?? report.target_id)}
                </a>
                <span class="admin-muted">{statusLabels[report.status]}</span>
              </li>
            {/each}
          </ul>
        {/each}
      </section>
    </div>
  {:else}
    <p>見つかりません</p>
  {/if}
{/if}

<style>
  h1,
  h2:not(.admin-subheading) {
    margin: 0 0 var(--s3);
  }
  .admin-chip + h2 {
    margin-top: var(--s2);
  }
  form {
    margin-bottom: var(--s4);
  }
  .search {
    display: flex;
    gap: var(--s2);
    margin-top: var(--s2);
  }
  input {
    width: 24rem;
    height: var(--control);
    font: inherit;
    font-size: var(--fs-body);
    min-width: 0;
    padding: var(--s2) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
  }
  dl {
    display: grid;
    gap: var(--s2) var(--s3);
    grid-template-columns: minmax(0, auto) minmax(0, 1fr);
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    margin: 0;
  }
  dd li {
    padding: 0;
  }
</style>
