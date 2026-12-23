<script lang="ts">
  import type { Account } from "#lib/auth.ts";
  import type { HandleChange } from "#lib/profile/handle-quota.ts";
  import ProfileBand from "./ProfileBand.svelte";
  import PlayerRecords from "./PlayerRecords.svelte";
  import type { MypageData } from "./records";

  let {
    account,
    cover = null,
    mypage,
    statsEntry,
    now,
    handleChange,
    avatarUploads,
  }: {
    account: Account;
    cover?: string | null;
    mypage: MypageData;
    statsEntry?: boolean | undefined;
    now: number;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
  } = $props();
</script>

<main>
  <ProfileBand
    {account}
    {cover}
    createdAt={mypage.createdAt}
    total={mypage.total}
    {handleChange}
    {avatarUploads}
    {now}
  />
  <PlayerRecords
    {mypage}
    {statsEntry}
    {now}
    showStandings={account.state !== "none"}
    matchesUrl="/api/account/matches"
  />
</main>
