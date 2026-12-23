<script lang="ts">
  import { playingElsewhereMessage, playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import { goto } from "$app/navigation";
  import { onDestroy, onMount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { ratedQueueSettings } from "@tetraboard/rating/public";
  import type { Account } from "#lib/auth.ts";
  import { timeOptionLabel } from "#lib/games/shared/time-control.ts";
  import type { LobbyGame } from "#lib/lobby/catalog.ts";
  import GameArt from "#lib/lobby/GameArt.svelte";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import { markRatedMatchInBackground } from "./attention.ts";
  import RatingBadge from "./RatingBadge.svelte";
  import { connectRatedQueue } from "./connection.ts";
  import { queueMessages, waiting, type QueueState } from "./queue-state.ts";

  let {
    game,
    account,
    rating,
    keyboard,
    again = false,
    close,
    suspended,
  }: {
    game: LobbyGame;
    account: Account;
    rating: { rating: number; games: number } | null;
    keyboard: boolean;
    again?: boolean;
    close: () => void;
    suspended: () => void;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const queue = $derived(ratedQueueSettings[game.id]);
  const clock = $derived(queue.settings.timeControl);
  const main = $derived(timeOptionLabel("main", clock.mainMs));
  const overtime = $derived(timeOptionLabel("byoyomi", clock.byoyomiMs));
  const clockLabel = $derived(
    clock.mainMs === 0
      ? `一手 ${overtime}`
      : clock.byoyomiMs === 0
        ? `${main}・切れ負け`
        : `${main}＋秒読み${overtime}`,
  );
  let view = $state<QueueState | { type: "start" }>({ type: "start" });
  const login = $derived(account.state !== "member" || view.type === "login");
  const searching = $derived(view.type === "waiting" || view.type === "saving");
  const others = $derived(view.type === "waiting" ? view.others : 0);
  const retryLabel = $derived(
    view.type === "error"
      ? view.reason === "failed"
        ? "もう一度探す"
        : view.reason === "replaced" || view.reason === "switched_game"
          ? "この画面で探す"
          : null
      : null,
  );
  let elapsed = $state(0);
  let content: HTMLDivElement = $state()!;
  let connection: ReturnType<typeof connectRatedQueue> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let destroyed = false;

  function stop() {
    clearInterval(timer);
    connection?.cancel();
    connection = undefined;
  }

  function dismiss() {
    stop();
    close();
  }

  function search() {
    stop();
    const started = Date.now();
    elapsed = 0;
    view = waiting;
    content?.focus();
    timer = setInterval(() => (elapsed = Math.floor((Date.now() - started) / 1000)), 1000);
    connection = connectRatedQueue(game.id, {
      state(next) {
        view = next;
        if (next.type !== "waiting" && next.type !== "saving") clearInterval(timer);
        if (next.type === "suspended") {
          dismiss();
          suspended();
        } else if (next.type === "cancelled") dismiss();
        else if (next.type === "room") {
          markRatedMatchInBackground();
          void goto(`/rooms/${encodeURIComponent(next.roomId)}`).catch(() => {
            if (!destroyed) view = { type: "error", reason: "failed" };
          });
        }
      },
    });
  }

  onMount(() => {
    if (again && !login) search();
    window.addEventListener("pagehide", dismiss);
    return () => window.removeEventListener("pagehide", dismiss);
  });

  onDestroy(() => {
    destroyed = true;
    stop();
  });
</script>

<Overlay
  label="レート戦"
  close={dismiss}
  focusTarget={keyboard ? ".rated-sheet [data-initial]" : ".rated-sheet"}
>
  <div class="rated-sheet" tabindex="-1" bind:this={content}>
    <header>
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <h2>レート戦</h2>
        <span>{game.name}・{queue.seats === 4 ? "4人のシングルス" : "2人"}</span>
      </div>
    </header>

    {#if !login && (view.type === "start" || searching)}
      <dl class="facts">
        <div>
          <dt>持ち時間</dt>
          <dd>{clockLabel}</dd>
        </div>
        <div>
          <dt>レート</dt>
          <dd><RatingBadge {rating} /></dd>
        </div>
      </dl>
    {/if}

    <div class:searching>
      <div class="status" aria-live="polite">
        {#if login}
          <p>レート戦は、ログインした人だけが遊べます。</p>
        {:else if view.type === "error"}
          <p>{queueMessages[view.reason]}</p>
        {:else if view.type === "playing"}
          <p>{playingElsewhereMessage}</p>
        {:else if view.type === "room"}
          <p>ルームへ移ります…</p>
        {:else if searching}
          {#if again}<p>相手がそろわなかったので、探し直しています。</p>{/if}
          <div class="seats" aria-hidden="true">
            <AccountAvatar {account} />
            {#each Array.from({ length: queue.seats - 1 }) as _, index (index)}
              <Avatar kind={index < others ? "human" : "empty"} />
            {/each}
          </div>
          {#if view.type === "waiting"}
            <strong>相手を探しています</strong>
            {#if others > 0}<p>ほかに {others} 人が待っています</p>{/if}
            {#if view.paused}<p class="notice">
                メンテナンスのため、いまは対局を始めていません
              </p>{/if}
          {:else}
            <p>前の対局の結果を保存しています。</p>
          {/if}
        {/if}
      </div>
      {#if view.type === "waiting"}
        <p class="elapsed" role="timer">
          <span class="visually-hidden">経った時間</span>
          {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
        </p>
        {#if view.waitingRoom}<p class="hint">
            相手が決まると、待っているルームの席は外れます
          </p>{/if}
        {#if view.cpuFill && !view.paused}<p class="hint">
            {queue.fillAfterMs / 1000}秒たつと CPU と対局します
          </p>{/if}
      {/if}
    </div>
    {#if searching}<p class="hint">この画面を閉じると、探すのをやめます。</p>{/if}
    <SheetActions>
      {#if login}
        <Button variant="primary" size="large" href="/login" data-initial>ログインする</Button>
      {:else if view.type === "playing"}
        <Button variant="primary" size="large" href={playingRoomHref(view.roomId)}>
          対局へ戻る
        </Button>
      {:else if view.type === "start" || retryLabel}
        <Button variant="primary" size="large" onclick={search} data-initial>
          {retryLabel ?? "対戦相手を探す"}
        </Button>
      {/if}
      {#if searching}
        <Button size="large" onclick={dismiss}>やめる</Button>
      {:else if view.type !== "room"}
        <Button variant="ghost" onclick={dismiss}>閉じる</Button>
      {/if}
    </SheetActions>
  </div>
</Overlay>

<style>
  .rated-sheet {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    --sheet-actions-bleed: calc(2 * var(--s4));
  }
  @media (max-width: 1023px) {
    .rated-sheet {
      padding-block: 0;
    }
  }
  .rated-sheet:focus {
    outline: none;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  h2,
  p,
  dl,
  dd {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
  }
  header span,
  dt,
  .hint {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .art {
    flex: 0 0 var(--lobby-dialog-art);
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s2);
  }
  .facts div,
  .searching {
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-bg);
  }
  dd {
    font-weight: var(--fw-strong);
  }
  .searching,
  .searching .status {
    display: grid;
    justify-items: center;
    gap: var(--s2);
    text-align: center;
  }
  .seats {
    display: flex;
    justify-content: center;
    gap: var(--s3);
    --avatar-size: var(--control);
  }
  .notice {
    padding: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
  }
  .visually-hidden {
    position: absolute;
    clip-path: inset(50%);
  }
  .elapsed {
    justify-self: center;
    color: var(--c-accent);
    font-weight: var(--fw-strong);
    font-variant-numeric: tabular-nums;
  }
</style>
