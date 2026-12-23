<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import ShareSheet from "@tetraboard/ui/ShareSheet";
  import { avatarImage, type AvatarRef } from "#lib/profile/avatars.ts";
  import { joinedMonth } from "#lib/mypage/records.ts";

  let {
    player,
    createdAt,
    total,
    own,
    canonicalUrl,
  }: {
    player: {
      name: string;
      avatar: AvatarRef;
      handle: string | null;
      guest: boolean;
      premium?: boolean;
    };
    createdAt: number | null;
    total: number;
    own: boolean;
    canonicalUrl: string;
  } = $props();
  let sharing = $state(false);
</script>

<GreenBand compact>
  <div class="profile">
    <span class="avatar-frame">
      <Avatar kind="human" premium={player.premium} {...avatarImage(player.avatar)} />
    </span>
    <div class="details">
      <h1><FitText text={player.name} wrap /><PremiumNameSuffix premium={player.premium} /></h1>
      {#if player.handle}<p>@{player.handle}</p>{/if}
      {#if player.guest}<p><span class="guest">ゲスト</span></p>{/if}
      <p>{createdAt === null ? `${total}局` : `${joinedMonth(createdAt)} ・ ${total}局`}</p>
      <div class="actions">
        <button type="button" onclick={() => (sharing = true)}>共有</button>
        {#if own}<a href="/account">マイページへ</a>{/if}
      </div>
    </div>
  </div>
</GreenBand>

{#if sharing}
  <ShareSheet
    label="プレイヤーページを共有"
    lead="URL をコピーするか、アプリで共有できます。"
    url={canonicalUrl}
    text="TetraBoard のプレイヤーのページです。"
    xLabel="X で共有"
    close={() => (sharing = false)}
  />
{/if}

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    margin-top: var(--s2);
  }
  .profile {
    display: flex;
    align-items: center;
    gap: var(--s4);
  }
  .avatar-frame {
    --card-bg: var(--c-lobby-green);
    --avatar-size: var(--mypage-avatar);
    display: inline-grid;
    flex: none;
    border-radius: 50%;
  }
  .details {
    grid-template-columns: minmax(0, 1fr);
    display: grid;
    flex: 1;
    min-width: 0;
  }
  h1 {
    --fit-base: var(--fs-lobby-greeting);
    margin: 0;
    font-size: var(--fs-lobby-greeting);
  }
  p {
    display: flex;
    align-items: center;
    gap: var(--s1);
    margin: 0;
    font-size: var(--fs-label);
    color: var(--c-mypage-profile-note);
  }
  .guest {
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-lobby-panel);
  }
  a,
  button {
    justify-self: start;
    padding: var(--s1) var(--s3);
    border: var(--bw) solid var(--c-lobby-button-border);
    border-radius: var(--r-button);
    background: var(--c-lobby-panel);
    color: inherit;
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
    text-decoration: none;
    cursor: pointer;
  }
</style>
