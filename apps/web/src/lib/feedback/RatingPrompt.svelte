<script lang="ts">
  import { isAccountChanged, SHOWN_ACCOUNT_HEADER, useShownAccount } from "#lib/shown-account.ts";
  import Button from "@tetraboard/ui/Button";
  import { onDestroy } from "svelte";
  import { post } from "#lib/room/request.ts";
  import {
    FEEDBACK_BODY_MAX,
    feedbackBodyLength,
    parseFeedbackBody,
    type MatchKind,
  } from "./kinds";

  const shownAccount = useShownAccount();
  let {
    gameId,
    matchKind,
    withCpu,
    close,
  }: {
    gameId: string;
    matchKind: MatchKind;
    withCpu: boolean;
    close: () => void;
  } = $props();

  const labels = ["", "いまいち", "もう少し", "ふつう", "よい", "とてもよい"];
  const controller = new AbortController();
  const { signal } = controller;
  let rating = $state(0);
  let id = $state("");
  let body = $state("");
  let sending = $state(false);
  let thanks = $state(false);
  let error = $state("");
  const length = $derived(feedbackBodyLength(body));
  const comment = $derived(parseFeedbackBody(body));

  onDestroy(() => controller.abort());
  $effect(() => {
    if (!thanks) return;
    const timer = setTimeout(close, 3000);
    return () => clearTimeout(timer);
  });

  function failure(status?: number) {
    error =
      status === 429
        ? "送る回数が上限に達しました。時間をおいてください。"
        : "送れませんでした。もう一度押してください。";
  }

  async function sendRating(n: number) {
    const payload = {
      kind: "rating",
      rating: n,
      gameId,
      matchKind,
      withCpu,
      page: location.pathname,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
    const headers = shownAccount.headers();
    let response = await post("/api/feedback", payload, signal, headers);
    if (response.status === 401 && !signal.aborted && headers[SHOWN_ACCOUNT_HEADER] === undefined) {
      const guest = await post("/api/session/guest", undefined, signal);
      if (!guest.ok) return failure(guest.status);
      response = await post("/api/feedback", payload, signal, headers);
    }
    if (await isAccountChanged(response)) {
      error = await shownAccount.changed();
      return;
    }
    if (response.status !== 201) return failure(response.status);
    const result = (await response.json()) as { id?: unknown };
    if (typeof result.id !== "string" || !result.id) return failure();
    id = result.id;
  }

  async function send(n?: number) {
    if (sending || thanks) return;
    sending = true;
    error = "";
    try {
      if (n) {
        rating = n;
        await sendRating(n);
      } else if (id && comment) {
        const response = await fetch(`/api/feedback/${encodeURIComponent(id)}`, {
          method: "PATCH",
          signal,
          headers: { "Content-Type": "application/json", ...shownAccount.headers() },
          body: JSON.stringify({ body: comment }),
        });
        if (await isAccountChanged(response)) {
          error = await shownAccount.changed();
          return;
        }
        if (!response.ok) return failure(response.status);
        thanks = true;
      }
    } catch {
      failure();
    } finally {
      sending = false;
    }
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape" && !event.isComposing) close();
  }}
/>

<div class="prompt" role="region" aria-label="遊び心地の評価">
  <button class="close" type="button" aria-label="閉じる" onclick={close}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  </button>
  {#if thanks}
    <p class="title" role="status">ありがとうございます！</p>
    <p>いただいた声は、運営がすべて読んでいます。</p>
  {:else if id}
    <p class="sent" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l4 4L19 6" /></svg>
      星 {rating}（{labels[rating]}）を送りました
    </p>
    <textarea
      aria-label="ひとこと（任意）"
      aria-describedby="rating-count rating-note"
      rows="2"
      placeholder="よければ、ひとこと（任意）"
      readonly={sending}
      bind:value={body}></textarea>
    <p id="rating-count" class:invalid={length > FEEDBACK_BODY_MAX}>
      {length} / {FEEDBACK_BODY_MAX}
    </p>
    <p id="rating-note">
      星とひとことは、ブラウザの種類、画面の大きさ、このページの場所と一緒に送ります。
    </p>
    <div class="actions">
      <Button size="small" onclick={close}>閉じる</Button>
      <Button size="small" variant="primary" disabled={sending || !comment} onclick={() => send()}>
        ひとことを送る
      </Button>
    </div>
  {:else}
    <p class="title">TetraBoard の遊び心地はどうですか？</p>
    <div class="stars" role="radiogroup" aria-label="星の数">
      {#each [1, 2, 3, 4, 5] as n (n)}
        <button
          type="button"
          role="radio"
          aria-checked={rating === n}
          aria-label={`星 ${n}`}
          class:active={rating >= n}
          disabled={sending}
          onclick={() => send(n)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 15 8.4 22 9.4 17 14.3 18.2 21.3 12 18 5.8 21.3 7 14.3 2 9.4 9 8.4Z" />
          </svg>
        </button>
      {/each}
    </div>
    <p>押すとそのまま送ります。1 回だけおたずねしています。</p>
  {/if}
  {#if error}<p role="alert" class="invalid">{error}</p>{/if}
</div>

<style>
  .prompt {
    --offset: calc(var(--room-status-mobile, 52px) + var(--s2));
    position: fixed;
    z-index: 4;
    inset-inline: 0;
    bottom: var(--offset);
    margin-inline: auto;
    width: min(400px, calc(100% - var(--s4)));
    max-height: calc(100dvh - var(--offset) - var(--top-height));
    overflow: auto;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: var(--s2);
    padding: var(--s3) var(--s4);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-overlay);
    background: var(--c-surface);
  }
  @media (min-width: 1024px) {
    .prompt {
      inset-inline-end: var(--side-width);
      --offset: calc(48px + 2 * var(--s3));
    }
  }
  p {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .title,
  .sent {
    font-weight: var(--fw-strong);
    text-align: center;
    padding-inline: var(--s4);
  }
  .title {
    font-size: var(--fs-body);
    color: var(--c-text);
  }
  .sent {
    display: flex;
    align-items: center;
    gap: var(--s1);
    font-size: var(--fs-label);
    color: var(--c-accent-text);
  }
  button {
    display: grid;
    place-items: center;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
  }
  .close {
    position: absolute;
    top: 0;
    right: 0;
    width: var(--control);
    height: var(--control);
    color: var(--c-muted);
  }
  svg {
    width: 18px;
    height: 18px;
    stroke: currentColor;
    fill: none;
    stroke-width: var(--bw-strong);
    stroke-linecap: round;
  }
  .stars {
    display: flex;
  }
  .stars button {
    width: 48px;
    height: 44px;
    color: var(--c-empty);
  }
  .stars button.active {
    color: var(--c-crown);
  }
  .stars svg {
    width: 32px;
    height: 32px;
    stroke: none;
    fill: currentColor;
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    resize: none;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
  }
  #rating-count,
  .actions {
    justify-self: end;
  }
  .actions {
    display: flex;
    gap: var(--s2);
  }
  .invalid {
    color: var(--c-danger);
  }
</style>
