<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import { page } from "$app/state";
  import { MediaQuery } from "svelte/reactivity";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import PerkArt from "#lib/premium/PerkArt.svelte";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import {
    formatPremiumDate,
    nextPremiumDate,
    type PremiumPlan,
  } from "#lib/premium/renewal-date.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let plan = $state<PremiumPlan>("month");
  let confirming = $state(false);
  let busy = $state(false);
  const checkout: SubmitFunction = ({ cancel }) => {
    if (busy) {
      cancel();
      return;
    }
    busy = true;
    return async ({ result, update }) => {
      try {
        if (result.type === "redirect") confirming = false;
        await update({ reset: false });
      } finally {
        busy = false;
      }
    };
  };
  const checkoutErrors = {
    account_suspended: "利用を止めている間は申し込めません。",
    invalid_plan: "月払いか年払いを選んでください。",
    rate_limited: "少し時間をおいてください。",
    stripe_failed: "Stripe とつながりませんでした。時間をおいてもう一度試してください。",
  };
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const ready = $derived(data.perks.filter((perk) => perk.ready));
  const soon = $derived(data.perks.filter((perk) => !perk.ready));
  const legalLinks = $derived(data.legalLinks.filter((link) => link.href !== null));
  const terms = {
    month: {
      price: "480 円",
      every: "毎月",
      year: "1 年続けると 5,760 円の目安です。",
    },
    year: {
      price: "4,800 円",
      every: "毎年",
      year: "月払いより 960 円安くなります。",
    },
  } as const;
  const faq = [
    {
      q: "いつでも解約できますか？",
      a: "設定の「Premium」から、いつでも解約できます。解約しても、払った期間の終わりまで使えます。次の更新日の前に解約すれば、次の請求はありません。",
    },
    {
      q: "返金はありますか？",
      a: "途中で解約しても、残りの日数分の返金はしません。年払いも同じです。",
    },
    {
      q: "月払いと年払いを切り替えられますか？",
      a: "設定の「支払いと解約」から切り替えられます。",
    },
    {
      q: "対局で有利になりますか？",
      a: "なりません。対局中に手を教えるものや、レートが上がりやすくなるものはありません。",
    },
    {
      q: "使える支払い方法は？",
      a: "クレジットカードです。カードの番号は Stripe の画面で入れ、TetraBoard には残りません。",
    },
    {
      q: "退会するとどうなりますか？",
      a: "退会すると、その場で契約も終わります。残りの期間の返金はしません。",
    },
  ];
</script>

<PageMeta
  title="Premium | TetraBoard"
  description="振り返りの道具が増えて、TetraBoard の運営を支えられます。"
/>

<GreenBand compact>
  <div class="hero">
    <PremiumBadge />
    <h1>自分の対局を、もっと深く。</h1>
    <p>振り返りの道具が増えて、TetraBoard の運営を支えられます。</p>
  </div>
</GreenBand>

