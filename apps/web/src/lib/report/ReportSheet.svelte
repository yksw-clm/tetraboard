<script lang="ts">
  import { onMount, tick } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import FitText from "@tetraboard/ui/FitText";
  import {
    parseReportNote,
    REPORT_NOTE_MAX,
    reportNoteLength,
    reportReasonLabels,
    reportReasons,
    type ReportReason,
  } from "./reasons";
  import type { ReportTarget } from "./targets";

  let {
    roomId,
    targets,
    initial,
    close,
  }: {
    roomId: string;
    targets: Exclude<ReportTarget, { kind: "chat_message" }>[];
    initial?: ReportTarget;
    close: () => void;
  } = $props();

  let bottom = $state(false);
  onMount(() => {
    const media = matchMedia("(max-width: 1023px)");
    const update = () => (bottom = media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  });

  let selected = $state<ReportTarget>();
  let reason = $state<ReportReason>();
  let note = $state("");
  let sending = $state(false);
  let accepted = $state(false);
  let error = $state("");
  let heading: HTMLHeadingElement | undefined;
  const subject = $derived(selected ?? initial);
  const length = $derived(reportNoteLength(note));
  const parsedNote = $derived(parseReportNote(note));
  const title = $derived(
    accepted
      ? "通報を受け付けました"
      : subject
        ? subject.kind === "room_name"
          ? "ルーム名を通報"
          : subject.kind === "chat_message"
            ? "発言を通報"
            : "プレイヤーを通報"
        : "通報する",
  );
  const sendError = "送れませんでした。もう一度お試しください。";

  async function choose(target?: ReportTarget) {
    selected = target;
    reason = undefined;
    note = "";
    error = "";
    await tick();
    heading?.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!subject || !reason || sending || length > REPORT_NOTE_MAX || parsedNote === undefined)
      return;
    sending = true;
    error = "";
    const target =
      subject.kind === "account"
        ? { kind: subject.kind, roomId, accountId: subject.accountId }
        : subject.kind === "chat_message"
          ? { kind: subject.kind, roomId, messageId: subject.messageId }
          : { kind: subject.kind, roomId };
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, reason, note: parsedNote ?? undefined }),
      });
      switch (response.status) {
        case 200:
        case 201:
          accepted = true;
          await tick();
          heading?.focus();
          break;
        case 429:
          error = "通報の回数が上限に達しました。時間をおいてください。";
          break;
        case 404:
          error = "対象が見つかりませんでした。";
          break;
        default:
          error = sendError;
      }
    } catch {
      error = sendError;
    } finally {
      sending = false;
    }
  }
</script>

<Dialog label={title} {close} placement={bottom ? "bottom" : "center"} focusTarget="h2">
  <div class="content" class:accepted>
    {#if accepted}
      <span class="check" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>
      </span>
    {/if}
    <h2 bind:this={heading} tabindex="-1">{title}</h2>
    {#if accepted}
      <p class="detail">
        <span>運営が内容を確かめます。</span><span>結果のお知らせはしていません。</span>
      </p>
      <Button variant="primary" onclick={close}>閉じる</Button>
    {:else if subject}
      <form onsubmit={submit}>
        <div class="subject" class:message={subject.kind === "chat_message"}>
          <strong><FitText text={subject.label} /></strong>
          {#if subject.kind === "account"}<span>席{subject.seat + 1}</span>{/if}
          {#if subject.kind === "chat_message"}<p>{subject.body}</p>{/if}
        </div>
        <fieldset>
          <legend>理由</legend>
          <div class="reasons">
            {#each reportReasons[subject.kind] as value (value)}
              <label>
                <input type="radio" name="reason" {value} bind:group={reason} />
                <span>{reportReasonLabels[value]}</span>
              </label>
            {/each}
          </div>
        </fieldset>
        <label class="note">
          詳しく（任意）
          <textarea bind:value={note} rows="2" placeholder="運営だけが読みます"></textarea>
          <span class="count" class:invalid={length > REPORT_NOTE_MAX}>
            {length} / {REPORT_NOTE_MAX}
          </span>
        </label>
        <p class="detail">通報したことは相手に知らされません。</p>
        {#if error}<p class="invalid" role="alert">{error}</p>{/if}
        <div class="actions">
          <Button disabled={sending} onclick={initial ? close : () => choose()}>
            {initial ? "閉じる" : "戻る"}
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={!reason || sending || length > REPORT_NOTE_MAX || parsedNote === undefined}
          >
            通報する
          </Button>
        </div>
      </form>
    {:else}
      <p class="detail">何を通報しますか。</p>
      <div class="targets">
        {#each targets as target (target.kind === "room_name" ? target.kind : `account:${target.accountId}`)}
          <button class="target" type="button" onclick={() => choose(target)}>
            <span class="target-name">
              <small>
                {target.kind === "room_name" ? "ルーム名" : `席${target.seat + 1}のプレイヤー`}
              </small>
              <strong><FitText text={target.label} /></strong>
            </span>
            <span class="chevron" aria-hidden="true">›</span>
          </button>
        {/each}
      </div>
      <Button onclick={close}>閉じる</Button>
    {/if}
  </div>
</Dialog>

<style>
  .detail span {
    display: inline-block;
  }
  .content,
  form {
    display: grid;
    gap: var(--s3);
  }
  .content {
    font-size: var(--fs-body);
  }
  .accepted {
    text-align: center;
  }
  h2,
  p {
    margin: 0;
  }
  h2 {
    font-size: var(--fs-heading);
    outline: none;
  }
  .detail,
  .count,
  small,
  .subject span,
  .chevron {
    color: var(--c-muted);
  }
  .detail {
    font-size: var(--fs-note);
  }
  .targets {
    display: grid;
    gap: var(--s2);
  }
  .target,
  .subject {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-button);
    overflow-wrap: anywhere;
  }
  .target {
    text-align: start;
    border: var(--bw) solid var(--c-border);
    background: var(--c-surface);
    cursor: pointer;
  }
  .target:hover,
  .subject {
    background: var(--c-row);
  }
  .subject.message {
    display: grid;
    min-width: 0;
  }
  .target-name {
    display: grid;
    min-width: 0;
  }
  strong {
    min-width: 0;
  }
  small,
  .subject > span {
    font-size: var(--fs-small);
  }
  .subject > span {
    white-space: nowrap;
  }
  .chevron {
    font-size: var(--fs-heading);
  }
  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend,
  .note {
    font-size: var(--fs-label);
    font-weight: var(--fw-ui);
  }
  legend {
    padding: 0;
    margin-bottom: var(--s2);
  }
  .reasons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .reasons label {
    position: relative;
  }
  .reasons input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .reasons span {
    display: flex;
    align-items: center;
    min-height: var(--control-sm);
    padding: var(--s1) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-pill);
    font-size: var(--fs-label);
  }
  .reasons input:checked + span {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .reasons input:focus-visible + span {
    outline: var(--bw-strong) solid var(--c-accent);
    outline-offset: var(--bw);
  }
  .note {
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
    font-size: var(--fs-body);
  }
  .count {
    text-align: end;
    font-size: var(--fs-small);
  }
  .invalid {
    color: var(--c-danger);
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 2fr;
    gap: var(--s2);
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
