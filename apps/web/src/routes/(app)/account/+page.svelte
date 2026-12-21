<script lang="ts">
  import Mypage from "#lib/mypage/Mypage.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>マイページ | TetraBoard</title></svelte:head>

{#key data.mypage}
  <Mypage account={data.account} mypage={data.mypage} now={data.now} />
{/key}
