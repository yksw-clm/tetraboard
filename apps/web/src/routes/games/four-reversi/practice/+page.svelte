<script lang="ts">
  import { browser } from "$app/env";
  import PracticePage from "#lib/practice/PracticePage.svelte";
  import { rules } from "#lib/practice/rules/four-reversi.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PracticePage {data} rules={browser ? rules : undefined} />
