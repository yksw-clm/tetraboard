<script module lang="ts">
  import { lazy } from "#lib/sheet/lazy.ts";

  const reportSheet = lazy(() => import("#lib/report/ReportSheet.svelte"));
</script>

<script lang="ts">
  import { tick } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Button from "@tetraboard/ui/Button";
  import Menu from "@tetraboard/ui/Menu";
  import LazyMount from "#lib/sheet/LazyMount.svelte";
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
    playerId,
    viewerMember = false,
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
    playerId?: string;
    viewerMember?: boolean;
    canonicalUrl: string;
  } = $props();
  let sharing = $state(false);
  let reporting = $state(false);
  let menu = $state<HTMLElement>();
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

{#snippet bandButton(text: string, attributes: HTMLButtonAttributes)}
  <button class="band-button" type="button" {...attributes}>{text}</button>
{/snippet}

{#snippet actions()}
  {@render bandButton("共有", { onclick: () => (sharing = true) })}
  {#if viewerMember && !own && playerId}
    <Menu side="below">
      {#snippet trigger(attributes)}
        {@render bandButton("…", {
          ...attributes,
          "aria-label": "その他の操作",
          "aria-haspopup": "menu",
          onclick: async (event) => {
            attributes.onclick?.(event);
            if (!attributes["aria-expanded"]) {
              await tick();
              menu?.querySelector("button")?.focus();
            }
          },
        })}
      {/snippet}
      {#snippet children(close)}
        <div role="menu" aria-label="その他の操作" bind:this={menu}>
          <Button
            role="menuitem"
            variant="menu"
            onclick={() => {
              close(true);
              reporting = true;
            }}
          >
            通報する
          </Button>
        </div>
      {/snippet}
    </Menu>
  {/if}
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

{#if reporting && playerId}
  <LazyMount load={reportSheet.load} failed={() => (reporting = false)}>
    {#snippet children({ default: ReportSheet })}
      <ReportSheet
        initial={{
          kind: "account",
          accountId: playerId,
          label: player.name,
          avatar: player.avatar,
          coverImage: cover ?? undefined,
          message: message ?? undefined,
        }}
        close={() => (reporting = false)}
      />
    {/snippet}
  </LazyMount>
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
  /* 見た目は今の「共有」のまま、押せる所は上下に 4px ずつ足して 44px にする（カバーの帯と同じ）。 */
  .band-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 44px;
    /* 字の種類（日本語か「…」か）で高さが変わらないよう、行の高さを決める。 */
    line-height: 1.5;
  }
  .band-button::after {
    content: "";
    position: absolute;
    inset: -4px 0;
  }
  .guest {
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-lobby-panel);
  }
  a,
  .band-button {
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
