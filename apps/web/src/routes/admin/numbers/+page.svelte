<script lang="ts">
  import { formatCount, formatRate, weekLabel } from "#lib/admin/numbers.ts";
  import NumbersChart, { type ChartSeries } from "./NumbersChart.svelte";
  import type { PageProps } from "./$types";
  // oxlint-disable-next-line import/no-unassigned-import -- 管理画面の共通の枠。
  import "../admin.css";

  let { data }: PageProps = $props();

  const fromEvents = "数え始めた週から";
  const fromMatches = "対局の記録から";

  const definitions = [
    {
      name: "訪問（おおよそ）",
      note: "その日に初めて来たブラウザーの数を、日ごとに足したもの。Cookie を消したり別のブラウザーで来たりすると別に数えるので、おおよその数です。",
      source: fromEvents,
    },
    {
      name: "遊んだ人",
      note: "終局した対局に人間の席で入っていた人。ゲストも数え、統合したゲストは統合先で 1 人と数える。",
      source: fromMatches,
    },
    {
      name: "対局",
      note: "終局した対局。CPU 戦だけ（人間 1 人）と人間 2 人以上に分ける。旧版からの切り替えの前後で比べられるのは人間 2 人以上だけ。",
      source: fromMatches,
    },
    {
      name: "ログイン",
      note: "ログインの手段で入った回数。新しい登録を含む。",
      source: fromEvents,
    },
    {
      name: "続けて来た割合",
      note: "前の週に遊んだ人のうち、その週にも遊んだ人の割合。",
      source: fromMatches,
    },
  ];

  const weeks = $derived(data.numbers.weeks);
  const newestFirst = $derived(weeks.toReversed());
  const charts = $derived<
    { title: string; source: string; percent?: boolean; series: ChartSeries[] }[]
  >([
    {
      title: "訪問（おおよそ）",
      source: fromEvents,
      series: [
        {
          name: "訪問",
          values: weeks.map((week) => week.visits),
          color: "var(--c-chart-1)",
          fromEvents: true,
        },
      ],
    },
    {
      title: "遊んだ人",
      source: fromMatches,
      series: [
        { name: "遊んだ人", values: weeks.map((week) => week.players), color: "var(--c-chart-1)" },
      ],
    },
    {
      title: "対局",
      source: fromMatches,
      series: [
        {
          name: "人間 2 人以上",
          values: weeks.map((week) => week.humans),
          color: "var(--c-chart-1)",
        },
        {
          name: "CPU 戦だけ",
          values: weeks.map((week) => week.cpuOnly),
          color: "var(--c-chart-2)",
          dashed: true,
        },
      ],
    },
    {
      title: "ログイン",
      source: fromEvents,
      series: [
        {
          name: "ログイン",
          values: weeks.map((week) => week.logins),
          color: "var(--c-chart-1)",
          fromEvents: true,
        },
      ],
    },
    {
      title: "続けて来た割合",
      source: fromMatches,
      percent: true,
      series: [
        {
          name: "続けて来た割合",
          values: weeks.map((week) => week.retention),
          color: "var(--c-chart-1)",
        },
      ],
    },
  ]);
</script>

<svelte:head><title>数字 | TetraBoard 管理</title></svelte:head>

<h1>数字</h1>
<nav class="tabs" aria-label="数字の見せ方">
  <a href="?view=table" aria-current={data.view === "table" ? "page" : undefined}>表</a>
  <a href="?view=chart" aria-current={data.view === "chart" ? "page" : undefined}>グラフ</a>
</nav>
<p class="admin-muted lead">
  週は日本時間の月曜 0 時から。今週は途中までです。訪問とログインは数え始めた週からで、3
  か月より前は消えます。
