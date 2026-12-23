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
    coverUploads={data.coverUploads}
    premium={data.premium}
    coverEntry={data.coverEntry}
    hasSelectedCover={data.hasSelectedCover}
    account={data.account}
    details={data.details}
    mypage={data.mypage}
    usedTactics={data.usedTactics}
    now={data.now}
    statsEntry={data.statsEntry}
    handleChange={data.handleChange}
    avatarUploads={data.avatarUploads}
  />
{/key}
