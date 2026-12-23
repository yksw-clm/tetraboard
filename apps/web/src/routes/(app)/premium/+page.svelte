<script lang="ts">
  import { page } from "$app/state";
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import GreenBand from "@tetraboard/ui/GreenBand";
  import Button from "@tetraboard/ui/Button";
  import PerkArt from "#lib/premium/PerkArt.svelte";
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import { premiumFaq } from "#lib/premium/copy.ts";
  import PremiumManage from "#lib/premium/PremiumManage.svelte";
  import PremiumConfirm from "#lib/premium/PremiumConfirm.svelte";
  import { premiumPlans, type PremiumPlan } from "#lib/premium/plans.ts";
  import { formatPremiumDate } from "#lib/premium/renewal-date.ts";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
  let plan = $state<PremiumPlan>("month");
  let openedAt = $state<number>();
  const ready = $derived(data.perks.filter((perk) => perk.ready));
  const soon = $derived(data.perks.filter((perk) => !perk.ready));
  const legalLinks = $derived(data.legalLinks.filter((link) => link.href !== null));
</script>

<PageMeta
  title="Premium | TetraBoard"
  description="振り返りの道具が増えて、TetraBoard の運営を支えられます。"
/>

<GreenBand compact>
  <div class="hero">
    <PremiumBadge />
    <h1>自分の対局を、もっと深く。</h1>
    {#if data.offered}<p>振り返りの道具が増えて、TetraBoard の運営を支えられます。</p>{/if}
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
      {#if data.offered}<Button
          size="small"
          href={page.url.pathname + page.url.search}
          data-sveltekit-reload
        >
          もう一度確かめる
        </Button>{/if}
    </div>
  {:else if data.returned === "canceled"}
    <div class="notice" role="status">
      <span>申し込みをやめました。料金はかかっていません。</span>
    </div>
  {:else if data.returned === "expired"}
    <div class="notice" role="status">申し込みは完了していません。料金はかかっていません。</div>
  {:else if data.returned === "error"}
    <div class="notice" role="alert">
      支払いの確かめに失敗しました。時間をおいて開き直してください。
    </div>
  {/if}

  {#if !data.offered}
    <div>
      {#if data.returned === "done"}
        <Button href="/settings/account">設定を見る</Button>
      {:else}
        <Button href="/">ロビーへ</Button>
      {/if}
    </div>
  {:else}
    <div class="columns" class:member={data.premium} class:with-plan={!data.premium}>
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
            {#if data.premiumSummary}
              <PremiumManage
                summary={data.premiumSummary}
                offered={data.offered}
                portalAvailable={data.portalAvailable}
                suspended={data.suspended}
              />
            {/if}
          {:else}
            <h2 id="buy-heading">プランを選ぶ</h2>
            <div class="card plans-card">
              <fieldset class="plans">
                <legend>支払いの間隔</legend>
                {#each ["month", "year"] as const as id (id)}
                  <label class="plan" class:selected={plan === id}>
                    <input type="radio" name="plan" value={id} bind:group={plan} />
                    <span class="every">{premiumPlans[id].label}</span>
                    <strong>{premiumPlans[id].price}</strong>
                    <span class="per">{premiumPlans[id].period}</span>
                    <span class="deal" class:hidden={id === "month"}>2 か月分おトク</span>
                  </label>
                {/each}
              </fieldset>
              {#if data.suspended}
                <p class="hint">利用を止めている間は申し込めません。</p>
              {:else if data.applicant === "member"}
                <Button variant="primary" size="large" onclick={() => (openedAt = Date.now())}>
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
        {#each premiumFaq as item (item.q)}
          <details>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        {/each}
      </div>
      {@render legal()}
    </section>
  {/if}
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

{#if data.offered && openedAt !== undefined}
  <PremiumConfirm
    {plan}
    {openedAt}
    code={form?.code}
    paymentIssue={form?.code === "payment_issue"}
    close={() => (openedAt = undefined)}
    {legal}
  />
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
    .with-plan .buy {
      position: sticky;
      top: calc(var(--app-header-desktop) + var(--s4));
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
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }
  .plans legend {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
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
</style>
