<script lang="ts">
  import { announcementBodyParts } from "./body";

  let { body }: { body: string } = $props();
  const parts = $derived(announcementBodyParts(body));
</script>

<!-- 本文は pre-wrap なので、リンクの前後に空白を入れない。 -->
<!-- prettier-ignore -->
<p>{#each parts as part, index (index)}{#if part.type === "link"}<a href={part.href} rel="noopener noreferrer">{part.text}</a>{:else}{part.text}{/if}{/each}</p>

<style>
  p {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
