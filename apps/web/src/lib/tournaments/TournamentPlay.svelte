<script lang="ts">
  import { goto, replaceState } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, untrack } from "svelte";
  import { ENTRY_CLOSES_AT, TOURNAMENT_DEPARTURE_INTERVAL_MS } from "@tetraboard/tournament";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import type { Account } from "#lib/auth.ts";
  import { markRatedMatchInBackground } from "#lib/rated/attention.ts";
  import { playingElsewhereMessage, playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import AccountAvatar from "#lib/shell/AccountAvatar.svelte";
  import { useSuspensionNotice } from "#lib/suspension/context.ts";
  import { timeLabel } from "./display";
  import { connectTournamentQueue } from "./queue-connection";
  import type { QueueState, Waiting } from "./queue-state";

  let {
    number,
    account,
    entryClosesAt,
    suspended,
  }: {
    number: number;
    account: Account;
    entryClosesAt: number;
    suspended: boolean;
  } = $props();

  const notice = useSuspensionNotice();
  let status = $state<QueueState | { type: "idle" | "joining" }>({ type: "idle" });
  let lastWaiting = $state<Waiting>();
  let now = $state(Date.now());
  let queue: ReturnType<typeof connectTournamentQueue> | undefined;

  const waiting = $derived(
    status.type === "waiting"
      ? status
      : status.type === "reconnecting"
        ? status.waiting
        : undefined,
  );
  const active = $derived(
    status.type === "waiting" || status.type === "reconnecting" || status.type === "joining",
  );
  const serverNow = $derived(now + (waiting?.clockOffset ?? 0));
  const lastAt = $derived(
    lastWaiting?.lastDepartureAt ??
      (ENTRY_CLOSES_AT === "last_departure"
        ? entryClosesAt
        : entryClosesAt - TOURNAMENT_DEPARTURE_INTERVAL_MS),
  );
  const closed = $derived(
    status.type === "closed" || (!active && status.type !== "room" && now >= entryClosesAt),
  );
  const finalDeparture = $derived(waiting !== undefined && lastAt - serverNow <= 600_000);
  const departure = $derived(finalDeparture ? lastAt : waiting?.nextDepartureAt);
  const remaining = $derived(
    departure == null ? null : Math.max(0, Math.ceil((departure - serverNow) / 1000)),
  );
  const countdown = $derived(
    remaining === null
      ? "—"
      : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`,
  );

  function stop() {
    queue?.cancel();
    queue = undefined;
    lastWaiting = undefined;
    status = { type: "idle" };
  }

  function start() {
    if (active || closed || suspended || status.type === "suspended") return;
    status = { type: "joining" };
    lastWaiting = undefined;
    queue = connectTournamentQueue(number, {
      state(next) {
        now = Date.now();
        if (next.type === "waiting") lastWaiting = next;
        status = next;
        if (next.type === "suspended") notice?.rejected("大会に参加できません");
        if (next.type === "room") {
          markRatedMatchInBackground();
          void goto(playingRoomHref(next.roomId)).catch(() => {
            status = { type: "failed" };
          });
        }
      },
    });
  }

  $effect(() => {
    const currentUrl = page.shallow?.url ?? page.url;
    if (currentUrl.searchParams.get("play") !== "1") return;
    untrack(start);
    const url = new URL(currentUrl.href);
    url.searchParams.delete("play");
    void replaceState(
      url,
      untrack(() => page.state),
    );
  });

  onMount(() => {
    const ticker = setInterval(() => (now = Date.now()), 1000);
    window.addEventListener("pagehide", stop);
    return () => {
      clearInterval(ticker);
      window.removeEventListener("pagehide", stop);
      queue?.cancel();
    };
  });
</script>

{#snippet seats(people: number, matched = false)}
  <div class="seats" aria-hidden="true">
    <AccountAvatar {account} />
    {#each [1, 2, 3] as seat (seat)}
      <Avatar kind={seat < people ? "human" : matched ? "cpu" : "empty"} />
    {/each}
  </div>
{/snippet}

<div class="actions">
  {#if closed}
    <div class="card" aria-live="polite">
      <strong>このあとは対局を始めません</strong>
      <p>最後の開始は {timeLabel(lastAt)} でした。指している対局が終わると、結果が決まります。</p>
    </div>
  {:else if suspended || status.type === "suspended"}
    <p>利用を止めている間は、大会に参加できません。</p>
  {:else if status.type === "idle" || status.type === "cancelled"}
    <Button variant="band-primary" size="large" onclick={start}>対局する</Button>
    <p>5分ごとに始まります。4人そろえば、すぐ始まります。</p>
  {:else}
    <div class="card" aria-live="polite">
      {#if status.type === "room"}
        {@render seats(lastWaiting?.people ?? 4, true)}
        <strong class="large">組めました</strong>
        <p>ルームへ移ります…</p>
      {:else if status.type === "playing"}
        <strong>{playingElsewhereMessage}</strong>
        <p>その対局が終わるか、抜けると並べます。</p>
        <Button variant="band-primary" size="large" href={playingRoomHref(status.roomId)}>
          対局へ戻る
        </Button>
      {:else if status.type === "failed" || status.type === "rate_limited"}
        <strong>
          {status.type === "failed" ? "つながりませんでした。" : "少し待ってから並んでください。"}
        </strong>
        <Button variant="band-primary" size="large" onclick={start}>もう一度並ぶ</Button>
      {:else if active}
        {@render seats(waiting?.people ?? 1)}
        {#if waiting}
          <div class="timer" role="timer">
            <span>{finalDeparture ? "最後の開始まで" : "次の開始まで"}</span>
            <strong class="large">{countdown}</strong>
            <span>· いま {waiting.people}人</span>
          </div>
        {/if}
        {#if status.type === "reconnecting"}
          <p class="warning">つなぎ直しています…{waiting ? " 待つ順番はそのままです。" : ""}</p>
        {:else if waiting?.paused}
          <p class="warning">メンテナンスのため、いまは対局を始めていません</p>
        {:else if waiting}
          <p>
            {#if finalDeparture}{timeLabel(lastAt)} が最後の開始です。{/if}
            {#if waiting.people === 1 && waiting.nextDepartureAt !== null}
              ほかの人が来なければ、{timeLabel(waiting.nextDepartureAt)} に CPU {4 -
                waiting.people}人と始まります。4人そろえば、すぐ始まります。
            {:else}
              足りない席には、近い強さの CPU が入ります。{finalDeparture
                ? ""
                : "4人そろえば、すぐ始まります。"}
            {/if}
          </p>
        {:else}
          <p>つないでいます…</p>
        {/if}
        {#if waiting?.waitingRoom}<p>組めると、待っているルームの席は外れます</p>{/if}
        <p>このページを離れると、待つのをやめます。</p>
        <Button variant="band" onclick={stop}>やめる</Button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .actions,
  .card {
    display: grid;
    min-width: 0;
    gap: var(--s2);
  }
  .card {
    justify-items: center;
    padding: var(--s3);
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-panel);
    background: var(--c-lobby-panel);
    text-align: center;
  }
  .card :global(.button) {
    justify-self: stretch;
  }
  p {
    margin: 0;
    color: color-mix(in srgb, var(--c-surface) 82%, transparent);
    font-size: var(--fs-note);
    text-wrap: pretty;
  }
  .seats,
  .timer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
  }
  .seats {
    gap: var(--s3);
    --avatar-size: var(--control);
    --app-avatar-icon: var(--control);
  }
  .timer {
    gap: var(--s2);
    font-size: var(--fs-label);
  }
  .large {
    font-size: var(--fs-lobby-title);
    font-variant-numeric: tabular-nums;
  }
  .warning {
    padding: var(--s1) var(--s2);
    border-radius: var(--r-chip);
    color: var(--c-text);
    background: var(--c-note-bg);
  }
</style>
