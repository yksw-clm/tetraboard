<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import CoverBand from "#lib/players/CoverBand.svelte";
  import ProfileMessage from "./ProfileMessage.svelte";
  import ShareSheet from "@tetraboard/ui/ShareSheet";
  import { avatarImage, type AvatarRef } from "#lib/profile/avatars.ts";
  import { joinedMonth } from "#lib/mypage/records.ts";

  let {
    player,
    message,
    cover = null,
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
      premium?: true;
    };
    message?: string | null;
    cover?: string | null;
    createdAt: number | null;
    total: number;
    own: boolean;
    canonicalUrl: string;
  } = $props();
  let sharing = $state(false);
</script>

{#snippet avatar()}
  <span class="avatar-frame">
    <Avatar ringSpace kind="human" premium={player.premium} {...avatarImage(player.avatar)} />
  </span>
{/snippet}

{#snippet details()}
  <h1><FitText text={player.name} wrap /><PremiumNameSuffix premium={player.premium} /></h1>
  {#if player.handle}<p>@{player.handle}</p>{/if}
  {#if player.guest}<p><span class="guest">ゲスト</span></p>{/if}
  {#if message && !player.guest}<ProfileMessage {message} />{/if}
  <p>{createdAt === null ? `${total}局` : `${joinedMonth(createdAt)} ・ ${total}局`}</p>
{/snippet}

{#snippet actions()}
  <button type="button" onclick={() => (sharing = true)}>共有</button>
  {#if own}<a href="/account">マイページへ</a>{/if}
{/snippet}

<CoverBand {cover} {avatar} {details} {actions} />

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
  .avatar-frame {
    --avatar-size: var(--mypage-avatar);
    display: inline-grid;
    flex: none;
    border-radius: 50%;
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
