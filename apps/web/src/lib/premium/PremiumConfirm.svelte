<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import { premiumPlans, type PremiumPlan } from "./plans";
  import { nextPremiumDate } from "./renewal-date";

  let {
    plan,
    openedAt,
    code,
    paymentIssue,
    close,
    legal,
  }: {
    plan: PremiumPlan;
    openedAt: number;
    code?: keyof typeof checkoutErrors;
    paymentIssue: boolean;
    close: () => void;
    legal: Snippet;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  let busy = $state(false);
  let portalError = $state<"rate_limited" | "stripe_failed">();
  const checkout: SubmitFunction = ({ cancel }) => {
    if (busy) {
      cancel();
      return;
    }
    busy = true;
    portalError = undefined;
    return async ({ result, update }) => {
      try {
        if (result.type === "failure") {
          const failureCode = result.data?.portalError;
          if (failureCode === "rate_limited" || failureCode === "stripe_failed") {
            portalError = failureCode;
            return;
          }
        }
        if (result.type === "redirect") close();
        await update({ reset: false });
      } finally {
        busy = false;
      }
    };
  };
  const checkoutErrors = {
    payment_issue:
      "前の契約の支払いが済んでいません。カードを確かめるか、解約してから申し込んでください。",
    unavailable: "いまは申し込めません。時間をおいてもう一度試してください。",
    account_suspended: "利用を止めている間は申し込めません。",
    invalid_plan: "月払いか年払いを選んでください。",
    rate_limited: "少し時間をおいてください。",
    stripe_failed: "Stripe とつながりませんでした。時間をおいてもう一度試してください。",
  };
</script>

<Overlay label="申し込む内容の確認" focusTarget=".confirm" {busy} {close}>
  <form
    class="confirm"
    tabindex="-1"
    method="POST"
    action="?/checkout"
    use:enhance={checkout}
    aria-busy={busy}
  >
    <h2>申し込む内容の確認</h2>
    <dl>
      <div>
        <dt>プラン</dt>
        <dd>Premium（{premiumPlans[plan].label}）</dd>
      </div>
      <div>
        <dt>金額</dt>
        <dd>
          <strong>{premiumPlans[plan].every} {premiumPlans[plan].price}</strong><small>
            {premiumPlans[plan].comparison}
          </small>
        </dd>
      </div>
      <div>
        <dt>期間</dt>
        <dd>期間の決まりはありません。解約するまで{premiumPlans[plan].every}自動で更新します。</dd>
      </div>
      <div>
        <dt>支払い</dt>
        <dd>
          今日 1 回目を払います。次は {nextPremiumDate(openedAt, plan)}、そのあとも{premiumPlans[
            plan
          ].every}同じ日です。クレジットカードで払います。
        </dd>
      </div>
      <div>
        <dt>使い始め</dt>
        <dd>支払いが済んだらすぐ</dd>
      </div>
      <div>
        <dt>解約</dt>
        <dd>
          設定の「Premium」からいつでもできます。払った期間の終わりまで使えて、次の請求はありません。
        </dd>
      </div>
      <div>
        <dt>返金</dt>
        <dd>途中で解約しても、残りの日数分は返金しません。</dd>
      </div>
    </dl>
    <p class="hint">18 歳未満の人は、保護者の人と相談してから申し込んでください。</p>
    {@render legal()}
    {#if code}
      <p class="checkout-error" role="alert">{checkoutErrors[code]}</p>
    {/if}
    {#if portalError}
      <p class="checkout-error" role="alert">{checkoutErrors[portalError]}</p>
    {/if}
    <input type="hidden" name="plan" value={plan} />
    <SheetActions>
      {#if paymentIssue}
        <Button
          variant="primary"
          size="large"
          type="submit"
          formaction="/settings/account?/portal"
          disabled={busy}
        >
          支払いと解約（Stripe）
        </Button>
        <Button size="large" href="/settings/account">設定で契約を見る</Button>
      {:else}
        <Button variant="primary" size="large" type="submit" disabled={busy}>
          カードの入力へ進む（Stripe）
        </Button>
      {/if}
      <Button size="large" disabled={busy} onclick={close}>戻る</Button>
    </SheetActions>
  </form>
</Overlay>

<style>
  h2 {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .hint {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .checkout-error {
    margin: 0;
    font-size: var(--fs-note);
  }
  .confirm:focus {
    outline: none;
  }
  .confirm {
    display: grid;
    gap: var(--s3);
  }
  .confirm dl {
    display: grid;
    margin: 0;
    font-size: var(--fs-note);
  }
  .confirm dl div {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    gap: var(--s3);
    padding: var(--s2) 0;
    border-top: var(--bw) solid var(--c-border);
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    margin: 0;
  }
  dd strong {
    font-size: var(--fs-body);
  }
  dd small {
    display: block;
    color: var(--c-muted);
  }
</style>
