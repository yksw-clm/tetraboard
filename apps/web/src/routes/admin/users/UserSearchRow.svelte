<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import { adminDate, usersHref } from "#lib/admin/presentation.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { AdminUserSummary } from "#lib/server/admin/users.ts";

  let { user, from }: { user: AdminUserSummary; from: string } = $props();
</script>

<li>
  <a class="user" href={usersHref(user.id, from)}>
    <span class="avatar"><Avatar {...avatarImage(user.profile.avatar)} /></span>
    <span class="identity">
      <FitText text={user.profile.name} wrap />
      {#if user.profile.handle || user.oldHandle}
        <span class="admin-muted handle">
          {#if user.profile.handle}<span>@{user.profile.handle}</span>{/if}
          {#if user.oldHandle}<small>古い @ID @{user.oldHandle}</small>{/if}
        </span>
      {/if}
      <small>
        {adminDate(user.at)}
        {user.deleted ? "退会" : user.recordOnly ? "旧版の記録" : "作成"}・対局 {user.matchCount}
      </small>
    </span>
    <span class="badges">
      <span class="admin-chip" class:deleted={user.deleted}>
        {user.deleted
          ? "退会"
          : user.recordOnly
            ? "旧版の記録"
            : user.member
              ? "ログイン"
              : "ゲスト"}
      </span>
      {#if user.suspended}<span class="admin-chip danger">利用停止中</span>{/if}
      {#if user.receivedCount > 0}
        <span class="admin-chip danger">受けた通報 {user.receivedCount}</span>
      {/if}
    </span>
  </a>
</li>

<style>
  .user {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3);
    color: var(--c-text);
    text-decoration: none;
  }
  .user:focus-visible {
    outline-offset: -2px;
  }
  @media (hover: hover) and (pointer: fine) {
    .user:hover {
      background: var(--c-accent-soft);
    }
  }
  .avatar {
    display: block;
    --avatar-size: var(--control);
  }
  .handle {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--s2);
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .badges {
    display: grid;
    justify-items: end;
    gap: var(--s1);
  }
  .danger {
    color: var(--c-danger);
    background: var(--c-danger-hover);
    border: var(--bw) solid var(--c-danger-border);
    font-weight: var(--fw-strong);
    white-space: nowrap;
  }
  .deleted {
    color: var(--c-note-text);
    background: var(--c-note-bg);
  }
  li:not(:first-child) {
    border-top: var(--bw) solid var(--c-border);
  }
</style>
