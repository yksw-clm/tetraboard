<script lang="ts">
  import { isAccountChanged, SHOWN_ACCOUNT_HEADER, useShownAccount } from "#lib/shown-account.ts";
  import { createGuestSession } from "#lib/guest-session.ts";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import Button from "@tetraboard/ui/Button";
  import Segmented from "@tetraboard/ui/Segmented";
  import { tick, untrack } from "svelte";
  import {
    FEEDBACK_BODY_MAX,
    feedbackBodyLength,
    feedbackKinds,
    parseFeedbackBody,
    suspensionFeedback,
    type FeedbackKind,
  } from "#lib/feedback/kinds.ts";
  import { post } from "#lib/room/request.ts";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import { feedbackMeta } from "#lib/shell/page-meta.ts";
  import type { PageProps } from "./$types";

  const shownAccount = useShownAccount();
  let { data }: PageProps = $props();
  let kind = $state<FeedbackKind | undefined>(
    untrack(() => (data.suspensionRequested ? "suspension" : "bug")),
  );
  const kinds = $derived(data.suspension ? [...feedbackKinds, suspensionFeedback] : feedbackKinds);
  $effect(() => {
    if (data.suspensionRequested) kind = "suspension";
    else if (!data.suspension && untrack(() => kind) === "suspension") kind = "bug";
  });
  let body = $state("");
  let previousPage: string | null = null;
  let sending = $state(false);
  let accepted = $state(false);
  let error = $state("");
  let acceptedHeading = $state<HTMLHeadingElement>();
  let textarea = $state<HTMLTextAreaElement>();
  const length = $derived(feedbackBodyLength(body));
  const placeholder = $derived(kinds.find(({ value }) => value === kind)?.placeholder);

  afterNavigate(({ from, to }) => {
    if (from && from.url.pathname === to?.url.pathname) return;
    previousPage = from && from.url.origin === to?.url.origin ? from.url.pathname : null;
  });

  function sendError(status?: number) {
    return status === 429
      ? "送る回数が上限に達しました。時間をおいてください。"
      : "送れませんでした。もう一度お試しください。";
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const normalized = parseFeedbackBody(body);
    if (sending || !kind) return;
    if (!normalized) {
      error = sendError();
      return;
    }

    const payload = {
      kind,
      body: normalized,
      page: previousPage,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
    sending = true;
    error = "";
    try {
      let headers = shownAccount.headers();
      if (data.account.state === "none") {
        const guest = await createGuestSession();
        if (!guest.ok) {
          error = sendError(guest.status);
          return;
        }
        if (guest.status !== 201) {
          error = await shownAccount.changed();
          return;
        }
        await invalidateAll();
        headers = shownAccount.headers();
        if (headers[SHOWN_ACCOUNT_HEADER] !== undefined) {
          const created = (await guest.json()) as { account: { id: string } };
          if (headers[SHOWN_ACCOUNT_HEADER] !== created.account.id) {
            error = await shownAccount.changed();
            return;
          }
        }
      }
      const response = await post("/api/feedback", payload, undefined, headers);
      if (response.status !== 201) {
        error = (await isAccountChanged(response))
          ? await shownAccount.changed()
          : sendError(response.status);
        return;
      }
      accepted = true;
      await tick();
      acceptedHeading?.focus();
    } catch {
      error = sendError();
    } finally {
      sending = false;
    }
  }

  async function reset() {
    body = "";
    kind = "bug";
    accepted = false;
    await tick();
    textarea?.focus();
  }
</script>

<PageMeta {...feedbackMeta} />

<main>
  <h1>不具合・ご意見</h1>
  <p class="intro">{feedbackMeta.description}</p>
  {#if accepted}
    <div class="card accepted">
      <span class="check" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>
      </span>
      <h2 bind:this={acceptedHeading} tabindex="-1">受け付けました</h2>
      <p>ありがとうございます。いただいた内容は運営が確かめます。</p>
      <Button variant="primary" size="large" onclick={reset}>もう 1 件送る</Button>
      <Button href="/" size="large">ロビーへ</Button>
    </div>
  {:else}
    <form class="card" onsubmit={submit}>
      <fieldset disabled={sending}>
        <legend>種類</legend>
        <Segmented name="kind" options={kinds} bind:value={kind} />
      </fieldset>
      <div class="body">
        <label for="feedback-body">内容</label>
        <textarea
          id="feedback-body"
          bind:this={textarea}
          bind:value={body}
          rows="7"
          {placeholder}
          readonly={sending}
          aria-describedby="feedback-count feedback-note"></textarea>
        <p id="feedback-count" class="count" class:invalid={length > FEEDBACK_BODY_MAX}>
          {length} / {FEEDBACK_BODY_MAX}
        </p>
      </div>
      <p id="feedback-note">
        ブラウザの種類、画面の大きさ、直前に開いていたページを一緒に送ります。名前や連絡先などの個人情報は書かないでください。
      </p>
      {#if error}<p class="invalid" role="alert">{error}</p>{/if}
      <Button
        type="submit"
        variant="primary"
        size="large"
        disabled={length === 0 || length > FEEDBACK_BODY_MAX || sending}
      >
        送る
      </Button>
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
  h2,
  p {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
  }
  p,
  legend,
  label {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .intro {
    margin-bottom: var(--s4);
  }
  .card {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--s2);
  }
  .body {
    display: grid;
    gap: var(--s1);
  }
  textarea {
    width: 100%;
    padding: var(--s2);
    resize: vertical;
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
  }
  .count {
    text-align: end;
    font-size: var(--fs-small);
  }
  .invalid {
    color: var(--c-danger);
  }
  .accepted {
    text-align: center;
  }
  .check {
    display: grid;
    place-items: center;
    place-self: center;
    width: var(--control-lg);
    height: var(--control-lg);
    border-radius: var(--r-pill);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .check svg {
    width: var(--s6);
    height: var(--s6);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
