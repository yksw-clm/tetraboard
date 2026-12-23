<script lang="ts">
  import type { TacticId } from "@tetraboard/four-shogi/tactics-table";
  import type { Account } from "#lib/auth.ts";
  import type { HandleChange } from "#lib/profile/handle-quota.ts";
  import type { ProfileDetails } from "#lib/profile/details.ts";
  import ProfileBand from "./ProfileBand.svelte";
  import PlayerRecords from "./PlayerRecords.svelte";
  import type { MypageData } from "./records";

  let {
    account,
    details,
    cover = null,
    coverUploads = "closed",
    premium = false,
    coverEntry = false,
    hasSelectedCover = false,
    mypage,
    statsEntry,
    usedTactics,
    now,
    handleChange,
    avatarUploads,
  }: {
    account: Account;
    details?: ProfileDetails;
    cover?: string | null;
    coverUploads?: "open" | "closed";
    premium?: boolean;
    coverEntry?: boolean;
    hasSelectedCover?: boolean;
    mypage: MypageData;
    usedTactics?: readonly TacticId[] | undefined;
    statsEntry?: boolean | undefined;
    now: number;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
  } = $props();
</script>

<main>
  <ProfileBand
    {account}
    {details}
    {cover}
    {coverUploads}
    {premium}
    {coverEntry}
    {hasSelectedCover}
    createdAt={mypage.createdAt}
    total={mypage.total}
    {handleChange}
    {avatarUploads}
    {now}
  />
  <PlayerRecords
    badges="progress"
    {mypage}
    favoriteGames={details?.favoriteGames}
    {statsEntry}
    {usedTactics}
    {now}
    showStandings={account.state !== "none"}
    matchesUrl="/api/account/matches"
  />
</main>
