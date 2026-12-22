<script lang="ts">
  import type { Account } from "#lib/auth.ts";
  import type { HandleChange } from "#lib/profile/handle-quota.ts";
  import ProfileBand from "./ProfileBand.svelte";
  import PlayerRecords from "./PlayerRecords.svelte";
  import type { MatchPage, Standing } from "./records";

  let {
    account,
    mypage,
    now,
    handleChange,
    avatarUploads,
  }: {
    account: Account;
    mypage: { createdAt: number | null; total: number; standings: Standing[]; recent: MatchPage };
    now: number;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
  } = $props();
</script>

<main>
  <ProfileBand
    {account}
    createdAt={mypage.createdAt}
    total={mypage.total}
    {handleChange}
    {avatarUploads}
    {now}
  />
  <PlayerRecords
    {mypage}
    {now}
    showStandings={account.state !== "none"}
    matchesUrl="/api/account/matches"
  />
</main>
