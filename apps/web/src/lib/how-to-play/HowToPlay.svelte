<script lang="ts">
  import { rulesContent } from "./content.ts";
  import RulesDiagram from "./RulesDiagram.svelte";
  import type { RulesGameId } from "./pages.ts";

  let {
    gameId,
    heading = "h2",
    toc = true,
  }: {
    gameId: RulesGameId;
    heading?: "h2" | "h3";
    toc?: boolean;
  } = $props();
  const sections = $derived(rulesContent[gameId].sections);
</script>

<div class="rules" class:sheet={heading === "h3"}>
  {#if toc}
    <nav aria-label="目次">
      {#each sections as section (section.id)}
        <a href={`#${section.id}`}>{section.title}</a>
      {/each}
    </nav>
  {/if}
  {#each sections as section (section.id)}
    {@const diagrams = section.diagrams ?? []}
    <section id={toc ? section.id : undefined}>
      <svelte:element this={heading}>{section.title}</svelte:element>
      {#snippet copy()}
        <div class="copy">
          {#each section.paragraphs as paragraph (paragraph)}
            <p>{paragraph}</p>
          {/each}
        </div>
      {/snippet}
      {#if diagrams.length === 1}
        <div class="split">
          <RulesDiagram diagram={diagrams[0]!} {gameId} />
          {@render copy()}
        </div>
      {:else}
        {@render copy()}
        {#if diagrams.length}
          <div
            class="figures"
            class:minis={diagrams.every((diagram) => diagram.type === "shogi" && diagram.crop)}
          >
            {#each diagrams as diagram (diagram.caption)}
              <RulesDiagram {diagram} {gameId} />
            {/each}
          </div>
        {/if}
      {/if}
      {#if section.rankings}
        <table>
          <thead><tr><th scope="col">進行例</th><th scope="col">最終順位</th></tr></thead>
          <tbody>
            {#each section.rankings as [example, ranking] (example)}
              <tr><th scope="row">{example}</th><td>{ranking}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </section>
  {/each}
</div>

<style>
  .rules,
  .figures,
  .split {
    display: grid;
    gap: var(--s4);
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  nav a {
    padding: var(--s1) var(--s4);
    border: var(--bw-badge) solid var(--c-border);
    border-radius: var(--r-pill);
    background: var(--c-surface);
    color: inherit;
    font-weight: var(--fw-ui);
    font-size: var(--fs-note);
    text-decoration: none;
  }
  nav a:hover {
    border-color: var(--c-muted);
  }
  section {
    min-width: 0;
    background: var(--c-surface);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    padding: var(--s4);
    scroll-margin-block-start: calc(var(--app-header-mobile) + var(--s2));
  }
  .sheet section {
    padding: 0 0 var(--s4);
    border: 0;
    border-radius: 0;
    border-bottom: var(--bw) solid var(--c-border);
  }
  h2,
  h3 {
    margin: 0 0 var(--s3);
    font-size: var(--fs-heading);
  }
  p {
    margin: 0;
    line-height: 1.8;
  }
  p + p {
    margin-top: var(--s2);
  }
  .figures,
  table {
    margin-top: var(--s3);
  }
  /* 駒の動きの小さな図は、幅に入るだけ並べる。 */
  .figures.minis {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--fs-note);
    text-align: left;
  }
  th,
  td {
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
  }
  th[scope="row"] {
    font-weight: var(--fw-text);
  }
  @media (min-width: 1024px) {
    .rules:not(.sheet) :is(.split, .figures:not(.minis)) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