</p>
{#if data.numbers.usage === "off"}
  <p class="note">
    この環境では、訪問とログインを読みません。読むのは、計測を始めたステージングと本番だけです。
  </p>
{:else if data.numbers.usage === "error"}
  <p class="note" role="alert">
    訪問とログインを読めませんでした。少し待って読み込み直してください。
  </p>
{/if}

{#if data.view === "chart"}
  <div class="charts">
    {#each charts as chart, index (chart.title)}
      <NumbersChart id={`chart-${index}`} {weeks} {...chart} />
    {/each}
  </div>
  <p class="admin-muted">
    白い点は、途中までの週（今週と、週の途中から数え始めた週）です。線のない週は、数え始める前です。
  </p>
{:else}
  <section class="admin-panel" aria-label="週ごとの数字">
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">週</th>
            <th scope="col">訪問</th>
            <th scope="col">遊んだ人</th>
            <th scope="col">対局<span class="sub">CPU 戦だけ</span></th>
            <th scope="col">対局<span class="sub">人間 2 人以上</span></th>
            <th scope="col">ログイン</th>
            <th scope="col">続けて来た割合</th>
          </tr>
        </thead>
        <tbody>
          {#each newestFirst as week (week.start)}
            <tr class:partial={week.partial}>
              <th scope="row">
                {weekLabel(week.start)}〜{#if week.partial}<span class="sub">途中</span>{/if}
              </th>
              <td>
                {formatCount(week.visits)}{#if week.eventsFromMidweek}<span class="sub">
                    途中から
                  </span>{/if}
              </td>
              <td>{formatCount(week.players)}</td>
              <td>{formatCount(week.cpuOnly)}</td>
              <td>{formatCount(week.humans)}</td>
              <td>
                {formatCount(week.logins)}{#if week.eventsFromMidweek}<span class="sub">
                    途中から
                  </span>{/if}
              </td>
              <td>{formatRate(week.retention)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="admin-muted">— は、数え始める前の週か、読めなかった数です。</p>
  </section>
{/if}

<details class="admin-panel defs" open>
  <summary>数字の定義</summary>
  <dl>
    {#each definitions as { name, note, source } (name)}
      <dt>{name}</dt>
      <dd>{note}<span class="admin-chip">{source}</span></dd>
    {/each}
  </dl>
  <p class="admin-muted">詳しい定義は、リポジトリの docs/measurement.md にあります。</p>
</details>

<style>
  h1 {
    margin: 0 0 var(--s3);
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    margin-bottom: var(--s3);
  }
  .tabs a {
    border-radius: var(--r-pill);
    padding: var(--s2) var(--s4);
    background: var(--c-surface);
    color: var(--c-text);
    text-decoration: none;
  }
  .tabs a[aria-current] {
    background: var(--c-accent-soft);
  }
  @media (hover: hover) and (pointer: fine) {
    .tabs a:hover {
      background: var(--c-accent-soft);
    }
  }
  .lead {
    margin: 0 0 var(--s4);
  }
  .note {
    margin: 0 0 var(--s4);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-note-bg);
    color: var(--c-note-text);
  }
  .charts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
    gap: var(--s4);
  }
  @media (max-width: 760px) {
    .charts {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: var(--s2) var(--s3);
    border-bottom: var(--bw) solid var(--c-border);
    text-align: right;
    white-space: nowrap;
  }
  th[scope="row"],
  thead th:first-child {
    position: sticky;
    left: 0;
    background: var(--c-surface);
    text-align: left;
  }
  thead th {
    vertical-align: bottom;
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .sub {
    display: block;
    color: var(--c-muted);
    font-size: var(--fs-small);
    font-weight: normal;
  }
  tr.partial td,
  tr.partial th {
    color: var(--c-muted);
  }
  .defs {
    margin-top: var(--s4);
  }
  .defs summary {
    cursor: pointer;
    font-weight: var(--fw-strong);
  }
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--s2) var(--s3);
    margin: var(--s3) 0;
  }
  dt {
    font-weight: var(--fw-strong);
  }
  dd {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s2);
    margin: 0;
  }
</style>
