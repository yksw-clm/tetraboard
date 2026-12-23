<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import Button from "@tetraboard/ui/Button";
  import type { PremiumSummary } from "#lib/server/premium/summary.ts";
  import { premiumPlans } from "./plans";
  import PremiumBadge from "./PremiumBadge.svelte";
  import { formatPremiumDate } from "./renewal-date";

  let {
    summary,
    offered,
    suspended,
    portalError,
    portalAvailable,
  }: {
    summary: PremiumSummary;
    offered: boolean;
    portalAvailable: boolean;
    suspended: boolean;
    portalError?: "stripe_failed" | "rate_limited";
  } = $props();

  let busy = $state(false);
  let submissionError = $state<typeof portalError>();
  let submitted = $state(false);
  const failure = $derived(submitted ? submissionError : portalError);
  const submit: SubmitFunction = ({ cancel }) => {
    if (busy) {
      cancel();
      return;
    }
    busy = true;
    submitted = true;
    submissionError = undefined;
    return async ({ result, update }) => {
      try {
        if (result.type === "failure") {
          submissionError = result.status === 429 ? "rate_limited" : "stripe_failed";
        } else {
          await update();
        }
      } finally {
        busy = false;
      }
    };
  };
</script>

<div class="card" class:alert={summary.kind === "past_due" || summary.kind === "unpaid"}>
  <div class="head">
    <PremiumBadge muted={summary.kind === "ended"} />
    {#if summary.kind !== "ended"}<span class="plan">{premiumPlans[summary.plan].label}</span>{/if}
  </div>
  {#if suspended}
    <p class="note">
      アカウントが止められている間も、契約はそのままです。解約と支払いの確かめはここからできます。
    </p>
  {/if}
  {#if summary.kind === "past_due"}
    <p class="warn">
      支払いができていません。{formatPremiumDate(summary.fixBy)} までにカードを確かめないと、特典が止まります。
    </p>
  {:else if summary.kind === "unpaid"}
    <p class="warn">支払いができていないため、特典が止まっています。</p>
  {/if}
  {#if summary.kind === "active"}
    <dl>
      <div>
        <dt>次の更新日</dt>
        <dd>{formatPremiumDate(summary.renewsAt)}</dd>
      </div>
      {#if summary.scheduledPlan === null && !summary.trialing}
        <div>
          <dt>次の金額</dt>
          <dd>{premiumPlans[summary.plan].price}</dd>
        </div>
      {/if}
    </dl>
    {#if summary.scheduledPlan === "unknown"}
      <p>切り替えの予約があります。金額は「支払いと解約」で確かめられます。</p>
    {:else if summary.scheduledPlan !== null}
      <p>次の更新で{premiumPlans[summary.scheduledPlan].label}に変わります。</p>
    {/if}
  {:else if summary.kind === "canceling"}
    <dl>
      <div>
        <dt>終わる日</dt>
        <dd>{formatPremiumDate(summary.endsAt)}</dd>
      </div>
    </dl>
    <p>次の請求はかかりません（解約の予約があります）。</p>
  {:else if summary.kind === "ended"}
    <dl>
      <div>
        <dt>終わった日</dt>
        <dd>{formatPremiumDate(summary.endedAt)}</dd>
      </div>
    </dl>
  {/if}
  {#if failure}
    <p class="warn" role="alert">
      {failure === "rate_limited"
        ? "少し時間をおいてください。"
        : "Stripe とつながりませんでした。時間をおいてもう一度試してください。"}
    </p>
  {/if}
  {#if portalAvailable}
    <form
      class="actions"
      method="POST"
      action="/settings/account?/portal"
      use:enhance={submit}
      aria-busy={busy}
    >
      {#if summary.kind === "past_due" || summary.kind === "unpaid"}
        <Button variant="primary" type="submit" disabled={busy}>カードを確かめる</Button>
      {:else if summary.kind === "canceling"}
        <Button variant="primary" type="submit" disabled={busy}>続ける</Button>
      {/if}
      {#if summary.kind === "ended" && offered && !busy}
        <Button variant="primary" href="/premium">もう一度申し込む</Button>
      {/if}
      {#if summary.kind !== "unpaid" || summary.pastDue}
        <Button type="submit" disabled={busy}>
          {summary.kind === "ended" ? "領収書を見る" : "支払いと解約"}
        </Button>
      {/if}
    </form>
    {#if summary.kind === "canceling"}
      <p class="small">
        続けるときは、開いた Stripe
        の画面で「プランを再度有効にする」を押し、次の画面でもう一度「プランを再度有効にする」を押します。
      </p>
    {/if}
  {:else}
    <p>いまは Stripe の画面を開けません。時間をおいてもう一度開いてください。</p>
  {/if}
  <p class="small">カードの変更、領収書、解約は Stripe の画面で行います。</p>
</div>

<style>
  .card {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  .alert {
    box-shadow:
      inset 0 0 0 var(--bw-strong) var(--c-danger-border),
      var(--shadow-panel);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .plan {
    font-weight: var(--fw-ui);
  }
  dl {
    display: grid;
    gap: var(--s2);
    margin: 0;
    font-size: var(--fs-note);
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: var(--s3);
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    margin: 0;
    text-align: end;
    font-weight: var(--fw-ui);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .actions > :global(*) {
    flex: 1;
  }
  p {
    margin: 0;
    font-size: var(--fs-note);
  }
  .warn {
    color: var(--c-danger);
    font-weight: var(--fw-ui);
  }
  .note {
    padding: var(--s2) var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-row);
    color: var(--c-muted);
  }
  .small {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
</style>
