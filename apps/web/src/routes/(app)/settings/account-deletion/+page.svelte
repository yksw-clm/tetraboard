<script lang="ts">
  import { isAccountChanged, useShownAccount } from "#lib/shown-account.ts";
  import { notifySessionEnded } from "#lib/session-signal.ts";
  import {
    deletionBlocked,
    isSuspensionResponse,
    suspensionFeedbackHref,
    useSuspensionNotice,
  } from "#lib/suspension/context.ts";
  import { invalidateAll } from "$app/navigation";
  import Button from "@tetraboard/ui/Button";
  import { tick } from "svelte";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import type { PageProps } from "./$types";

  const shownAccount = useShownAccount();
  const notice = useSuspensionNotice();
  let { data }: PageProps = $props();
  let confirmation = $state("");
  let declined = $state(false);
  let sending = $state(false);
  let deleted = $state(false);
  let error = $state("");
  let successHeading = $state<HTMLHeadingElement>();

  $effect(() => {
    if (data.suspension) declined = false;
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (sending || confirmation !== "退会する") return;

    const headers = shownAccount.headers();
    sending = true;
    error = "";
    try {
      if (await notice?.block("いまは退会できません")) return;
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ confirm: confirmation }),
      });
      if (response.status === 204) {
        void import("#lib/push/client.ts")
          .then(({ forgetDevice }) => forgetDevice())
          .catch(() => {});
        notifySessionEnded();
        try {
          await invalidateAll();
        } finally {
          deleted = true;
          await tick();
          successHeading?.focus();
        }
      } else if (await isAccountChanged(response)) {
        error = await shownAccount.changed();
      } else if (await isSuspensionResponse(response)) {
        declined = true;
        notice?.rejected("いまは退会できません");
      } else if (response.status === 409) {
        error = "ルームの席にいる間は退会できません。ルームを出てから、もう一度お試しください。";
      } else if (response.status === 503) {
        error =
          "Premium の契約を止められたか確かめられなかったため、退会していません。もう一度お試しください。";
      } else {
        throw new Error("Account deletion failed");
      }
    } catch {
      if (!deleted) error = "退会できませんでした。時間をおいてもう一度お試しください。";
    } finally {
      sending = false;
    }
  }
</script>

<PageMeta title="退会 | TetraBoard" noindex />

<main>
  <h1>退会</h1>
  {#snippet errorMessage()}
    {#if error}<p class="warning" role="alert">{error}</p>{/if}
  {/snippet}
  {#if deleted}
    <div class="card">
      <h2 bind:this={successHeading} tabindex="-1">退会しました</h2>
      <p>ご利用ありがとうございました。</p>
      <Button href="/">ロビーへ</Button>
    </div>
  {:else if data.account.state === "none"}
    <div class="card">
      <p>ログインしていません。</p>
      {@render errorMessage()}
      <Button href="/">ロビーへ</Button>
    </div>
  {:else if data.suspension || declined}
    <div class="card">
      <p>{deletionBlocked}</p>
      {@render errorMessage()}
      <Button href={suspensionFeedbackHref}>運営に伝える</Button>
    </div>
  {:else}
    <form class="card" onsubmit={submit}>
      <div>
        <h2>消えるもの</h2>
        <ul>
          <li>名前、アイコン、@ID</li>
          <li>ログインの手段（Google・Discord・X）との結び付き</li>
          <li>レートと、ランキングの順位</li>
          <li>送ったフィードバックと、送った通報に書いた文</li>
          {#if data.premiumMenu === "member" || data.premiumMenu === "payment"}
            <li>Premium の契約。退会したときに終わり、残りの期間の返金はしません</li>
          {/if}
        </ul>
      </div>
      <div>
        <h2>残るもの</h2>
        <ul>
          <li>対局の記録（棋譜）。名前は「退会したプレイヤー」と出ます</li>
          <li>対局した相手の戦績とレート</li>
        </ul>
      </div>
      <p class="warning">
        元に戻せません。同じ手段でもう一度ログインすると、新しいアカウントになります。
      </p>
      <div class="confirmation">
        <label for="confirmation">確かめのため「退会する」と入力してください</label>
        <input id="confirmation" bind:value={confirmation} disabled={sending} autocomplete="off" />
      </div>
      {@render errorMessage()}
      <div class="actions">
        <Button href="/settings/account" aria-disabled={sending}>やめる</Button>
        <Button type="submit" variant="danger" disabled={sending || confirmation !== "退会する"}>
          退会する
        </Button>
      </div>
    </form>
  {/if}
</main>

<style>
  main {
    max-width: var(--app-settings-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  h1 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-lobby-title);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  p,
  ul {
    margin: 0;
  }
  ul {
    margin-top: var(--s1);
    padding-inline-start: var(--s5);
  }
  .card {
    display: grid;
    gap: var(--s3);
    justify-items: start;
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
    font-size: var(--fs-label);
  }
  .warning {
    color: var(--c-danger);
  }
  .confirmation {
    display: grid;
    gap: var(--s1);
    justify-self: stretch;
  }
  input {
    min-width: 0;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
  }
  .actions {
    display: flex;
    gap: var(--s2);
    justify-self: end;
  }
</style>
