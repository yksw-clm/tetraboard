<script lang="ts">
  import type { Account } from "#lib/auth.ts";
  import ProfileBand from "./ProfileBand.svelte";
  import PlayerRecords from "./PlayerRecords.svelte";
  import type { MatchPage, Standing } from "./records";

  let {
    account,
    mypage,
    now,
  }: {
    account: Account;
    mypage: { createdAt: number | null; total: number; standings: Standing[]; recent: MatchPage };
    now: number;
  } = $props();
</script>

<main>
  <ProfileBand {account} createdAt={mypage.createdAt} total={mypage.total} />
  <PlayerRecords
    {mypage}
    {now}
    showStandings={account.state !== "none"}
    matchesUrl="/api/account/matches"
  />
</main>
