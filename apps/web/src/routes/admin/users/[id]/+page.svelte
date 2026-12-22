<script lang="ts">
  import { userSearchHref } from "#lib/admin/presentation.ts";
  import UserInfo from "./UserInfo.svelte";
  import UserRecords from "./UserRecords.svelte";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../../admin.css";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>ユーザー | TetraBoard 管理</title></svelte:head>

<p class="back"><a href={userSearchHref(data.from)}>← ユーザーの検索へ</a></p>
{#if data.user.kind === "user"}
  {#if data.merged}<p class="admin-muted merged">
      統合元 <code>{data.merged}</code> から移りました
    </p>{/if}
  <div class="admin-grid">
    <UserInfo user={data.user} />
    <UserRecords user={data.user} from={data.from} merged={data.merged} />
  </div>
{:else}
  <h1>見つかりません</h1>
{/if}

<style>
  .back {
    margin: 0 0 var(--s3);
  }
  .merged {
    overflow-wrap: anywhere;
  }
</style>
