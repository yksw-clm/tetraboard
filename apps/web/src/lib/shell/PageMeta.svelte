<script lang="ts">
  import { page } from "$app/state";
  import { jsonLdScript } from "#lib/seo/structured-data.ts";
  import { ogpHeight, ogpWidth, pageMeta } from "./page-meta.ts";

  let props: Parameters<typeof pageMeta>[1] & { jsonLd?: object; robots?: string } = $props();
  const meta = $derived(pageMeta(page.url, props));
</script>

<svelte:head>
  <title>{meta.title}</title>
  <meta name="description" content={meta.description} />
  {#if props.noindex || props.robots}
    <meta name="robots" content={props.robots ?? "noindex"} />
  {:else}
    <link rel="canonical" href={meta.url} />
  {/if}
  {#if props.jsonLd}
    {@html jsonLdScript(props.jsonLd)}
  {/if}
  <meta property="og:title" content={props.ogTitle ?? meta.title} />
  <meta property="og:description" content={meta.description} />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={meta.url} />
  <meta property="og:site_name" content="TetraBoard" />
  <meta property="og:locale" content="ja_JP" />
  <meta property="og:image" content={meta.image} />
  <meta property="og:image:width" content={String(ogpWidth)} />
  <meta property="og:image:height" content={String(ogpHeight)} />
  <meta property="og:image:alt" content={meta.imageAlt} />
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>
