<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import FitText from "@tetraboard/ui/FitText";
  import { providerLabels, type Account } from "#lib/auth.ts";
  import ProfileEditor from "./ProfileEditor.svelte";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import ProviderLogo from "#lib/shell/ProviderLogo.svelte";
  import { joinedMonth } from "./records";
  import type { HandleChange } from "#lib/profile/handle-quota.ts";

  const suspensionNotice = useSuspensionNotice();
  let {
    account,
    createdAt,
    total,
    handleChange,
    avatarUploads,
    now,
  }: {
    account: Account;
    createdAt: number | null;
    total: number;
    handleChange?: HandleChange;
    avatarUploads?: "open" | "closed";
    now?: number;
  } = $props();
  let editing = $state(false);
</script>

<GreenBand compact>
  <div class="profile">
    <span class="avatar-frame"><AccountAvatar {account} /></span>
    <div class="details">
      {#if account.state === "none"}
        <h1>マイページ</h1>
        <p>ログインすると、ほかの端末でも記録を続けられます。</p>
        <a href="/login">ログイン</a>
      {:else}
        <h1>
          <FitText text={account.profile.name} /><PremiumNameSuffix premium={account.premium} />
        </h1>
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
        <div class="actions">
          <button
            type="button"
            onclick={async () => {
              if (!(await suspensionNotice?.block("いまはプロフィールを変えられません")))
                editing = true;
            }}
          >
            {account.profile.nameSet ? "プロフィールを編集" : "名前とアイコンを決める"}
          </button>
          {#if account.state === "guest"}
            <a href="/login">ログインして記録を残す</a>
          {/if}
        </div>
      {/if}
    </div>
  </div>
  {#if editing && account.state !== "none"}
    <ProfileEditor {account} {handleChange} {avatarUploads} {now} close={() => (editing = false)} />
  {/if}
</GreenBand>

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
    --app-avatar-icon: var(--mypage-avatar-icon);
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
    --provider-logo-size: var(--fs-label);
  }
  .details > a {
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
