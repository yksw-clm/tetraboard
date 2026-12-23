<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import {
    adminClock,
    adminDate,
    adminTime,
    gameName,
    usersHref,
    userSearchHref,
  } from "#lib/admin/presentation.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { AdminUser } from "#lib/server/admin/user-detail.ts";

  let { user }: { user: AdminUser } = $props();
  const providers: Record<string, string> = { google: "Google", discord: "Discord", x: "X" };
  let publicHref = $derived(
    "/users/" + (user.profile.handle ? "@" + user.profile.handle : encodeURIComponent(user.id)),
  );
</script>

<section class="admin-panel info" aria-label="基本情報">
  <div class="identity">
    <span class="avatar"><Avatar {...avatarImage(user.profile.avatar)} /></span>
    <div>
      <span class="admin-chip" class:deleted={user.deleted}>
        {user.deleted
          ? "退会"
          : user.recordOnly
            ? "旧版の記録"
            : user.liveDetails?.providers.length
              ? "ログイン"
              : "ゲスト"}
      </span>
      <h1>{user.profile.name}</h1>
      {#if user.profile.handle}<span class="admin-muted">@{user.profile.handle}</span>{/if}
      {#if user.message}<div class="profile-detail"><bdi>「{user.message}」</bdi></div>{/if}
      {#if user.favoriteGames.length}<div class="profile-detail">
          好きなゲーム {user.favoriteGames.map(gameName).join("、")}
        </div>{/if}
    </div>
  </div>
  <h2>アカウント</h2>
  <dl>
    <div>
      <dt>内部 ID</dt>
      <dd><code>{user.id}</code></dd>
    </div>
    {#if user.storedName !== null}
      <div>
        <dt>保存された名前</dt>
        <dd>
          <bdi class="stored-name">{user.storedName}</bdi>
          <small class="note">今の決まりに合わないため、未設定として表示しています</small>
        </dd>
      </div>
    {/if}
    <div>
      <dt>{user.deleted ? "退会" : "作成"}</dt>
      <dd>{adminDate(user.at)} <small>{adminClock(user.at)}</small></dd>
    </div>
    {#if user.liveDetails}
      {@const live = user.liveDetails}
      {#if live.providers.length}
        <div>
          <dt>ログイン手段</dt>
          <dd>
            {#each live.providers as entry (entry.provider)}
              <span class="item">
                {providers[entry.provider] ?? entry.provider}
                <small>{adminDate(entry.created_at)}〜</small>
              </span>
            {/each}
          </dd>
        </div>
      {/if}
      {#if live.merges.length}
        <div>
          <dt>統合したゲスト</dt>
          <dd>
            {#each live.merges as entry (entry.source_account_id)}
              <span class="item">
                <a href={usersHref(entry.source_account_id)}>
                  <code>{entry.source_account_id}</code>
                </a> <small>{adminDate(entry.merged_at)} 統合</small>
              </span>
            {/each}
          </dd>
        </div>
      {/if}
      {#if live.handles.length}
        <div>
          <dt>古い @ID</dt>
          <dd>
            {#each live.handles as { handle } (handle)}<span class="item">@{handle}</span>{/each}
          </dd>
        </div>
      {/if}
      {#if !user.recordOnly}
        <div>
          <dt>公開ページ</dt>
          <dd><a href={publicHref}>{publicHref}</a></dd>
        </div>
      {/if}
    {/if}
  </dl>
  <h2>活動</h2>
  <dl>
    <div>
      <dt>対局</dt>
      <dd>
        {user.counts.matches} 局 {#if user.lastMatchAt !== null}<small>
            最後 {adminTime(user.lastMatchAt, true)}
          </small>{/if}
      </dd>
    </div>
    {#if user.liveDetails}
      <div>
        <dt>いまの席</dt>
        <dd>
          {#each user.liveDetails.rooms as room (room.room_id)}
            <span class="item">
              <a href={userSearchHref(room.room_id)}>{room.room_id}</a>
              <small>
                {gameName(room.game_id)}・{room.status === "waiting" ? "待機中" : "対局中"}
              </small>
            </span>
          {:else}
            なし
          {/each}
        </dd>
      </div>
    {/if}
  </dl>
  {#if user.deleted}<p class="admin-muted">
      名前・@ID・ログイン手段・アイコンは退会で消えています。
    </p>{/if}
</section>

<style>
  .profile-detail {
    color: var(--c-muted);
    font-size: var(--fs-note);
    overflow-wrap: anywhere;
  }
  .info {
    container-type: inline-size;
  }
  .identity {
    display: grid;
    grid-template-columns: calc(2 * var(--s8)) minmax(0, 1fr);
    align-items: center;
    gap: var(--s3);
  }
  .avatar {
    display: block;
    --avatar-size: calc(2 * var(--s8));
  }
  h1 {
    margin: var(--s1) 0 0;
    font-size: var(--fs-heading);
  }
  h2 {
    color: var(--c-muted);
    font-size: var(--fs-label);
    border-top: var(--bw) solid var(--c-border);
    padding-top: var(--s3);
    margin: var(--s4) 0 var(--s2);
  }
  dl,
  dd {
    margin: 0;
  }
  dl {
    display: grid;
    gap: var(--s2);
  }
  dt {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  @container (width > 340px) {
    dl > div {
      display: grid;
      grid-template-columns: 7.5em minmax(0, 1fr);
      gap: var(--s2);
      align-items: baseline;
    }
  }
  .item {
    display: block;
  }
  .stored-name {
    overflow-wrap: anywhere;
  }
  .note {
    display: block;
    margin-inline-start: 0;
    white-space: normal;
  }
  small {
    margin-inline-start: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-small);
    white-space: nowrap;
  }
  .deleted {
    color: var(--c-note-text);
    background: var(--c-note-bg);
  }
  p {
    margin-bottom: 0;
  }
</style>
