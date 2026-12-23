<script lang="ts">
  import { TOURNAMENT_NOTICE_MINUTES, weeklyTournamentNoticeLabel } from "@tetraboard/tournament";
  import { onMount } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import InstallHelp from "#lib/push/InstallHelp.svelte";
  import { pushDevice } from "#lib/push/device.svelte.ts";
  import { pushGameLabels, type PushGameId } from "#lib/push/games.ts";
  import AppIcon from "#lib/shell/AppIcon.svelte";

  let {
    game,
    publicKey,
    special = false,
    canSave,
    loginUrl,
  }: {
    game: PushGameId;
    publicKey: string;
    special?: boolean;
    canSave: boolean;
    loginUrl: string;
  } = $props();
  const noticeTime = $derived(weeklyTournamentNoticeLabel(game));
  const device = pushDevice(() => publicKey);
  const g = $derived(pushGameLabels[game]);
  const o = $derived(pushGameLabels[game === "four-shogi" ? "four-reversi" : "four-shogi"]);
  onMount(device.start);
</script>

{#if !canSave || (device.support && (device.support !== "ok" || device.ready))}
  <div class="push">
    {#if !canSave}
      <Button variant="band-primary" size="large" disabled>
        {special ? "開始を知らせる" : "毎週の開始を知らせる"}
      </Button>
      <p>ログインするか、ゲストで遊び始めると選べます。</p>
      <div><Button variant="band-primary" href={loginUrl}>ログイン</Button></div>
    {:else if device.support === "ios-tab"}
      <p>
        iPhone と iPad
        では、この画面をホーム画面に追加して、そこから開いたときだけ通知を受け取れます。
      </p>
      <div><InstallHelp band /></div>
    {:else if device.support === "unsupported"}
      <p>このブラウザは通知に対応していません。Chrome や Safari で開いてください。</p>
    {:else if device.support === "denied"}
      <Button variant="band-primary" size="large" disabled>通知が止められています</Button>
      <p>
        このブラウザで、TetraBoard
        の通知が止められています。ブラウザの設定で通知を許可すると、ここから受け取れます。
      </p>
    {:else if device.games[game]}
      <div class="enabled">
        <span class="bell filled"><AppIcon icon="bell" /></span>
        <strong>
          {special ? `${g.name}大会の開始を知らせます` : `毎週${g.day} ${noticeTime} に知らせます`}
        </strong>
        <button type="button" disabled={device.saving} onclick={() => device.choose(game, false)}>
          止める
        </button>
      </div>
      <p>
        {o.name}（{o.day}）も受け取るときは、<a href="/settings/notifications">
          設定の「通知」
        </a>で選べます。
      </p>
    {:else}
      <Button
        variant="band-primary"
        size="large"
        disabled={device.saving}
        onclick={() => device.choose(game, true)}
      >
        <span class="label">
          <span class="bell"><AppIcon icon="bell" /></span>{special
            ? "開始を知らせる"
            : "毎週の開始を知らせる"}
        </span>
      </Button>
      {#if special}
        <p>
          開始の {TOURNAMENT_NOTICE_MINUTES} 分前に、このブラウザに知らせます。毎週の{g.name}大会も届きます。
        </p>
      {:else}
        <p>
          毎週{g.day}の {noticeTime}（開始の {TOURNAMENT_NOTICE_MINUTES} 分前）に、このブラウザに知らせます。
        </p>
      {/if}
    {/if}
    {#if device.failed}<p role="alert">
        通知を受け付けられませんでした。時間をおいて、もう一度押してください。
      </p>{/if}
  </div>
{/if}

<style>
  .push {
    display: grid;
    gap: var(--s2);
    margin-block-start: var(--s4);
  }
  @media (min-width: 1024px) {
    .push {
      max-width: 360px;
    }
  }
  p {
    margin: 0;
    color: color-mix(in srgb, var(--c-surface) 85%, transparent);
    font-size: var(--fs-label);
  }
  .label,
  .enabled {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .label {
    justify-content: center;
  }
  .enabled {
    min-height: var(--control-lg);
    padding-inline: var(--s3);
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-button);
    background: var(--c-lobby-panel);
    font-size: var(--fs-label);
  }
  .bell {
    display: inline-flex;
    inline-size: 20px;
  }
  .filled {
    color: var(--c-lobby-lime);
  }
  .filled :global(path) {
    fill: currentColor;
  }
  button {
    margin-inline-start: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--c-lobby-lime);
    text-decoration: underline;
    font-weight: var(--fw-strong);
    white-space: nowrap;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.6;
  }
  a {
    color: inherit;
    text-decoration: underline;
  }
</style>
