<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import FitText from "@tetraboard/ui/FitText";
  import { providerLabels, type Account } from "#lib/auth.ts";
  import ProfileEditor from "./ProfileEditor.svelte";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import CoverBand from "#lib/players/CoverBand.svelte";
  import ProviderLogo from "#lib/shell/ProviderLogo.svelte";
  import { joinedMonth } from "./records";
  import type { HandleChange } from "#lib/profile/handle-quota.ts";

  const suspensionNotice = useSuspensionNotice();
  let {
    account,
    cover = null,
    coverUploads = "closed",
    premium = false,
    coverEntry = false,
    hasSelectedCover = false,
    createdAt,
    total,
    handleChange,
    avatarUploads,
    now,
  }: {
    account: Account;
    cover?: string | null;
    coverUploads?: "open" | "closed";
    premium?: boolean;
    coverEntry?: boolean;
    hasSelectedCover?: boolean;
    createdAt: number | null;
    total: number;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
    now?: number;
  } = $props();
  let editing = $state(false);
</script>

{#snippet avatar()}
  <span class="avatar-frame"><AccountAvatar {account} /></span>
{/snippet}

{#snippet details()}
  {#if account.state === "none"}
    <h1>マイページ</h1>
    <p>ログインすると、ほかの端末でも記録を続けられます。</p>
    <a class="login" href="/login">ログイン</a>
  {:else}
    <h1><FitText text={account.profile.name} /><PremiumNameSuffix premium={account.premium} /></h1>
    {#if account.state === "member" && account.profile.handle}<p>
        @{account.profile.handle}
      </p>{/if}
    {#if account.state === "guest"}
      <p>ゲストで遊んでいます</p>
    {:else}
      {#each account.providers as provider (provider)}
        <p><ProviderLogo {provider} /> {providerLabels[provider]} でログイン中</p>
      {/each}
    {/if}
    <p>{createdAt === null ? `${total}局` : `${joinedMonth(createdAt)} ・ ${total}局`}</p>
  {/if}
{/snippet}

{#snippet actions()}
  <button
    type="button"
    onclick={async () => {
      if (!(await suspensionNotice?.block("いまはプロフィールを変えられません"))) editing = true;
    }}
  >
    {account.state !== "none" && account.profile.nameSet
      ? "プロフィールを編集"
      : "名前とアイコンを決める"}
  </button>
  {#if account.state === "guest"}
    <a href="/login">ログインして記録を残す</a>
  {/if}
{/snippet}

<CoverBand {cover} {avatar} {details} actions={account.state === "none" ? undefined : actions} />

{#if editing && account.state !== "none"}
  <ProfileEditor
    {account}
    {handleChange}
    {avatarUploads}
    {now}
    {cover}
    {coverUploads}
    {premium}
    {coverEntry}
    {hasSelectedCover}
    close={() => (editing = false)}
  />
{/if}

<style>
  .avatar-frame {
    --avatar-size: var(--mypage-avatar);
    --app-avatar-icon: var(--mypage-avatar-icon);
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
    --provider-logo-size: var(--fs-label);
  }
  a.login {
    margin-top: var(--s2);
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
