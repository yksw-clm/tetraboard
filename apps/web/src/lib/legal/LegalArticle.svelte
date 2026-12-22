<script lang="ts">
  import type { Snippet } from "svelte";
  import type { LegalDocument } from "./documents.ts";

  type Props =
    | { document: LegalDocument; title?: never; children?: never }
    | { document?: never; title: string; children: Snippet };

  let { document, title, children }: Props = $props();
  const heading = $derived(document?.title ?? title);

  function formatDate(date: string): string {
    const [year, month, day] = date.split("-");
    return `${year}年${Number(month)}月${Number(day)}日`;
  }
</script>

<svelte:head><title>{heading} | TetraBoard</title></svelte:head>

<main>
  <article>
    <h1>{heading}</h1>
    {#if document}
      <p class="effective">
        施行日: <time datetime={document.effectiveOn}>{formatDate(document.effectiveOn)}</time>
      </p>
      {#each document.sections as section, index (section.heading)}
        <section>
          <h2>{index + 1}. {section.heading}</h2>
          {#each section.paragraphs as paragraph (paragraph)}
            <p>{paragraph}</p>
          {/each}
        </section>
      {/each}
      <section>
        <h2>改定の履歴</h2>
        <ul>
          {#each document.revisions as revision (revision.date)}
            <li>
              <time datetime={revision.date}>{formatDate(revision.date)}</time>　{revision.summary}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {@render children?.()}
  </article>
</main>

<style>
  main {
    max-width: var(--legal-width);
    margin-inline: auto;
    padding: var(--s8) var(--s4);
    font-size: var(--fs-body);
    line-height: var(--lh-legal);
    overflow-wrap: anywhere;
  }
  h1 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-legal-title);
  }
  article :global(h2) {
    margin: var(--s6) 0 var(--s2);
    font-size: var(--fs-heading);
  }
  article :global(p),
  article :global(ul) {
    margin: 0 0 var(--s3);
  }
  article :global(ul) {
    padding-inline-start: var(--s6);
  }
  article :global(a) {
    color: var(--c-accent-text);
  }
  .effective {
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
</style>
