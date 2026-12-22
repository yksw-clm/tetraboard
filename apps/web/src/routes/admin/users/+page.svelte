<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { gameName, usersHref } from "#lib/admin/presentation.ts";
  import UserSearchRow from "./UserSearchRow.svelte";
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
  <label for="query">@ID・名前・内部 ID・ルーム ID</label>
  <div class="search">
    <input id="query" name="q" value={data.q} />
    <Button type="submit" variant="primary">探す</Button>
  </div>
</form>

{#if data.result.kind === "users"}
  {#if data.result.room}
    {@const room = data.result.room}
    <section class="admin-panel room" aria-label="ルーム">
      <span class="admin-chip">ルーム</span>
      <h2>{room.name}</h2>
      <p>{gameName(room.gameId)}・{roomStatuses[room.status]}</p>
      <h3 class="admin-subheading">席の人間</h3>
      {#if !room.players.length}<p class="admin-muted">席に人間はいません。</p>{/if}
      <ul class="admin-list">
        {#each room.players as id (id)}
          <li>{playerProfile(id, room.profiles).name} <a href={usersHref(id, data.q)}>{id}</a></li>
        {/each}
      </ul>
    </section>
  {:else if data.result.roomQuery}
    <p class="admin-muted">ルーム ID「{data.q}」のルームは見つかりません。</p>
  {/if}

  <p class="admin-muted">
    「{data.q}」に当たる人 {data.result.users.length} 人
    <small>名前の一部・@ID の前方・古い @ID。新しく作られた順に 50 人まで</small>
  </p>
  {#if data.result.limited}<p>50 人まで出しています。言葉を足して絞ってください</p>{/if}
  {#if data.result.users.length}
    <ul class="admin-panel results">
      {#each data.result.users as user (user.id)}
        <UserSearchRow {user} from={data.q} />
      {/each}
    </ul>
  {/if}
{/if}

<style>
  h1,
  h2 {
    margin: 0 0 var(--s3);
  }
  form {
    margin-bottom: var(--s4);
  }
  .room {
    margin-bottom: var(--s4);
  }
  .room h2 {
    margin-top: var(--s2);
  }
  .search {
    display: flex;
    gap: var(--s2);
    margin-top: var(--s2);
  }
  label {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  input {
    width: 24rem;
    height: var(--control);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
    min-width: 0;
    padding: var(--s2) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
  }
  .results {
    padding: 0;
    list-style: none;
  }
  small {
    display: block;
    font-size: var(--fs-small);
  }
  @media (min-width: 761px) {
    small {
      display: inline;
      margin-inline-start: var(--s2);
    }
  }
</style>