<main>
  {#if data.returned === "done"}
    <div class="notice done" role="status">
      <strong>Premium になりました</strong>
      <span>
        {#if data.nextRenewal !== null}次の更新日は {formatPremiumDate(
            data.nextRenewal,
          )}です。{/if}特典はもう使えます。
      </span>
    </div>
  {:else if data.returned === "pending"}
    <div class="notice" role="status">
      <span>支払いを確かめています。料金が 2 回かかることはありません。</span>
      <Button size="small" href={page.url.pathname + page.url.search} data-sveltekit-reload>
        もう一度確かめる
      </Button>
    </div>
  {:else if data.returned === "canceled"}
    <div class="notice" role="status">
      <span>申し込みをやめました。料金はかかっていません。</span>
    </div>
  {:else if data.returned === "error"}
    <div class="notice" role="status">
      支払いの確かめに失敗しました。時間をおいて開き直してください。
    </div>
  {/if}

  <div class="columns" class:member={data.premium} class:with-plan={data.premium || data.offered}>
    <section class="perks" aria-label="特典">
      {#if ready.length > 0}
        <h2 id="perks-heading">Premium でできること</h2>
        <ul class="card">
          {#each ready as perk (perk.id)}
            <li>
              <span class="art"><PerkArt art={perk.art} /></span>
              <div>
                <h3>{perk.title}</h3>
                <p>{perk.body}</p>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <p class="fair">
        勝ち負けやレートが有利になる特典はありません。いま無料で遊べるものは、これからも無料です。
      </p>
      {#if soon.length > 0}
        <h2>準備しているもの</h2>
        <ul class="soon">
          {#each soon as perk (perk.id)}
            <li>
              <span><strong>{perk.title}</strong><small>{perk.body}</small></span>
            </li>
          {/each}
        </ul>
        <p class="hint">
          準備しているものは、できた日から追加の料金なしで使えます。時期は決まっていません。
        </p>
      {/if}
    </section>

    {#if data.premium || data.offered}
      <section class="buy" aria-labelledby="buy-heading">
        {#if data.premium}
          <h2 id="buy-heading">あなたの Premium</h2>
          <p class="card">Premium に入っています。</p>
        {:else}
          <h2 id="buy-heading">プランを選ぶ</h2>
          <div class="card plans-card">
            <div class="plans" role="radiogroup" aria-label="支払いの間隔">
              {#each ["month", "year"] as const as id (id)}
                <label class="plan" class:selected={plan === id}>
                  <input type="radio" name="plan" value={id} bind:group={plan} />
                  <span class="every">{id === "month" ? "月払い" : "年払い"}</span>
                  <strong>{terms[id].price}</strong>
                  <span class="per">{id === "month" ? "1 か月ごと" : "1 年ごと"}</span>
                  <span class="deal" class:hidden={id === "month"}>2 か月分おトク</span>
                </label>
              {/each}
            </div>
            {#if data.suspended}
              <p class="hint">利用を止めている間は申し込めません。</p>
            {:else if data.applicant === "member"}
              <Button variant="primary" size="large" onclick={() => (confirming = true)}>
                申し込む内容を確かめる
              </Button>
              <p class="hint">次の画面で、金額と解約の仕方を確かめてから進みます。</p>
            {:else}
              <Button variant="primary" size="large" href="/login?returnTo=%2Fpremium">
                ログインして申し込む
              </Button>
              <p class="hint">
                {data.applicant === "guest"
                  ? "ゲストのままでは申し込めません。ログインすると、いまの記録もそのまま残ります。"
                  : "申し込むには、Google・X・Discord のどれかでログインします。"}
              </p>
            {/if}
          </div>
        {/if}
      </section>
    {/if}
  </div>

  <section class="faq" aria-labelledby="faq-heading">
    <h2 id="faq-heading">よくある質問</h2>
    <div class="card">
      {#each faq as item (item.q)}
        <details>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      {/each}
    </div>
    {@render legal()}
  </section>
</main>

{#snippet legal()}
  {#if legalLinks.length > 0}
    <p class="links">
      {#each legalLinks as link, index (link.label)}
        {#if index > 0}・{/if}<a href={link.href}>{link.label}</a>
      {/each}
    </p>
  {/if}
{/snippet}

{#if confirming}
  <Overlay
    label="申し込む内容の確認"
    focusTarget=".confirm"
    {busy}
    close={() => (confirming = false)}
  >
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
          <dd>Premium（{plan === "month" ? "月払い" : "年払い"}）</dd>
        </div>
        <div>
          <dt>金額</dt>
          <dd>
            <strong>{terms[plan].every} {terms[plan].price}</strong><small>
              {terms[plan].year}
            </small>
          </dd>
        </div>
        <div>
          <dt>期間</dt>
          <dd>期間の決まりはありません。解約するまで{terms[plan].every}自動で更新します。</dd>
        </div>
        <div>
          <dt>支払い</dt>
          <dd>
            今日 1 回目を払います。次は {nextPremiumDate(data.today, plan)}、そのあとも{terms[plan]
              .every}同じ日です。クレジットカードで払います。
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
      {#if form?.code}
        <p class="checkout-error" role="alert">{checkoutErrors[form.code]}</p>
      {/if}
      <input type="hidden" name="plan" value={plan} />
      <SheetActions>
        <Button variant="primary" size="large" type="submit" disabled={busy}>
          カードの入力へ進む（Stripe）
        </Button>
        <Button size="large" disabled={busy} onclick={() => (confirming = false)}>戻る</Button>
      </SheetActions>
    </form>
  </Overlay>
{/if}

<style>
  .hero {
    display: grid;
    gap: var(--s2);
    justify-items: start;
  }
  h1 {
    margin: 0;
    font-size: var(--fs-lobby-greeting);
  }
  .hero p {
    margin: 0;
    font-size: var(--fs-note);
    opacity: 0.9;
  }
  main {
    display: grid;
    gap: var(--s5);
    max-width: var(--app-lobby-width);
    margin-inline: auto;
    padding: var(--s5) var(--s4) var(--s8);
  }
  .columns {
    display: grid;
    gap: var(--s5);
  }
  .member .buy {
    order: -1;
  }
  @media (min-width: 1024px) {
    .columns.with-plan {
      grid-template-columns: minmax(0, 1fr) 360px;
      align-items: start;
    }
    .buy {
      position: sticky;
      top: calc(var(--app-header-desktop) + var(--s4));
      order: 2;
    }
  }
  section {
    display: grid;
    gap: var(--s2);
    align-content: start;
  }
  h2 {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .card {
    margin: 0;
    padding: var(--s4);
    background: var(--c-surface);
    border-radius: var(--r-panel);
    box-shadow: var(--shadow-panel);
  }
  ul {
    list-style: none;
  }
  .perks .card {
    display: grid;
    gap: var(--s4);
  }
  .perks .card li {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: var(--s3);
    align-items: start;
  }
  .art {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    padding: var(--s2);
    border-radius: var(--r-button);
    background: var(--c-row);
  }
  h3 {
    margin: 0 0 2px;
    font-size: var(--fs-body);
  }
  .perks .card p {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .fair {
    margin: 0;
    padding: var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-size: var(--fs-note);
  }
  .perks h2:not(:first-child) {
    margin-top: var(--s3);
  }
  .soon {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--s2);
    margin: 0;
    padding: 0;
  }
  .soon li {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s2) var(--s3);
    border: var(--bw) dashed var(--c-border);
    border-radius: var(--r-panel);
    font-size: var(--fs-note);
  }
  .soon strong,
  .soon small {
    display: block;
  }
  .soon small {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .hint {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .plans-card {
    display: grid;
    gap: var(--s3);
  }
  .plans {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
  .plan {
    display: grid;
    gap: 2px;
    padding: var(--s3);
    border: var(--bw-strong) solid var(--c-border);
    border-radius: var(--r-button);
    cursor: pointer;
  }
  .plan.selected {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
  }
  .plan input {
    position: absolute;
    opacity: 0;
  }
  .plan:has(input:focus-visible) {
    outline: 2px solid var(--focus-color);
    outline-offset: 2px;
  }
  .every,
  .per {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .plan strong {
    font-size: var(--fs-heading);
  }
  .deal {
    color: var(--c-accent-text);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .deal.hidden {
    visibility: hidden;
  }
  .checkout-error {
    margin: 0;
    font-size: var(--fs-note);
  }
  .notice {
    display: grid;
    gap: var(--s1);
    justify-items: start;
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-row);
    font-size: var(--fs-note);
  }
  .notice.done {
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
  }
  .faq .card {
    padding-block: var(--s1);
  }
  details + details {
    border-top: var(--bw) solid var(--c-border);
  }
  summary {
    padding: var(--s3) 0;
    font-weight: var(--fw-ui);
    cursor: pointer;
  }
  details p {
    margin: 0 0 var(--s3);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .links {
    margin: var(--s2) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  a {
    color: var(--c-accent-text);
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
