<script lang="ts">
  import PageMeta from "#lib/shell/PageMeta.svelte";
  import Mypage from "#lib/mypage/Mypage.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<PageMeta title="マイページ | TetraBoard" noindex />

{#key data.mypage}
  <Mypage
    cover={data.cover}
    account={data.account}
    mypage={data.mypage}
    now={data.now}
    statsEntry={data.statsEntry}
    handleChange={data.handleChange}
    avatarUploads={data.avatarUploads}
  />
{/key}
